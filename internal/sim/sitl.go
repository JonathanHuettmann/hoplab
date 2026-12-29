// SPDX-License-Identifier: GPL-3.0-or-later

package sim

import (
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"math/rand/v2"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/JonathanHuettmann/hoplab/internal/onboard"
	"github.com/JonathanHuettmann/hoplab/internal/rocket"
)

const (
	Version  = "4.7.3"
	linuxURL = "https://firmware.ardupilot.org/Copter/stable-4.7.3/SITL_x86_64_linux_gnu/arducopter"
	linuxSum = "37e8502e9dd7ed19f4e825c37e2992f4128d41f1cc92837c1dc07a172b62cb1e"
)

var ErrNoSimulator = errors.New("no ArduPilot simulator for " + runtime.GOOS + "/" + runtime.GOARCH + " found, put the arducopter program next to hoplab, see the README, or set HOPLAB_SITL to its path")

// Pilot flies instead of ArduPilot where that cannot run, see package pilot. Only the test drive in the browser sets it.
var Pilot func(ctx context.Context, dir string, instance int) error

var fetch sync.Mutex

// local returns a simulator the user provides: HOPLAB_SITL or a file next to the hoplab program.
func local() string {
	if p := os.Getenv("HOPLAB_SITL"); p != "" {
		return p
	}
	exe, err := os.Executable()
	if err != nil {
		return ""
	}
	if real, err := filepath.EvalSymlinks(exe); err == nil { // Homebrew links programs
		exe = real
	}
	for _, name := range []string{"arducopter", "arducopter.exe"} {
		p := filepath.Join(filepath.Dir(exe), name)
		if i, err := os.Stat(p); err == nil && i.Mode().IsRegular() {
			return p
		}
	}
	return ""
}

// Available reports whether flights can be simulated on this computer.
func Available() bool {
	return Pilot != nil || runtime.GOOS == "linux" && runtime.GOARCH == "amd64" || local() != ""
}

// Simulator returns the path of the ArduPilot simulator and downloads it on first use.
func Simulator(ctx context.Context) (string, error) {
	if Pilot != nil {
		return "", nil
	}
	if p := local(); p != "" {
		return p, nil
	}
	if runtime.GOOS != "linux" || runtime.GOARCH != "amd64" {
		return "", ErrNoSimulator
	}
	fetch.Lock()
	defer fetch.Unlock()
	dir, err := os.UserCacheDir()
	if err != nil {
		return "", err
	}
	dir = filepath.Join(dir, "hoplab", "sitl-"+Version)
	file := filepath.Join(dir, "arducopter")
	if _, err := os.Stat(file); err == nil {
		return file, nil
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", err
	}
	req, err := http.NewRequestWithContext(ctx, "GET", linuxURL, nil)
	if err != nil {
		return "", err
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return "", fmt.Errorf("simulator download: %w", err)
	}
	defer res.Body.Close()
	data, err := io.ReadAll(io.LimitReader(res.Body, 64<<20))
	if err != nil || res.StatusCode != 200 {
		return "", fmt.Errorf("simulator download: status %s, %v", res.Status, err)
	}
	if s := sha256.Sum256(data); hex.EncodeToString(s[:]) != linuxSum {
		return "", errors.New("simulator download: wrong checksum")
	}
	if err := os.WriteFile(file+".part", data, 0o755); err != nil {
		return "", err
	}
	return file, os.Rename(file+".part", file)
}

// Result of one flight, measured in the flight model and not by the rocket itself.
type Result struct {
	Seed      uint64   `json:"seed"`
	Wind      float64  `json:"wind"`
	OK        bool     `json:"ok"`
	Outcome   string   `json:"outcome"` // landed, struck, tower, hard, far, tipped, parachute, crash, no-ignition, no-start, timeout, error
	Apogee    float64  `json:"apogee"`
	TopSpeed  float64  `json:"topSpeed"`
	Touchdown float64  `json:"touchdown"` // m/s
	Sideways  float64  `json:"sideways"`  // m/s
	Distance  float64  `json:"distance"`  // m from the landing point
	MaxTilt   float64  `json:"maxTilt"`   // deg
	Time      float64  `json:"time"`      // s after ignition
	Energy    float64  `json:"energy"`    // Wh
	Spark     float64  `json:"spark"`     // s the igniter output was on
	Phases    []string `json:"phases"`
	Error     string   `json:"error,omitempty"`
	Payload   string   `json:"payload,omitempty"` // error of the payload program
	Record    string   `json:"-"`                 // payload.csv
	Steps     string   `json:"-"`                 // trace.txt, what the payload program did
	Curve     string   `json:"-"`                 // curve.txt, the flight as the payload program saw it

	Hover     *Hover        `json:"hover,omitempty"`     // only on the tether
	Engine    *EngineResult `json:"engine,omitempty"`    // only with a throttled engine
	Satellite *Satellite    `json:"satellite,omitempty"` // only if the rocket carries one it can let out
}

// Hover is what a hover on the tether adds to a result.
type Hover struct {
	Time  float64 `json:"time"`  // s within 25 cm of the height
	Drift float64 `json:"drift"` // m, the most
	Taut  float64 `json:"taut"`  // s the tether was tight
}

// Flight is one run of the simulator.
type Flight struct {
	Case     Case
	Auto     bool              // launch without command
	Scripts  map[string]string // additional onboard scripts
	Values   map[string]float64
	Params   map[string]float64
	Realtime atomic.Bool           // follow the wall clock
	Trace    []Point               // of a flight with a throttled engine
	Now      atomic.Pointer[Point] // the same while flying in real time

	folder   atomic.Pointer[string] // while running
	instance int                    // selects the network ports
	conn     *net.UDPConn
	probe    func(*body) // for tests
	watch    func(pulse) // for tests
}

func (f *Flight) TelemetryPort() int { return 5762 + 10*f.instance }

// Reserve finds free network ports. The open connection keeps them reserved, also against other HopLab programs. Run releases them.
func (f *Flight) Reserve() error {
	for f.instance = 1; f.instance <= 300; f.instance++ {
		u, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1), Port: 9002 + 10*f.instance})
		if err != nil {
			continue
		}
		t, err := net.Listen("tcp4", fmt.Sprintf("127.0.0.1:%d", f.TelemetryPort()))
		if err != nil {
			u.Close()
			continue
		}
		t.Close()
		f.conn = u
		return nil
	}
	return errors.New("no free network port for the simulator")
}

// hoverSetting is ArduPilot's hover throttle for a weight share, see throttle() in flight.lua.
func hoverSetting(share float64) float64 {
	s := math.Max(0, (rocket.Throttle(share)-.15)/.8)
	return .35*s + .65*s*s
}

// noise returns sensor errors for a varied flight.
func noise(seed uint64) map[string]float64 {
	r := rand.New(rand.NewPCG(seed, 3))
	u := func(a, b float64) float64 { return a + (b-a)*r.Float64() }
	return map[string]float64{"SIM_GPS1_NOISE": u(.2, .8), "SIM_BARO_RND": u(.1, .4), "SIM_BARO_DRIFT": u(-.02, .02), "SIM_ACC1_RND": .5,
		"SIM_GYR1_RND": .5, "SIM_ACC1_BIAS_Z": .1 * r.NormFloat64(), "SIM_MAG_RND": 5, "SIM_SONAR_RND": .03}
}

// Run flies until touchdown, a crash or the end of ctx.
func (f *Flight) Run(ctx context.Context) (res Result) {
	c := f.Case
	res = Result{Seed: c.Seed, Wind: math.Hypot(c.Wind[0], c.Wind[1]), Phases: []string{}}
	fail := func(err error) Result { res.Outcome, res.Error = "error", err.Error(); return res }
	if f.conn == nil {
		if err := f.Reserve(); err != nil {
			return fail(err)
		}
	}
	conn := f.conn
	defer conn.Close()
	exe, err := Simulator(ctx)
	if err != nil {
		return fail(err)
	}
	dir, err := os.MkdirTemp("", "hoplab-")
	if err != nil {
		return fail(err)
	}
	defer os.RemoveAll(dir)
	f.folder.Store(&dir)
	share := 1.
	if c.Hybrid == nil {
		share = c.Mass * rocket.G / (rocket.PropCount * c.Drive.Thrust)
	}
	values := map[string]float64{"WEIGHT": share, "STAGES": float64(max(1, c.Firings)), "GAP": c.Gap}
	if c.Fast > 0 {
		values["FAST"] = c.Fast
	}
	if c.Flaps { // turning per flap angle and square of the speed
		values["FLAPS"] = .5 * rocket.Rho * 3.5 * rocket.LargeFinArea * rocket.FlapEffect * (c.CG - c.Legs.Lift() - .185) / c.Pitch
	}
	for k, v := range f.Values {
		values[k] = v
	}
	if f.Auto {
		values["AUTO"] = 1
	}
	flight, err := "", error(nil)
	if h := c.High; h != nil {
		delete(values, "STAGES")
		delete(values, "GAP")
		delete(values, "ASSIST")
		values["NORTH"], values["EAST"] = c.Land[0], c.Land[1]
		full := rocket.PropCount * c.Drive.Thrust
		share = h.Empty.Mass * rocket.G / full
		values["WEIGHT"], values["HEAVY"] = share, h.Burnt.Mass*rocket.G/full
		values["CELLS"] = float64(c.Cells)
		if h.Satellite > 0 {
			values["CARGO"] = 1
		}
		flight, err = onboard.HighScript(values)
	} else if h := c.Hybrid; h != nil {
		delete(values, "STAGES")
		delete(values, "GAP")
		values["CELLS"] = float64(c.Cells)
		flight, err = onboard.HybridScript(h.values(c, values), h.Curve)
	} else if c.Hover > 0 {
		values = map[string]float64{"WEIGHT": share, "HEIGHT": c.Hover, "TIME": c.HoverTime, "SLACK": c.Cord - c.Hover, "CELLS": float64(c.Cells), "AUTO": values["AUTO"]}
		flight, err = onboard.HoverScript(values)
	} else {
		values["CELLS"] = float64(c.Cells)
		flight, err = onboard.FlightScript(values)
	}
	if err != nil {
		return fail(err)
	}
	files := map[string]string{"copter.parm": onboard.CopterParams, "scripts/flight.lua": flight}
	for n, s := range f.Scripts {
		files["scripts/"+n] = s
	}
	files["scripts/pulse.lua"] = pulseScript
	parm := onboard.Params + fmt.Sprintf("MOT_THST_HOVER %.4f\nRNGFND1_GNDCLR %.3f\n", hoverSetting(share), c.sensor())
	for _, axis := range []string{"RLL", "PIT", "YAW"} {
		gain := c.Gain[0]
		if axis == "YAW" {
			gain = c.Gain[1]
		}
		parm += onboard.Tuning(axis, gain)
	}
	if c.Seed != 0 {
		for k, v := range noise(c.Seed) {
			parm += fmt.Sprintf("%s %.4f\n", k, v)
		}
	}
	if c.Hybrid != nil {
		parm += hybridParams
		if c.Hybrid.Fold != nil {
			parm += foldingParams
		}
	}
	if c.High != nil {
		parm += highParams
	}
	parm += c.pulseParams()
	for k, v := range f.Params {
		parm += fmt.Sprintf("%s %g\n", k, v)
	}
	files["flight.parm"] = parm
	if err := os.Mkdir(filepath.Join(dir, "scripts"), 0o755); err != nil {
		return fail(err)
	}
	for n, s := range files {
		if err := os.WriteFile(filepath.Join(dir, n), []byte(s), 0o644); err != nil {
			return fail(err)
		}
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	done := make(chan struct{})
	if err := f.controller(ctx, exe, dir, done); err != nil {
		return fail(err)
	}
	defer func() { cancel(); <-done }()

	f.fly(ctx, conn, done, &res)
	if d, err := os.ReadFile(filepath.Join(dir, "phases.txt")); err == nil {
		res.Phases = strings.Fields(string(d))
	}
	if d, err := os.ReadFile(filepath.Join(dir, "payload.csv")); err == nil {
		res.Record = string(d)
	}
	if d, err := os.ReadFile(filepath.Join(dir, "trace.txt")); err == nil {
		res.Steps = string(d)
	}
	if d, err := os.ReadFile(filepath.Join(dir, "curve.txt")); err == nil {
		res.Curve = string(d)
	}
	if f.Scripts["payload.lua"] != "" && res.Outcome != "error" {
		if _, err := os.Stat(filepath.Join(dir, "payload.ok")); err != nil {
			res.Payload = "the payload program did not start"
		}
		if d, err := os.ReadFile(filepath.Join(dir, "payload.err")); err == nil {
			res.Payload = string(d)
		}
		res.OK = res.OK && res.Payload == ""
	}
	return res
}

// controller starts the flight controller in dir and closes done when it has ended.
func (f *Flight) controller(ctx context.Context, exe, dir string, done chan struct{}) error {
	if Pilot != nil {
		go func() {
			if err := Pilot(ctx, dir, f.instance); err != nil && ctx.Err() == nil {
				os.WriteFile(filepath.Join(dir, "log.txt"), []byte(err.Error()), 0o644)
			}
			close(done)
		}()
		return nil
	}
	cmd := exec.CommandContext(ctx, exe, "--model", "JSON:127.0.0.1", "--speedup", "100", "--defaults", "copter.parm,flight.parm",
		"--home", "51.0,7.4,200,0", fmt.Sprintf("-I%d", f.instance), "--serial0", "none:")
	cmd.Dir = dir
	log, err := os.Create(filepath.Join(dir, "log.txt"))
	if err != nil {
		return err
	}
	cmd.Stdout, cmd.Stderr = log, log
	if err := cmd.Start(); err != nil {
		log.Close()
		return fmt.Errorf("simulator: %w", err)
	}
	go func() { cmd.Wait(); log.Close(); close(done) }()
	return nil
}

// Folder is where the onboard programs write while the flight goes on, empty before. It is gone after the flight.
func (f *Flight) Folder() string {
	if d := f.folder.Load(); d != nil {
		return *d
	}
	return ""
}

func (f *Flight) fly(ctx context.Context, conn *net.UDPConn, dead <-chan struct{}, res *Result) {
	b := newBody(f.Case)
	buf := make([]byte, 512)
	still, touched, hit, spun := 0., false, 0., false
	var pace time.Time
	var paceT float64
	limit := 70. // s
	if b.high != nil {
		limit = 600
		if b.c.High.Satellite > 0 {
			defer func() { res.Satellite = b.rest() }()
		}
	}
	var beat pulse
	for {
		select {
		case <-dead:
			res.Outcome, res.Error = "error", "the simulator stopped"
			if ctx.Err() != nil {
				res.Error = "stopped"
			}
			return
		case <-ctx.Done():
			res.Outcome, res.Error = "error", "stopped"
			return
		default:
		}
		conn.SetReadDeadline(time.Now().Add(2 * time.Second))
		n, from, err := conn.ReadFromUDP(buf)
		if err != nil {
			if e, ok := err.(net.Error); ok && e.Timeout() {
				continue
			}
			res.Outcome, res.Error = "error", err.Error()
			return
		}
		if n != 40 || binary.LittleEndian.Uint16(buf) != 18458 {
			continue
		}
		dt := 1 / math.Max(400, float64(binary.LittleEndian.Uint16(buf[2:])))
		var pwm [16]uint16
		for i := range pwm {
			pwm[i] = binary.LittleEndian.Uint16(buf[8+2*i:])
		}
		before, was := b.v, b.contact
		beat.wait(pwm[f.Case.pulseOutput()-1], b.t)
		if f.watch != nil {
			f.watch(beat)
		}
		b.step(&pwm, dt)
		if f.probe != nil {
			f.probe(b)
		}
		if f.Case.Hybrid != nil {
			f.trace(b, &pwm, res)
		} else if b.high != nil {
			f.traceHigh(b)
		}
		conn.WriteToUDP(b.message(), from)

		if f.Realtime.Load() {
			if pace.IsZero() {
				pace, paceT = time.Now(), b.t
			}
			if ahead := time.Duration((b.t-paceT)*1e9) - time.Since(pace); ahead > 2*time.Millisecond {
				time.Sleep(ahead)
			} else if ahead < -time.Second { // computer too slow: do not try to catch up
				pace, paceT = time.Now(), b.t
			}
		}

		if f.Case.Hover > 0 && b.fired < 0 && b.height() > .05 { // no ignition: the time counts from lift-off
			b.fired, res.Hover = b.t, &Hover{}
		}
		if b.fired < 0 {
			if spun = spun || b.engine == nil && b.high == nil && b.u[2] > .3; spun && b.quiet(&pwm) { // stopped again before it left the ground
				still += dt
			} else {
				still = 0
			}
			if f.Auto && b.t > 90 || still > 1.5 {
				res.Outcome = "no-start"
				return
			}
			continue
		}
		if spun { // the time before does not count
			still, spun = 0, false
		}
		t := b.t - b.fired
		tilt := b.tilt()
		res.Spark = b.spark
		res.Apogee, res.TopSpeed = math.Max(res.Apogee, b.height()), math.Max(res.TopSpeed, -b.v[2])
		if b.c.Rail > 0 && b.v[2] > 0 && t > 2 && b.height() < b.c.Rail+1 && math.Hypot(b.p[0], b.p[1]) < .8 && b.height() > .3 && !touched { // comes down on the tower
			res.Outcome = "tower"
			return
		}
		if !b.contact {
			res.MaxTilt = math.Max(res.MaxTilt, tilt)
		}
		if h := res.Hover; h != nil && !touched {
			h.Taut = b.taut
			h.Drift = math.Max(h.Drift, math.Hypot(b.p[0], b.p[1]))
			if math.Abs(b.height()-f.Case.Hover) < .25 {
				h.Time += dt
			}
		}
		if !touched && b.contact && !was && t > 1.5 && (res.Apogee > 1 || res.Hover != nil && res.Apogee > .2) {
			touched, hit = true, math.Max(0, before[2])
			res.Touchdown, res.Sideways, res.Distance, res.Time = hit, math.Hypot(before[0], before[1]), math.Hypot(b.p[0]-b.c.Land[0], b.p[1]-b.c.Land[1]), t
			res.Energy = b.wattSec / 3600
		}
		if b.contact && b.quiet(&pwm) {
			still += dt
		} else {
			still = 0
		}
		switch {
		case b.chute >= 0 && touched:
			res.Outcome = "parachute"
			if hit > 8 && b.high == nil || hit > 10 || b.t-b.chute < 1 { // not open in time
				res.Outcome = "crash"
			}
		case tilt > 80 && b.contact && b.chute < 0 && still > .5:
			res.Outcome = "tipped"
		case still > 1.5 && !touched && t > 5:
			res.Outcome = "no-ignition"
		case still > 1.5 && touched:
			switch {
			case tilt > 10:
				res.Outcome = "tipped"
			case hit > 1.5 || res.Sideways > 1:
				res.Outcome = "hard"
			case res.Distance > 3:
				res.Outcome = "far"
			default:
				res.Outcome, res.OK = "landed", true
			}
			if b.high != nil && (b.high.struck || b.high.res.Struck) {
				res.Outcome, res.OK = "struck", false
			}
		case t > limit:
			res.Outcome = "timeout"
		default:
			continue
		}
		return
	}
}

// message is the reply to ArduPilot in its JSON format.
func (b *body) message() []byte {
	R := b.matrix()
	rng := math.Max(0, -b.p[2]/math.Max(.05, R[2][2])-(b.c.CG-b.c.sensor()))
	if b.c.RangeStuck {
		rng = b.c.sensor()
	}
	volts := 3.9*float64(b.c.Cells) - .015*b.amps
	if b.c.WeakPack { // looks fine as long as nobody draws current
		volts -= .15 * 3.9 * float64(b.c.Cells) * math.Min(1, b.amps/10)
	}
	acc := b.acc
	if t := b.t - b.fired; b.c.High != nil && b.c.High.FalseSpeed && b.fired >= 0 && t > 4 && t < 6 {
		acc[2] += 80
	}
	w := b.w
	if s, k := math.Sincos(b.c.Skew); b.c.Skew != 0 {
		acc[1], acc[2] = k*acc[1]+s*acc[2], k*acc[2]-s*acc[1]
		w[1], w[2] = k*w[1]+s*w[2], k*w[2]-s*w[1]
	}
	m := map[string]any{
		"timestamp": b.t, "imu": map[string]any{"gyro": w, "accel_body": acc}, "position": vec{b.p[0], b.p[1], b.p[2] + b.c.CG}, "velocity": b.v, "quaternion": b.q,
		// "attitude" is only needed because ArduPilot 4.7.3 otherwise ignores the range sensor (shifted index in SIM_JSON.cpp)
		"attitude": vec{math.Atan2(R[2][1], R[2][2]), -math.Asin(math.Max(-1, math.Min(1, R[2][0]))), math.Atan2(R[1][0], R[0][0])},
		"rng_1":    rng, "battery": map[string]any{"voltage": volts, "current": b.amps},
	}
	if b.high != nil { // eight switches in one signal
		m["rng_2"] = 1 + .8*float64(b.lockedHigh())
	}
	if b.folding() != nil { // four switches in one signal: 1 V and 1 V more for every leg that is open
		m["rng_2"] = 1 + float64(b.locked())
	}
	if v, ok := m["rng_2"].(float64); ok && b.c.Switch {
		m["rng_2"] = v + 1
	}
	d, _ := json.Marshal(m)
	return append(append([]byte("\n"), d...), '\n')
}
