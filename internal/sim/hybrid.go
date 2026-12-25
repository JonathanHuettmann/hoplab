// SPDX-License-Identifier: GPL-3.0-or-later

package sim

import (
	"math"
	"math/rand/v2"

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
}

// Estimated masses in g, height of the centre above the ground and length in mm
var hybridParts = [][3]float64{
	{650, 640, 300}, {180, 640, 300}, {260, 430, 90}, {190, 450, 50}, {90, 350, 20}, {520, 250, 200}, {130, 165, 30}, {40, 330, 20}, {40, 420, 60}, // tank, safety fittings, throttle valve, shut-off valve, injector, chamber, nozzle, igniter, sensors
	{170, 340, 60}, {120, 900, 60}, {420, 800, 1300}, {250, 700, 900}, {380, 190, 380}, {80, 950, 60}, {120, 1000, 60}, {230, 1160, 160}, {25, 1330, 20}, {110, 700, 800}, {80, 700, 900}, // gimbal with servos, roll jets, structure, legs, battery, electronics, parachute, GPS, cables, screws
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
ATC_RAT_RLL_P 0.6
ATC_RAT_RLL_I 0.3
ATC_RAT_RLL_D 0.02
ATC_RAT_PIT_P 0.6
ATC_RAT_PIT_I 0.3
ATC_RAT_PIT_D 0.02
ATC_RAT_YAW_P 0.3
ATC_RAT_YAW_I 0.05
ATC_RAT_YAW_D 0
`

// NewHybrid returns the case for the experiment and the mass at lift-off in kg.
func NewHybrid(spec hybrid.Spec, s HybridSetup, legs rocket.Legs) Case {
	clamp := func(v, lo, hi float64) float64 { return math.Max(lo, math.Min(hi, v)) }
	spec.Valve.Lag = clamp(s.Lag, .01, .6)
	spec.Tank.Temperature = clamp(s.Temperature, -10, 27)
	list := append([][3]float64{{spec.Tank.Fill, 620, 220}, {spec.Grain.Density * math.Pi / 4 * (spec.Grain.Outer*spec.Grain.Outer - spec.Grain.Port*spec.Grain.Port) * spec.Grain.Length * 1e-6, 250, spec.Grain.Length}, {clamp(s.Ballast, 0, 3) * 1000, 1230, 60}}, hybridParts...)
	m, cg, pitch := 0., 0., 0.
	for _, p := range list {
		m += p[0]
		cg += p[0] * p[1]
	}
	cg /= m
	for _, p := range list {
		pitch += p[0] / 1000 * (math.Pow((p[1]-cg)/1000, 2) + p[2]*p[2]/12e6)
	}
	c := Case{Mass: m / 1000, CG: cg / 1000, Pitch: pitch, Roll: .38*.24*.24 + m/1000*.05*.05/2, Count: 1, Firings: 1, Fins: true, Cells: 4, Gain: [2]float64{1, 1},
		Thrust: [4]float64{1, 1, 1, 1}, Spool: .04, Solid: 1, Size: 1.55, Legs: legs}
	c.Drive = rocket.Propulsion{Diameter: .1, Radius: .1, Zero: 50, Volts: 14.8, Eff: [][2]float64{{0, .5}, {1, .5}}} // no propellers, no thrust
	k := c.Mass / 1.07
	c.Legs.Radius, c.Legs.Clearance, c.Legs.Stiffness, c.Legs.Damping = 430, 1000*rocket.NozzleHeight, legs.Stiffness*k, legs.Damping*k
	h := &Hybrid{Engine: spec, Hop: clamp(s.Hop, 5, 100), Speed: clamp(s.Speed, 2, 15), Canopy: 2 * c.Mass * rocket.G / (rocket.Rho * 5.5 * 5.5)}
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

// VaryHybrid adds random wind, spread and model uncertainty, also in the engine.
func (c Case) VaryHybrid(seed uint64, maxWind float64) Case {
	c = c.Vary(seed, maxWind)
	h := *c.Hybrid
	h.Engine = h.Engine.Vary(rand.New(rand.NewPCG(seed, 5)))
	c.Hybrid = &h
	return c
}

func (h *Hybrid) values(c Case, v map[string]float64) map[string]float64 {
	v["MASS"], v["HOP"], v["RISE"], v["SINK"], v["ISP"] = c.Mass, h.Hop, h.Speed, h.Speed, h.isp
	delete(v, "WEIGHT")
	return v
}

// HybridFaults are failures of the engine.
var HybridFaults = []Fault{
	{ID: "no-ignition", Name: rocket.Text{DE: "Triebwerk zündet nicht", EN: "Engine does not ignite"}, Want: []string{"no-ignition"}, Change: func(c *Case) { c.Hybrid.FlameOut = 1e-6 }},
	{ID: "flame-out", Name: rocket.Text{DE: "Flamme geht nach 6 s aus", EN: "Flame goes out after 6 s"}, Want: []string{"parachute"}, Change: func(c *Case) { c.Hybrid.FlameOut = 6 }},
	{ID: "valve-stuck", Name: rocket.Text{DE: "Ventil klemmt nach 8 s", EN: "Valve sticks after 8 s"}, Want: []string{"parachute"}, Change: func(c *Case) { c.Hybrid.Stuck = 8 }},
	{ID: "nozzle-stuck", Name: rocket.Text{DE: "Düse lässt sich nach 6 s nicht mehr schwenken", EN: "Nozzle no longer swings after 6 s"}, Want: []string{"parachute"}, Change: func(c *Case) { c.Hybrid.Stiff = 6 }},
	{ID: "roll-jets", Name: rocket.Text{DE: "Rolldüsen ohne Wirkung", EN: "Roll jets do nothing"}, Want: []string{"landed", "far", "parachute"}, Change: func(c *Case) { c.Hybrid.NoRoll = true }},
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
	if b.fired < 0 {
		return
	}
	if res.Engine == nil {
		res.Engine = &EngineResult{}
	}
	r, e := res.Engine, b.engine
	r.Left, r.Used, r.Pressure = math.Max(0, e.Nitrous*1000), e.Used*1000, e.Tank()/1e5
	if t := b.t - b.fired; !b.contact && e.Lit && t > 1.5 && pwm[15] > 1000 {
		if r.Most == 0 {
			r.Least, r.Drop = b.push, e.Drop
		}
		r.Least, r.Most, r.Drop = math.Min(r.Least, b.push), math.Max(r.Most, b.push), math.Min(r.Drop, e.Drop)
	}
	if t := b.t - b.fired; t >= .05*float64(len(f.Trace)) {
		f.Trace = append(f.Trace, Point{t, b.height(), -b.v[2], b.push, math.Hypot(e.Swing[0], e.Swing[1]) * 180 / math.Pi, (float64(pwm[15]) - 1000) / 10, e.Tank() / 1e5, e.Pressure / 1e5, b.tilt()})
	}
}
