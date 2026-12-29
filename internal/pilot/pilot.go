// SPDX-License-Identifier: GPL-3.0-or-later

// Package pilot is a small stand-in for ArduPilot where ArduPilot cannot run: in the browser, for the test drive on the
// website. It runs the same flight and payload programs, but its control loops are simplified and its position is nearly
// perfect. Never use it to judge a rocket. Tests and results in the documents come from ArduPilot.
package pilot

import (
	"bufio"
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"
)

const (
	rate    = 400. // Hz
	g       = 9.81
	guided  = 4
	land    = 9
	magic   = 18458 // of the packets ArduPilot sends to a flight model
	startup = 3.    // s until the position is known
)

type vec [3]float64

// reply is what the flight model answers, in the JSON format of ArduPilot.
type reply struct {
	Time float64 `json:"timestamp"`
	IMU  struct {
		Gyro  vec `json:"gyro"`
		Accel vec `json:"accel_body"`
	} `json:"imu"`
	Position   vec        `json:"position"`
	Velocity   vec        `json:"velocity"`
	Quaternion [4]float64 `json:"quaternion"`
	Range      float64    `json:"rng_1"`
	Switches   *float64   `json:"rng_2"`
	Battery    struct {
		Voltage float64 `json:"voltage"`
		Current float64 `json:"current"`
	} `json:"battery"`
}

type pilot struct {
	dir       string
	s         reply
	params    map[string]float64
	order     []string // names of the parameters
	pwm       [16]uint16
	functions []int
	link      *telemetry
	progs     []*program

	mode         int
	armed, stop  bool
	source       int     // which set of sensors gives the height
	glitch, home float64 // m, error of the barometer and its value at the start
	lost         float64 // time since GPS is gone
	used         float64 // mAh
	still        float64
	accZ         float64 // m/s2 downwards, filtered

	// What the flight program asks for
	direct           bool // angles and throttle, otherwise speed
	roll, pitch, yaw float64
	throttle         float64
	want, ff         vec
	sum              vec // integrators of the speed control
	lean             [2]float64

	rates, last, integral, damp vec
	gyro                        vec
}

// Run flies until ctx ends. dir holds copter.parm, flight.parm and scripts/*.lua, exactly as for ArduPilot, and instance selects the network ports.
func Run(ctx context.Context, dir string, instance int) error {
	p := &pilot{dir: dir, params: map[string]float64{"SIM_RATE_HZ": rate, "SIM_GPS1_ENABLE": 1, "SIM_BARO_GLITCH": 0}}
	for _, f := range []string{"copter.parm", "flight.parm"} {
		if err := p.load(filepath.Join(dir, f)); err != nil {
			return err
		}
	}
	for i := range p.pwm {
		p.pwm[i] = 1000
	}
	conn, err := net.DialUDP("udp4", nil, &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1), Port: 9002 + 10*instance})
	if err != nil {
		return err
	}
	defer conn.Close()
	if p.link, err = listen(p, fmt.Sprintf("127.0.0.1:%d", 5762+10*instance)); err != nil {
		return err
	}
	defer p.link.node.Close()
	files, _ := filepath.Glob(filepath.Join(dir, "scripts", "*.lua"))
	for _, f := range files {
		p.progs = append(p.progs, p.start(f))
	}
	defer func() {
		for _, l := range p.progs {
			l.close()
		}
	}()
	packet, buf, rested := make([]byte, 40), make([]byte, 4096), time.Now()
	for n := uint32(1); ctx.Err() == nil; n++ {
		binary.LittleEndian.PutUint16(packet, magic)
		binary.LittleEndian.PutUint16(packet[2:], rate)
		binary.LittleEndian.PutUint32(packet[4:], n)
		for i, v := range p.pwm {
			binary.LittleEndian.PutUint16(packet[8+2*i:], v)
		}
		if _, err := conn.Write(packet); err != nil {
			return err
		}
		conn.SetReadDeadline(time.Now().Add(2 * time.Second))
		k, err := conn.Read(buf)
		if err != nil {
			if e, ok := err.(net.Error); ok && e.Timeout() {
				continue
			}
			return err
		}
		p.s.Switches = nil
		if err := json.Unmarshal(buf[:k], &p.s); err != nil {
			return errors.New("flight model: " + err.Error())
		}
		p.step(1 / rate)
		if runtime.GOOS == "js" && time.Since(rested) > 25*time.Millisecond { // let the browser do something else
			time.Sleep(time.Millisecond)
			rested = time.Now()
		}
	}
	return nil
}

func (p *pilot) load(file string) error {
	f, err := os.Open(file)
	if err != nil {
		return err
	}
	defer f.Close()
	for in := bufio.NewScanner(f); in.Scan(); {
		w := strings.Fields(in.Text())
		if len(w) < 2 || w[0][0] == '#' {
			continue
		}
		if v, err := strconv.ParseFloat(w[1], 64); err == nil {
			p.set(w[0], v)
		}
	}
	return nil
}

func (p *pilot) set(name string, v float64) {
	if _, ok := p.params[name]; !ok {
		p.order = append(p.order, name)
	}
	p.params[name] = v
}

func (p *pilot) param(name string, otherwise float64) float64 {
	if v, ok := p.params[name]; ok {
		return v
	}
	return otherwise
}

func limit(x, m float64) float64 { return math.Max(-m, math.Min(m, x)) }

// step does what ArduPilot does between two answers of the flight model: sensors, programs, control, telemetry.
func (p *pilot) step(dt float64) {
	s := &p.s
	for i := range p.gyro {
		p.gyro[i] += (s.IMU.Gyro[i] - p.gyro[i]) * dt / (dt + 1/(2*math.Pi*60))
	}
	p.accZ += (p.world(s.IMU.Accel)[2] + g - p.accZ) * dt / (dt + .02)
	p.used += s.Battery.Current * dt / 3.6
	p.glitch = p.param("SIM_BARO_GLITCH", 0) + p.param("SIM_BARO_DRIFT", 0)*s.Time
	if p.param("SIM_GPS1_ENABLE", 1) > 0 {
		p.lost = 0
	} else {
		p.lost += dt
	}
	if !p.armed {
		p.home = p.glitch
	}
	for _, l := range p.progs {
		l.run(s.Time)
	}
	p.control(dt)
	p.link.send(s.Time)
}

func (p *pilot) fix() bool { return p.s.Time > startup && p.lost == 0 }

// ready: the position is known. Without GPS ArduPilot keeps it for some seconds.
func (p *pilot) ready() bool { return p.s.Time > startup && p.lost < 6 }

// height above the start as ArduPilot would believe it
func (p *pilot) height() float64 {
	if p.source == 1 {
		return -p.s.Position[2]
	}
	return -p.s.Position[2] + p.glitch - p.home
}

// matrix turns body axes into the world: north, east, down.
func matrix(q [4]float64) [3]vec {
	w, x, y, z := q[0], q[1], q[2], q[3]
	return [3]vec{{1 - 2*(y*y+z*z), 2 * (x*y - w*z), 2 * (x*z + w*y)}, {2 * (x*y + w*z), 1 - 2*(x*x+z*z), 2 * (y*z - w*x)}, {2 * (x*z - w*y), 2 * (y*z + w*x), 1 - 2*(x*x+y*y)}}
}

func (p *pilot) world(v vec) (out vec) {
	for i, r := range matrix(p.s.Quaternion) {
		out[i] = r[0]*v[0] + r[1]*v[1] + r[2]*v[2]
	}
	return out
}

func (p *pilot) angles() (roll, pitch, yaw float64) {
	R := matrix(p.s.Quaternion)
	return math.Atan2(R[2][1], R[2][2]), -math.Asin(limit(R[2][0], 1)), math.Atan2(R[1][0], R[0][0])
}

func fromAngles(roll, pitch, yaw float64) [4]float64 {
	sr, cr := math.Sincos(roll / 2)
	sp, cp := math.Sincos(pitch / 2)
	sy, cy := math.Sincos(yaw / 2)
	return [4]float64{cr*cp*cy + sr*sp*sy, sr*cp*cy - cr*sp*sy, cr*sp*cy + sr*cp*sy, cr*cp*sy - sr*sp*cy}
}

// miss is the rotation still missing to the wanted attitude, in body axes.
func miss(q, to [4]float64) (out vec) {
	w := q[0]*to[0] + q[1]*to[1] + q[2]*to[2] + q[3]*to[3]
	v := vec{q[0]*to[1] - q[1]*to[0] - q[2]*to[3] + q[3]*to[2], q[0]*to[2] + q[1]*to[3] - q[2]*to[0] - q[3]*to[1], q[0]*to[3] - q[1]*to[2] + q[2]*to[1] - q[3]*to[0]}
	if w < 0 {
		w, v = -w, vec{-v[0], -v[1], -v[2]}
	}
	n := math.Sqrt(v[0]*v[0] + v[1]*v[1] + v[2]*v[2])
	if n < 1e-9 {
		return vec{}
	}
	k := 2 * math.Atan2(n, w) / n
	return vec{v[0] * k, v[1] * k, v[2] * k}
}

func (p *pilot) arm() bool {
	if !p.ready() || p.mode != guided {
		return false
	}
	p.armed, p.stop, p.source, p.still = true, false, 0, 0
	p.home = p.glitch
	p.direct, p.throttle = true, 0
	_, _, p.yaw = p.angles()
	p.rest()
	return true
}

// rest forgets what the integrators have learned.
func (p *pilot) rest() {
	p.sum, p.rates, p.last, p.integral, p.damp, p.lean = vec{}, vec{}, vec{}, vec{}, vec{}, [2]float64{}
}

// throttleFor turns a share of the weight carried into the throttle of ArduPilot, from the throttle for hovering.
func (p *pilot) throttleFor(x float64) float64 {
	h := p.param("MOT_THST_HOVER", .3)
	u := .15 + .8*(-.35+math.Sqrt(.1225+2.6*h))/1.3
	share := math.Max(0, math.Min(1, x*(.35*u+.65*u*u)))
	s := math.Max(0, math.Min(1, ((-.35+math.Sqrt(.1225+2.6*share))/1.3-.15)/.8))
	return .35*s + .65*s*s
}

func (p *pilot) control(dt float64) {
	if !p.armed || p.stop {
		for i := range 4 {
			p.pwm[i] = 1000
		}
		p.rest()
		return
	}
	s := &p.s
	if p.mode == land {
		p.direct, p.want, p.ff = false, vec{limit(-.5*s.Position[0], .5), limit(-.5*s.Position[1], .5), p.param("LAND_SPD_MS", .5)}, vec{}
		if math.Abs(s.Velocity[2]) < .1 && -s.Position[2] < 1 {
			p.still += dt
		} else {
			p.still = 0
		}
		if p.still > 1 { // told to sink but standing: on the ground
			p.armed = false
			return
		}
	}
	roll, pitch, throttle := p.roll, p.pitch, p.throttle
	if !p.direct {
		roll, pitch, throttle = p.speed(dt)
	}
	// More thrust while leaning, as ArduPilot does
	R := matrix(s.Quaternion)
	if up := R[2][2]; up > .1 {
		throttle /= up
	} else {
		throttle *= math.Max(0, 10*up)
	}
	e := miss(s.Quaternion, fromAngles(roll, pitch, p.yaw))
	var u vec
	for i, n := range []string{"RLL", "PIT", "YAW"} {
		k, a := p.param("ATC_ANG_"+n+"_P", 4.5), p.param("ATC_ACC_"+n[:1]+"_MAX", 270)*math.Pi/180
		// Proportional near the target, with constant braking further away
		w := k * e[i]
		if far := a / (k * k); math.Abs(e[i]) > far {
			w = math.Copysign(math.Sqrt(2*a*(math.Abs(e[i])-far/2)), e[i])
		}
		p.rates[i] += limit(limit(w, 6)-p.rates[i], a*3*dt)
		miss := p.rates[i] - p.gyro[i]
		if s.Range > p.param("RNGFND1_GNDCLR", .1)+.05 || -s.Position[2] > .3 {
			p.integral[i] = limit(p.integral[i]+miss*p.param("ATC_RAT_"+n+"_I", .1)*dt, .3)
		}
		p.damp[i] += ((miss-p.last[i])/dt - p.damp[i]) * dt / (dt + 1/(2*math.Pi*20))
		p.last[i] = miss
		u[i] = limit(miss*p.param("ATC_RAT_"+n+"_P", .13)+p.integral[i]+p.damp[i]*p.param("ATC_RAT_"+n+"_D", 0), 1)
	}
	throttle = math.Max(0, math.Min(1, throttle))
	if p.param("FRAME_CLASS", 1) == 8 { // a swivelling engine instead of propellers: four servo signals
		k := math.Max(.5, throttle)
		for i, x := range [4]float64{u[0], u[1], -u[0], -u[1]} {
			p.pwm[i] = uint16(1500.5 + 500*limit(x/k-u[2], 1))
		}
		return
	}
	p.mix(u, throttle)
}

// mix shares throttle and turning out to the four motors: right, left, front, back. Turning comes first.
func (p *pilot) mix(u vec, throttle float64) {
	t := [4]float64{(-u[0] + u[2]) / 2, (u[0] + u[2]) / 2, (u[1] - u[2]) / 2, (-u[1] - u[2]) / 2}
	low, high := math.Min(math.Min(t[0], t[1]), math.Min(t[2], t[3])), math.Max(math.Max(t[0], t[1]), math.Max(t[2], t[3]))
	best := math.Min(.5, math.Max(throttle, .1*throttle+.9*p.param("MOT_THST_HOVER", .3)))
	scale := 1.
	if high-low > 1 {
		scale = 1 / (high - low)
	}
	if best+low*scale < 0 {
		scale = math.Min(scale, -best/low)
	}
	low, high = low*scale, high*scale
	more := throttle + low
	if scale < 1 {
		more = 0
	}
	more = math.Max(0, math.Min(more, 1-(high-low)))
	for i := range t {
		x := math.Max(0, math.Min(1, more-low+scale*t[i]))
		s := (-.35 + math.Sqrt(.1225+2.6*x)) / 1.3
		p.pwm[i] = uint16(1000 + 1000*(.15+.8*s) + .5)
	}
}

// speed turns a wanted speed into a lean and a throttle.
func (p *pilot) speed(dt float64) (roll, pitch, throttle float64) {
	v := p.s.Velocity
	var a vec
	for i := range a {
		e := p.want[i] - v[i]
		k, ki := p.param("PSC_NE_VEL_P", 2), p.param("PSC_NE_VEL_I", 1)
		if i == 2 {
			k, ki = 5, 1.5
		}
		if -p.s.Position[2] > .3 {
			p.sum[i] = limit(p.sum[i]+ki*e*dt, 3)
		}
		a[i] = p.ff[i] + k*e + p.sum[i]
	}
	a[2] = math.Max(-40, math.Min(.7*g, a[2]))
	lift := g - a[2]
	for i := range p.lean { // no jerks
		p.lean[i] += limit(limit(a[i], .5*lift)-p.lean[i], p.param("PSC_NE_JERK", 5)*2*dt)
	}
	s, c := math.Sincos(p.yaw)
	fwd, right := c*p.lean[0]+s*p.lean[1], -s*p.lean[0]+c*p.lean[1]
	pitch = limit(-math.Atan2(fwd, lift), .5)
	roll = limit(math.Atan2(right, lift), .5)
	return roll, pitch, p.throttleFor((lift + .3*(p.accZ-a[2])) / g)
}

// function is what the settings say a servo output is for.
func (p *pilot) function(i int) int {
	if p.functions == nil {
		p.functions = make([]int, len(p.pwm))
		for i := range p.functions {
			p.functions[i] = int(p.param(fmt.Sprintf("SERVO%d_FUNCTION", i+1), -1))
		}
	}
	return p.functions[i]
}

// output sets a servo output by its function.
func (p *pilot) output(function int, pwm float64) {
	for i := range p.pwm {
		if p.function(i) == function {
			p.pwm[i] = uint16(math.Max(800, math.Min(2200, pwm)))
		}
	}
}

func (p *pilot) say(severity int, text string) { p.link.text(severity, text) }
