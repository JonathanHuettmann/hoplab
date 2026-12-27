// SPDX-License-Identifier: GPL-3.0-or-later

package sim

import (
	"math"
	"math/rand/v2"

	"github.com/JonathanHuettmann/hoplab/internal/rocket"
)

// High is what the kilometre rocket has on top of the standard one: a launch rail, arms and legs that unfold in flight,
// a satellite, and air that hits it from all sides. Drag and centre of pressure are estimates.
type High struct {
	Top          float64        // m above ground, tip of the nose
	Extra        float64        // m², drag area of the camera hoods
	Burnt, Empty rocket.Balance // motor empty, satellite gone
	BayZ         float64        // m above ground
	Satellite    float64        // kg, 0: none
	Eject        float64        // m/s, speed the spring gives the satellite
	Canopy       float64        // m², drag area of the emergency parachute
	SatCanopy    float64        // m², of the satellite
	Folding      bool           // legs
	Drag         float64        // factor
	Shift        float64        // m, centre of pressure from the side higher than calculated
	HatchJams    bool
	FalseSpeed   bool // for two seconds of the climb the acceleration sensors report far too much braking
	ArmStays     bool // one arm does not open
	LegStays     bool
}

// Satellite is what became of the payload.
type Satellite struct {
	Out      bool    `json:"out"`
	Height   float64 `json:"height"`   // m, where it left the rocket
	Speed    float64 `json:"speed"`    // m/s, landing
	Time     float64 `json:"time"`     // s from release to landing
	Distance float64 `json:"distance"` // m from the launch point
	Struck   bool    `json:"struck"`   // touched a propeller or the rocket
	Closest  float64 `json:"closest"`  // m, least distance to the rocket after the first two seconds
}

const (
	armTime = .35 // s to open
	satTime = 1.5 // s from release until its parachute opens
	satR    = .033
)

type high struct {
	arms    float64 // 0 folded, 1 open
	used    float64 // share of propellant
	struck  bool    // propellers ran while folded
	out     float64 // time of release, <0 before
	sp, sv  vec     // satellite, world
	res     Satellite
	falling bool // passed the top
}

func highCase(c rocket.Config, r rocket.Report) Case {
	h, s := r.High, r.High.Start
	rail, land := c.Tower()
	k := Case{Rail: rail, Land: land, Mass: s.Mass, CG: s.CG, Pitch: s.Pitch, Roll: s.Roll, Motor: r.Motor, Count: 1, Firings: 1, Fins: c.Fins, Drive: r.Drive, Legs: r.Legs, Cells: r.Cells, Gain: r.Gain,
		Thrust: [4]float64{1, 1, 1, 1}, Spool: .04, WashLoss: .1, Solid: 1}
	k.High = &High{Top: h.Top, Extra: h.Extra, Burnt: h.Burnt, Empty: h.Empty, BayZ: h.BayZ, Satellite: h.Satellite / 1000, Eject: 1.5, Folding: h.Folding, Drag: 1,
		Canopy: 2 * h.Burnt.Mass * rocket.G / (rocket.Rho * 7 * 7), SatCanopy: 2 * h.Satellite / 1000 * rocket.G / (rocket.Rho * 8 * 8)}
	return k
}

func (h High) vary(r *rand.Rand) *High {
	g := func(mean, sd float64) float64 { return mean + sd*r.NormFloat64() }
	h.Eject, h.Drag, h.Shift = math.Max(1, g(h.Eject, .2)), math.Max(.7, g(1, .1)), g(0, .025)
	return &h
}

// wind is the share of the mean wind near the ground at a height. High up it blows stronger.
func (h *High) wind(height float64) float64 {
	return WindShare(height) * (1 + .8*math.Min(1.5, math.Max(0, height-30)/1000))
}

// move shifts the centre of gravity. The body stays where it is.
func (b *body) move(to rocket.Balance, share float64) {
	c := &b.c
	d := (to.CG - c.CG) * share
	R := b.matrix()
	up := toWorld(&R, vec{0, 0, -d})
	for i := range up {
		b.p[i] += up[i]
	}
	c.CG += d
	c.Pitch += (to.Pitch - c.Pitch) * share
	c.Roll += (to.Roll - c.Roll) * share
}

// runHigh moves everything that unfolds and separates.
func (b *body) runHigh(pwm *[16]uint16, dt float64, add func(at, f vec)) {
	h, s := b.c.High, b.high
	if pwm[14] > 1400 && s.arms < 1 {
		s.arms = math.Min(1, s.arms+dt/armTime)
	}
	if h.Folding && pwm[14] > 1800 && b.legs.open < 1 {
		b.legs.open = math.Min(1, b.legs.open+dt/math.Max(.1, b.c.Legs.Folds))
	}
	// Propellant leaves the tail, so the centre of gravity rises
	if b.fired >= 0 && s.used < 1 {
		if used := math.Min(1, b.burnt/(b.c.Motor.Impulse()*b.c.Solid)); used > s.used {
			b.move(h.Burnt, (used-s.used)/(1-s.used))
			s.used = used
		}
	}
	R := b.matrix()
	if pwm[15] > 1700 && s.out < 0 && h.Satellite > 0 && !h.HatchJams {
		s.out, s.res.Out, s.res.Height, s.res.Closest = b.t, true, b.height()+h.BayZ, math.Inf(1)
		at, push := vec{0, 0, b.c.CG - h.BayZ}, vec{h.Eject / math.Sqrt2, h.Eject / math.Sqrt2, 0}
		spin, w := toWorld(&R, cross(b.w, at)), toWorld(&R, push)
		pos := toWorld(&R, at)
		for i := range s.sp {
			s.sp[i], s.sv[i] = b.p[i]+pos[i], b.v[i]+spin[i]+w[i]
		}
		// The spring pushes the rocket the other way
		m := h.Satellite
		kick := cross(at, vec{-m * push[0], -m * push[1], 0})
		b.w[0] += kick[0] / b.c.Pitch
		b.w[1] += kick[1] / b.c.Pitch
		b.mass -= m
		for i := range b.v {
			b.v[i] -= m / b.mass * w[i]
		}
		b.move(h.Empty, 1)
	}
	if s.out >= 0 {
		b.satellite(dt)
		var d vec
		for i := range d {
			d[i] = s.sp[i] - b.p[i]
		}
		in := toBody(&R, d)
		away := math.Sqrt(d[0]*d[0] + d[1]*d[1] + d[2]*d[2])
		if b.t-s.out > 2 && -s.sp[2] > 1 {
			s.res.Closest = math.Min(s.res.Closest, away)
		}
		plane := b.c.CG - rocket.HighArms/1000
		wide := math.Hypot(in[0], in[1])
		if b.t-s.out > .15 && in[2] < b.c.CG-.15 && in[2] > b.c.CG-b.c.High.Top && wide < rocket.HighDiameter/2000+satR {
			s.res.Struck = true
		}
		if math.Abs(in[2]-plane) < .07 {
			for _, m := range [][2]float64{{0, 1}, {0, -1}, {1, 0}, {-1, 0}} {
				if math.Hypot(in[0]-m[0]*b.c.Drive.Radius, in[1]-m[1]*b.c.Drive.Radius) < b.c.Drive.Diameter/2+satR {
					s.res.Struck = true
				}
			}
		}
	}
}

// satellite moves the satellite: a ball first, then under its parachute.
func (b *body) satellite(dt float64) {
	s, h, m := b.high, b.c.High, b.c.High.Satellite
	if s.sp[2] >= 0 {
		return
	}
	k := h.wind(-s.sp[2])
	air := vec{s.sv[0] - k*(b.c.Wind[0]+b.gust[0]), s.sv[1] - k*(b.c.Wind[1]+b.gust[1]), s.sv[2]}
	v := math.Sqrt(air[0]*air[0] + air[1]*air[1] + air[2]*air[2])
	area := .0076 + h.SatCanopy*math.Min(1, math.Max(0, (b.t-s.out-satTime)/.5))
	f := math.Min(.5*rocket.Air(-s.sp[2])*area*v/m, 1/dt/4)
	for i := range air {
		a := -f * air[i]
		if i == 2 {
			a += rocket.G
		}
		s.sv[i] += a * dt
		s.sp[i] += s.sv[i] * dt
	}
	if s.sp[2] >= 0 {
		s.res.Speed, s.res.Time, s.res.Distance = s.sv[2], b.t-s.out, math.Hypot(s.sp[0], s.sp[1])
	}
}

// rest lets the satellite come down after the rocket has landed.
func (b *body) rest() *Satellite {
	s := b.high
	if s.out >= 0 {
		for i := 0; s.sp[2] < 0 && i < 200000; i++ {
			b.satellite(.005)
			b.t += .005
		}
		if math.IsInf(s.res.Closest, 0) {
			s.res.Closest = 0
		}
	}
	return &s.res
}

// airHigh adds the forces of the air. The body is cut into slices, each meets the air at its own speed, so that turning is
// damped and lying across the air works.
func (b *body) airHigh(va vec, add func(at, f vec)) {
	h, s, c := b.c.High, b.high, &b.c
	q := .5 * rocket.Air(-b.p[2]) * h.Drag
	across := func(at, cda, lift float64) { // at: m above ground when standing
		z := c.CG - at
		x, y := va[0]+b.w[1]*z, va[1]-b.w[0]*z
		f := q * (cda*math.Hypot(x, y) + lift*math.Abs(va[2]))
		add(vec{0, 0, z}, vec{-f * x, -f * y, 0})
	}
	const n = 8
	low, high := rocket.NozzleHeight, b.c.High.Top-.12
	for i := range n {
		at := low + (high-low)*(float64(i)+.5)/n
		across(at+h.Shift, rocket.HighAcross*(high-low)/n, 0)
	}
	legs := 1.
	if h.Folding {
		legs = b.legs.open
	}
	across(rocket.HighArms/1000, .004+.008*s.arms, 0)
	across(.25, .02*legs, 0)
	across((rocket.HighHinge+230)/1000, .012*(1-legs), 0)
	// Slender body: lift at the end that meets the air first
	lead := b.c.High.Top - .14
	if va[2] > 0 {
		lead = .2
	}
	across(lead, 0, 2*math.Pi/4*rocket.HighDiameter*rocket.HighDiameter*1e-6)
	if c.Fins {
		across(.245, rocket.HighFinArea*1.3, 3.5*rocket.HighFinArea)
	}
	add(vec{}, vec{0, 0, -q * (rocket.HighDrag(s.arms, legs) + b.c.High.Extra) * math.Abs(va[2]) * va[2]})
}

// locked is how many arms and legs report that they are open. Fixed legs always do.
func (b *body) lockedHigh() int {
	h, n := b.c.High, 0
	if b.high.arms >= 1 {
		n = 4
		if h.ArmStays {
			n = 3
		}
	}
	switch {
	case !h.Folding:
		n += 4
	case b.legs.open >= 1 && h.LegStays:
		n += 3
	case b.legs.open >= 1:
		n += 4
	}
	return n
}

const highParams = `RNGFND2_TYPE 100
RNGFND2_ORIENT 24
RNGFND2_MIN 0.02
RNGFND2_MAX 8
SERVO16_FUNCTION 101
SERVO16_MIN 1000
SERVO16_TRIM 1000
SERVO16_MAX 2000
DISARM_DELAY 0
MOT_SPOOL_TIME 0.25
FS_CRASH_CHECK 0
ATC_ANG_RLL_P 3
ATC_ANG_PIT_P 3
ATC_ACC_R_MAX 160
ATC_ACC_P_MAX 160
ATC_ANGLE_MAX 25
PSC_NE_VEL_P 1
PSC_NE_VEL_I 0.4
PSC_NE_VEL_D 0.2
PSC_NE_JERK 6
`

// HighFaults are failures only the kilometre rocket can have.
var HighFaults = []Fault{
	{ID: "switch", High: true, Name: rocket.Text{DE: "Schalter meldet einen Ausleger schon am Boden offen", EN: "Switch reports an open arm on the ground"}, Want: []string{"no-start"}, Change: func(c *Case) { c.Switch = true }},
	{ID: "hatch", High: true, Release: true, Name: rocket.Text{DE: "Klappe klemmt, der Satellit bleibt an Bord", EN: "Hatch jams, the satellite stays on board"}, Want: []string{"parachute", "landed"}, Change: func(c *Case) { c.High.HatchJams = true }},
	{ID: "arm-stays", High: true, Name: rocket.Text{DE: "Ein Ausleger klappt nicht aus", EN: "One arm does not unfold"}, Want: []string{"parachute"}, Change: func(c *Case) { c.High.ArmStays = true }},
	{ID: "high-leg", High: true, Folding: true, Name: rocket.Text{DE: "Ein Klappbein bleibt zu", EN: "One folding leg stays shut"}, Want: []string{"parachute"}, Change: func(c *Case) { c.High.LegStays = true }},
	{ID: "propeller-high", High: true, Name: rocket.Text{DE: "Ein Propeller fällt im Fallen aus", EN: "One propeller fails during the fall"}, Want: []string{"parachute"}, Change: func(c *Case) { c.PropOut = 30 }},
	{ID: "false-speed", High: true, Name: rocket.Text{DE: "Flugregler hält die Rakete im Steigen für langsam", EN: "Flight controller believes the climbing rocket is slow"}, Want: []string{"landed", "parachute"}, Change: func(c *Case) { c.High.FalseSpeed = true }},
	{ID: "gps-high", High: true, Name: rocket.Text{DE: "GPS fällt im Fallen aus", EN: "GPS lost during the fall"}, Want: []string{"parachute"}, Script: faultScript("SIM_GPS1_ENABLE", "0", "30000")},
}

func (f *Flight) traceHigh(b *body) {
	s := b.high
	now := Point{Height: b.height(), Climb: -b.v[2], Tilt: b.tilt(), Legs: b.legs.open, Arms: s.arms}
	if !b.c.High.Folding {
		now.Legs = 1
	}
	if s.out >= 0 {
		now.Satellite = &vec{s.sp[0], s.sp[1], math.Max(0, -s.sp[2])}
	}
	if f.Realtime.Load() {
		f.Now.Store(&now)
	}
	if b.fired < 0 {
		return
	}
	if now.T = b.t - b.fired; now.T >= .1*float64(len(f.Trace)) {
		f.Trace = append(f.Trace, now)
	}
}
