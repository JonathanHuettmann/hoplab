// SPDX-License-Identifier: GPL-3.0-or-later

package sim

import (
	"math"

	"github.com/JonathanHuettmann/hoplab/internal/hybrid"
	"github.com/JonathanHuettmann/hoplab/internal/rocket"
)

// Hybrid is the experiment with a throttled, steerable engine: a rocket of about 5 kg without propellers that hops and lands
// on its engine alone. All masses are estimates, nothing of it has been built.
type Hybrid struct {
	Engine   hybrid.Spec
	Curve    [][2]float64 // valve position and thrust of the ideal engine, known on board
	Hop      float64      // m
	Speed    float64      // m/s, up and down
	Canopy   float64      // m², drag area of the parachute
	FlameOut float64      // s after ignition, 0 = never
	Stuck    float64      // s after ignition when the throttle valve stops moving, 0 = never
	Stiff    float64      // s after ignition when the nozzle stops moving, 0 = never
	NoRoll   bool         // roll jets do nothing
	Fold     *Fold        // nil for fixed legs
	isp      float64
}

// HybridSetup is what somebody can try out.
type HybridSetup struct {
	Hop         float64 `json:"hop"`         // m
	Speed       float64 `json:"speed"`       // m/s
	Lag         float64 `json:"lag"`         // s, how slowly the valve follows
	Temperature float64 `json:"temperature"` // °C of the tank
	Ballast     float64 `json:"ballast"`     // kg on top of the estimate
}

// EngineResult is what the engine did in a flight.
type EngineResult struct {
	Left     float64 `json:"left"`     // g of liquid nitrous oxide
	Used     float64 `json:"used"`     // g of both propellants
	Least    float64 `json:"least"`    // N, smallest thrust in the air
	Most     float64 `json:"most"`     // N
	Drop     float64 `json:"drop"`     // smallest pressure drop across the injector divided by chamber pressure
	Pressure float64 `json:"pressure"` // bar, tank at the end
}

// Point is a moment of a flight, for charts.
type Point struct {
	T       float64 `json:"t"` // s after ignition
	Height  float64 `json:"height"`
	Climb   float64 `json:"climb"`
	Thrust  float64 `json:"thrust"`  // N, engine
	Swing   float64 `json:"swing"`   // deg, nozzle
	Valve   float64 `json:"valve"`   // %, commanded
	Tank    float64 `json:"tank"`    // bar
	Chamber float64 `json:"chamber"` // bar
	Tilt    float64 `json:"tilt"`    // deg
	X       float64 `json:"x"`       // deg, nozzle: positive moment about the x axis of the rocket
	Y       float64 `json:"y"`
	Legs    float64 `json:"legs"` // 1 open, 0 folded

	Arms      float64 `json:"arms,omitempty"`      // kilometre rocket: 1 open
	Satellite *vec    `json:"satellite,omitempty"` // m north, east and up, after its release
}

// hybridParams: ArduPilot's frame for one engine with four flaps. Its flap outputs steer the nozzle and the roll jets here.
const hybridParams = `FRAME_CLASS 8
SERVO16_FUNCTION 101
SERVO16_MIN 1000
SERVO16_TRIM 1000
SERVO16_MAX 2000
MOT_THST_HOVER 0.125
ATC_ANG_RLL_P 3
ATC_ANG_PIT_P 3
ATC_ANG_YAW_P 1.5
ATC_ACC_R_MAX 60
ATC_ACC_P_MAX 60
ATC_ACC_Y_MAX 30
ATC_RAT_RLL_P 1.5
ATC_RAT_RLL_I 0.5
ATC_RAT_RLL_D 0.04
ATC_RAT_PIT_P 1.5
ATC_RAT_PIT_I 0.5
ATC_RAT_PIT_D 0.04
ATC_RAT_YAW_P 0.3
ATC_RAT_YAW_I 0.05
ATC_RAT_YAW_D 0
`

// The switches of folding legs arrive as a second range sensor that looks up, the only free input of the simulator.
const foldingParams = `RNGFND2_TYPE 100
RNGFND2_ORIENT 24
RNGFND2_MIN 0.02
RNGFND2_MAX 8
`

// NewHybrid returns the case for the experiment with free settings. Projects use NewCase.
func NewHybrid(spec hybrid.Spec, s HybridSetup, legs rocket.Legs) Case {
	spec.Valve.Lag = clamp(s.Lag, .01, .6)
	spec.Tank.Temperature = clamp(s.Temperature, -10, 27)
	ballast := clamp(s.Ballast, 0, 3) * 1000
	return engineCase(spec, s.Hop, s.Speed, rocket.EngineVehicle(spec, legs, nil, 0, ballast, false), rocket.EngineVehicle(spec, legs, nil, 0, ballast, true))
}

func clamp(v, lo, hi float64) float64 { return math.Max(lo, math.Min(hi, v)) }

func engineCase(spec hybrid.Spec, hop, speed float64, open, folded rocket.Vehicle) Case {
	c := Case{Mass: open.Mass, CG: open.CG, Pitch: open.Pitch, Roll: open.Roll, Count: 1, Firings: 1, Fins: true, Cells: 4, Gain: [2]float64{1, 1},
		Thrust: [4]float64{1, 1, 1, 1}, Spool: .04, Solid: 1, Size: 1.55, Legs: open.Legs}
	c.Drive = rocket.Propulsion{Diameter: .1, Radius: .1, Zero: 50, Volts: 14.8, Eff: [][2]float64{{0, .5}, {1, .5}}} // no propellers, no thrust
	h := &Hybrid{Engine: spec, Hop: clamp(hop, 5, 100), Speed: clamp(speed, 2, 15), Canopy: 2 * c.Mass * rocket.G / (rocket.Rho * 5.5 * 5.5)}
	if open.Legs.Folds > 0 {
		h.Fold = &Fold{Time: open.Legs.Folds, CG: folded.CG - open.CG, Pitch: folded.Pitch / open.Pitch, Roll: folded.Roll / open.Roll}
	}
	for x := 0.; x <= 1.0001; x += .05 {
		f, flow := spec.Steady(x)
		if n := len(h.Curve); n > 0 && f <= h.Curve[n-1][1] {
			if f > 0 {
				break
			}
			h.Curve[n-1] = [2]float64{x, 0}
			continue
		}
		h.Curve = append(h.Curve, [2]float64{x, f})
		if flow > 0 {
			h.isp = f / flow / rocket.G
		}
	}
	c.Hybrid = h
	return c
}

// Fold describes legs that lie along the body until the top of the flight.
type Fold struct {
	Time  float64 // s to open
	CG    float64 // m, how much higher the centre of gravity is with folded legs
	Pitch float64 // moments of inertia with folded legs divided by those with open legs
	Roll  float64
	Stays bool // one leg does not open
}

// Drag of the rocket with folded legs compared with open ones, along and across the axis. Estimates.
const foldedAxial, foldedSide = .5, .8

// legs is the state of folding legs in flight.
type legs struct {
	left bool    // the stand
	open float64 // 0 folded, 1 open
}

// unfold moves the legs. Inner forces leave the centre of gravity where it is, so the body shifts instead.
func (b *body) unfold(command bool, dt float64) {
	f := b.c.Hybrid.Fold
	if f == nil {
		return
	}
	if b.height() > .3 {
		b.legs.left = true
	}
	if before := b.legs.open; command && before < 1 {
		b.legs.open = math.Min(1, before+dt/f.Time)
		mix := func(at, folded float64) float64 { return folded + (1-folded)*at }
		b.c.CG -= f.CG * (b.legs.open - before)
		b.c.Pitch *= mix(b.legs.open, f.Pitch) / mix(before, f.Pitch)
		b.c.Roll *= mix(b.legs.open, f.Roll) / mix(before, f.Roll)
	}
}

func (b *body) folding() *Fold {
	if b.c.Hybrid == nil {
		return nil
	}
	return b.c.Hybrid.Fold
}

// stands reports whether there is something under corner i: a leg, or the stand before lift-off.
func (b *body) stands(i int) bool {
	if b.high != nil {
		return !b.high.left || !b.c.High.Folding || b.legs.open >= 1 && !(b.c.High.LegStays && i == 0)
	}
	f := b.folding()
	return f == nil || !b.legs.left || b.legs.open >= 1 && !(f.Stays && i == 0)
}

// drag returns the factors for folded legs.
func (b *body) drag() (axial, side float64) {
	if b.folding() == nil {
		return 1, 1
	}
	return foldedAxial + (1-foldedAxial)*b.legs.open, foldedSide + (1-foldedSide)*b.legs.open
}

// locked is how many legs report that they are open.
func (b *body) locked() int {
	switch f := b.folding(); {
	case f == nil || b.legs.open < 1:
		return 0
	case f.Stays:
		return 3
	}
	return 4
}

func (h *Hybrid) values(c Case, v map[string]float64) map[string]float64 {
	v["MASS"], v["HOP"], v["RISE"], v["SINK"], v["ISP"] = c.Mass, h.Hop, h.Speed, h.Speed, h.isp
	if h.Fold != nil {
		v["LEGS"] = 1
	}
	delete(v, "WEIGHT")
	return v
}

// HybridFaults are failures of the engine.
var HybridFaults = []Fault{
	{ID: "no-ignition", Engine: true, Name: rocket.Text{DE: "Triebwerk zündet nicht", EN: "Engine does not ignite"}, Want: []string{"no-ignition"}, Change: func(c *Case) { c.Hybrid.FlameOut = 1e-6 }},
	{ID: "flame-out", Engine: true, Name: rocket.Text{DE: "Flamme geht nach 6 s aus", EN: "Flame goes out after 6 s"}, Want: []string{"parachute"}, Change: func(c *Case) { c.Hybrid.FlameOut = 6 }},
	{ID: "valve-stuck", Engine: true, Name: rocket.Text{DE: "Ventil klemmt nach 8 s", EN: "Valve sticks after 8 s"}, Want: []string{"parachute"}, Change: func(c *Case) { c.Hybrid.Stuck = 8 }},
	{ID: "nozzle-stuck", Engine: true, Name: rocket.Text{DE: "Düse lässt sich nach 6 s nicht mehr schwenken", EN: "Nozzle no longer swings after 6 s"}, Want: []string{"parachute"}, Change: func(c *Case) { c.Hybrid.Stiff = 6 }},
	{ID: "leg-stays", Engine: true, Folding: true, Name: rocket.Text{DE: "Ein Klappbein bleibt zu", EN: "One folding leg stays shut"}, Want: []string{"parachute"}, Change: func(c *Case) {
		if f := c.Hybrid.Fold; f != nil {
			stays := *f
			stays.Stays = true
			c.Hybrid.Fold = &stays
		}
	}},
	{ID: "roll-jets", Engine: true, Name: rocket.Text{DE: "Rolldüsen ohne Wirkung", EN: "Roll jets do nothing"}, Want: []string{"landed", "far", "parachute"}, Change: func(c *Case) { c.Hybrid.NoRoll = true }},
}

func (b *body) runEngine(pwm *[16]uint16, dt float64, add func(at, f vec)) (twist float64) {
	h, e := b.c.Hybrid, b.engine
	since, lit := b.t-b.fired, b.fired >= 0
	want := (float64(pwm[15]) - 1000) / 1000
	if h.Stuck > 0 && lit && since > h.Stuck {
		want = e.Position
	}
	if !lit || b.chute >= 0 { // the shut-off valve closes together with the release of the parachute
		want = 0
	}
	if h.FlameOut > 0 && lit && since > h.FlameOut {
		e.Lit, e.Out = false, true
	}
	used := e.Used
	e.Step(dt, want, lit && since > .05 && since < 2.5)
	// Flap outputs: roll - yaw, pitch - yaw, -roll - yaw, -pitch - yaw
	var a [4]float64
	for i := range a {
		a[i] = (float64(pwm[i]) - 1500) / 500
	}
	if lit && !(h.Stiff > 0 && since > h.Stiff) {
		roll := -(a[0] + a[1] + a[2] + a[3]) / 4
		if h.NoRoll || b.chute >= 0 {
			roll = 0
		}
		e.Steer(dt, (a[0]-a[2])/2, (a[1]-a[3])/2, roll)
	}
	b.push = e.Thrust()
	b.mass -= e.Used - used
	if s := b.push; s > 0 {
		x, y := e.Swing[1]+b.c.Tilt[0], -e.Swing[0]+b.c.Tilt[1]
		add(vec{b.c.Offset[0], b.c.Offset[1], b.c.CG - b.c.Legs.Clearance/1000}, vec{math.Sin(x) * s, math.Sin(y) * s, -s * math.Cos(x) * math.Cos(y)})
	}
	return e.Twist + .3*b.c.Offset[0]*b.push // the exhaust swirls a little
}

// quiet reports whether nothing pushes the rocket any more.
func (b *body) quiet(pwm *[16]uint16) bool {
	if b.engine != nil {
		return b.push < 1
	}
	return max(pwm[0], pwm[1], pwm[2], pwm[3]) <= 1000
}

func (f *Flight) trace(b *body, pwm *[16]uint16, res *Result) {
	const deg = 180 / math.Pi
	e, open := b.engine, 1.
	if b.folding() != nil {
		open = b.legs.open
	}
	now := Point{Height: b.height(), Climb: -b.v[2], Thrust: b.push, Swing: math.Hypot(e.Swing[0], e.Swing[1]) * deg, Valve: clamp((float64(pwm[15])-1000)/10, 0, 100),
		Tank: e.Tank() / 1e5, Chamber: e.Pressure / 1e5, Tilt: b.tilt(), X: e.Swing[0] * deg, Y: e.Swing[1] * deg, Legs: open}
	if f.Realtime.Load() {
		f.Now.Store(&now)
	}
	if b.fired < 0 {
		return
	}
	if res.Engine == nil {
		res.Engine = &EngineResult{}
	}
	r := res.Engine
	r.Left, r.Used, r.Pressure = math.Max(0, e.Nitrous*1000), e.Used*1000, now.Tank
	now.T = b.t - b.fired
	if !b.contact && e.Lit && now.T > 1.5 && pwm[15] > 1000 {
		if r.Most == 0 {
			r.Least, r.Drop = b.push, e.Drop
		}
		r.Least, r.Most, r.Drop = math.Min(r.Least, b.push), math.Max(r.Most, b.push), math.Min(r.Drop, e.Drop)
	}
	if now.T >= .05*float64(len(f.Trace)) {
		f.Trace = append(f.Trace, now)
	}
}
