// SPDX-License-Identifier: GPL-3.0-or-later

// Package sim flies the rocket in ArduPilot's simulator (SITL) with our own flight model.
//
// Frames: world NED (north, east, down), body x forward, y right, z towards the tail. SI units.
// Not measured but assumed: propeller thrust, spool-up, thrust losses, drag, leg stiffness.
package sim

import (
	"math"
	"math/rand/v2"

	"github.com/JonathanHuettmann/hoplab/internal/hybrid"
	"github.com/JonathanHuettmann/hoplab/internal/rocket"
)

type vec = [3]float64

// Case is one test flight: the rocket plus everything that can deviate from the ideal.
type Case struct {
	Seed       uint64
	Mass       float64 // kg at lift-off
	CG         float64 // m above ground
	Pitch      float64 // kg m²
	Roll       float64
	Motor      rocket.Motor
	Count      int // solid motors per firing
	Firings    int
	Gap        float64 // s between two firings
	Fins       bool
	Fast       float64    // m/s, above it large fins lead. 0: the rocket has no large fins
	Flaps      bool       // four servos move a flap on each fin
	FlapTrim   [4]float64 // rad, how crooked each flap is set
	FlapStuck  float64    // s after ignition when the first flap jams at full travel, 0 = never
	Drive      rocket.Propulsion
	Legs       rocket.Legs
	Sensor     float64 // m, range sensor above the ground while the rocket stands, 0: 0.1
	Cells      int
	Gain       [2]float64 // see rocket.Report
	Thrust     [4]float64 // factor per propeller
	Spool      float64    // s, time constant
	WashLoss   float64    // thrust loss in the rocket's own downwash
	Solid      float64    // factor on solid motor thrust
	Tilt       [2]float64 // thrust direction error, rad
	Offset     [2]float64 // thrust axis next to the centre of gravity, m
	Wind       [2]float64 // mean wind north, east, m/s
	Gust       float64    // m/s
	Duds       int        // solid motors of the first firing that never ignite
	Duds2      int        // the same for the second firing
	Together   bool       // the second pair ignites with the first
	LateFire   float64    // s, ignition delay
	PropOut    float64    // s after ignition when propeller 1 fails, 0 = never
	RangeStuck bool       // range sensor always reports what it reads on the ground
	Hoods      bool       // cameras on both sides
	Rail       float64    // m, guided length of the launch tower, 0: none
	Lean       [2]float64 // rad, how far the tower is out of plumb
	Land       [2]float64 // m north and east, where to land. Beside the tower if there is one
	WeakPack   bool       // thrust 25 % low, the voltage breaks down under load
	Skew       float64    // rad, flight controller not mounted straight
	Switch     bool       // one switch of the arms or legs reports open all the time
	Hover      float64    // m, only hover at this height on a tether, 0: a real flight
	HoverTime  float64    // s
	Cord       float64    // m, length of the tether

	// Only for the experiment with a throttled engine, see hybrid.go
	Hybrid *Hybrid
	High   *High   // only for the kilometre rocket, see high.go
	Size   float64 // length compared with the standard rocket, 0 means 1
}

func (c *Case) size() float64 {
	if c.Size > 0 {
		return c.Size
	}
	return 1
}

// NewCase returns ideal conditions for a rocket.
func NewCase(c rocket.Config, r rocket.Report) Case {
	if e := r.Engine; e != nil {
		return engineCase(e.Spec, e.Hop, e.Speed, e.Open, e.Folded)
	}
	if r.High != nil {
		return highCase(c, r)
	}
	fast := 0.
	if c.Fins && c.Large {
		fast = r.PropSpeed
	}
	return Case{Mass: r.Mass / 1000, CG: r.CG / 1000, Pitch: r.Pitch, Roll: r.Roll, Fast: fast, Motor: r.Motor, Count: c.Count, Firings: c.Firings(), Gap: r.Gap, Fins: c.Fins, Flaps: c.HasFlaps(), Drive: r.Drive, Legs: r.Legs, Cells: r.Cells, Gain: r.Gain, Sensor: r.Sensor, Hoods: c.Camera != "",
		Thrust: [4]float64{1, 1, 1, 1}, Spool: .04, WashLoss: .1, Solid: 1}
}

// WindShare is the part of the wind at flight height that is left near the ground.
func WindShare(height float64) float64 { return math.Min(1, .4+height/25) }

// Vary adds random wind, manufacturing spread and model uncertainty.
func (c Case) Vary(seed uint64, maxWind float64) Case {
	r := rand.New(rand.NewPCG(seed, 1))
	g := func(mean, sd float64) float64 { return mean + sd*r.NormFloat64() }
	u := func(a, b float64) float64 { return a + (b-a)*r.Float64() }
	c.Seed = seed
	w, d := u(0, maxWind), u(0, 2*math.Pi)
	c.Wind, c.Gust = [2]float64{w * math.Cos(d), w * math.Sin(d)}, .2*w
	c.Mass *= g(1, .03)
	c.Pitch *= g(1, .1)
	c.Roll *= g(1, .1)
	k := g(1, .07)
	for i := range c.Thrust {
		c.Thrust[i] = k * g(1, .02)
	}
	c.Spool, c.WashLoss, c.Solid = u(.03, .07), u(0, .3), g(1, .04)
	if c.Flaps {
		s := rand.New(rand.NewPCG(seed, 8))
		for i := range c.FlapTrim {
			c.FlapTrim[i] = s.NormFloat64() * .0175
		}
	}
	if c.Rail > 0 { // set up with a spirit level
		s := rand.New(rand.NewPCG(seed, 7))
		c.Lean = [2]float64{s.NormFloat64() * .0087, s.NormFloat64() * .0087}
	}
	c.Tilt, c.Offset = [2]float64{g(0, .0087), g(0, .0087)}, [2]float64{g(0, .001), g(0, .001)}
	if c.Hybrid != nil { // the engine varies too
		h := *c.Hybrid
		h.Engine = h.Engine.Vary(rand.New(rand.NewPCG(seed, 5)))
		c.Hybrid = &h
	}
	if c.High != nil {
		c.Tilt[0], c.Tilt[1] = c.Tilt[0]/2, c.Tilt[1]/2 // a motor five times as long, held at both ends, sits straighter
		c.High = c.High.vary(rand.New(rand.NewPCG(seed, 6)))
	}
	return c
}

const (
	hybridArea = .012 // drag area of the rocket with the throttled engine along the axis, legs open, m²
	sideArea   = .078 // drag area of the tube across, m²
	chuteArea  = .55  // drag area of the emergency parachute, m²
	friction   = .6
	finRadius  = .066        // from the centre line to the middle of a fin, m
	yawPerLift = .013 / .129 // turning moment per thrust and propeller diameter
)

type body struct {
	c             Case
	rng           *rand.Rand
	p, v, w, acc  vec
	q             [4]float64
	t, fired      float64 // fired: time of the ignition command, <0 before
	fired2        float64 // the same for the second pair
	spark         float64 // s the igniter output was on
	mass          float64
	u, noise      [4]float64
	gust          [2]float64
	guided        bool // by the launch tower
	contact       bool
	amps, wattSec float64
	chute         float64 // time of release, <0 before
	engine        *hybrid.Engine
	push          float64 // N, of the throttled engine
	legs          legs
	rods          []rocket.Rod
	blunts        []rocket.Blunt
	high          *high
	burnt         float64    // N s, solid motors
	taut          float64    // s the tether was tight
	flap          [4]float64 // rad: front, back, right, left
}

func newBody(c Case) *body {
	if c.Hybrid != nil && c.Hybrid.Fold != nil { // the case describes the rocket with open legs
		f := c.Hybrid.Fold
		c.CG, c.Pitch, c.Roll = c.CG+f.CG, c.Pitch*f.Pitch, c.Roll*f.Roll
	}
	b := &body{c: c, rng: rand.New(rand.NewPCG(c.Seed, 2)), p: vec{0, 0, -c.CG}, q: [4]float64{1}, fired: -1, fired2: -1, chute: -1, mass: c.Mass, acc: vec{0, 0, -rocket.G}, contact: true}
	if c.Hybrid != nil {
		b.engine = hybrid.New(c.Hybrid.Engine)
	}
	if c.High != nil {
		b.high = &high{out: -1}
	}
	if b.guided = c.Rail > 0; b.guided {
		x, y := c.Lean[0]/2, c.Lean[1]/2
		b.q = [4]float64{math.Sqrt(1 - x*x - y*y), x, y, 0}
	}
	return b
}

// sensor is the height of the range sensor above the ground while the rocket stands, in m.
func (c *Case) sensor() float64 {
	if c.Sensor > 0 {
		return c.Sensor
	}
	return .1
}

// airOutside is the air on legs, propeller arms and motors, each at its own place. While falling the legs lead and want to turn
// the rocket around, and all of them brake every turn.
func (b *body) airOutside(va vec, add func(at, f vec)) {
	if b.rods == nil {
		b.rods, b.blunts = rocket.Outside(b.c.Legs, b.c.Drive.Radius)
	}
	base := b.c.CG - b.c.Legs.Lift()
	place := func(p [3]float64) vec { return vec{p[0], p[1], base - p[2]} }
	push := func(at vec, k float64, axis *vec) {
		v := cross(b.w, at)
		for i := range v {
			v[i] += va[i]
		}
		if axis != nil { // only the wind across a rod counts
			along := v[0]*axis[0] + v[1]*axis[1] + v[2]*axis[2]
			for i := range v {
				v[i] -= along * axis[i]
			}
		}
		k *= -.5 * rocket.Rho * math.Sqrt(v[0]*v[0]+v[1]*v[1]+v[2]*v[2])
		add(at, vec{k * v[0], k * v[1], k * v[2]})
	}
	for _, r := range b.rods {
		p, q := place(r.From), place(r.To)
		u := vec{q[0] - p[0], q[1] - p[1], q[2] - p[2]}
		long := math.Sqrt(u[0]*u[0] + u[1]*u[1] + u[2]*u[2])
		for i := range u {
			u[i] /= long
		}
		for _, t := range [...]float64{.25, .75} {
			push(vec{p[0] + u[0]*long*t, p[1] + u[1]*long*t, p[2] + u[2]*long*t}, r.Drag*long/2, &u)
		}
	}
	for _, x := range b.blunts {
		push(place(x.At), x.Area, nil)
	}
}

func (b *body) matrix() [3][3]float64 {
	q, x, y, z := b.q[0], b.q[1], b.q[2], b.q[3]
	return [3][3]float64{{1 - 2*(y*y+z*z), 2 * (x*y - q*z), 2 * (x*z + q*y)}, {2 * (x*y + q*z), 1 - 2*(x*x+z*z), 2 * (y*z - q*x)}, {2 * (x*z - q*y), 2 * (y*z + q*x), 1 - 2*(x*x+y*y)}}
}

func toBody(R *[3][3]float64, a vec) (o vec) {
	for i := range o {
		o[i] = R[0][i]*a[0] + R[1][i]*a[1] + R[2][i]*a[2]
	}
	return
}

func toWorld(R *[3][3]float64, a vec) (o vec) {
	for i := range o {
		o[i] = R[i][0]*a[0] + R[i][1]*a[1] + R[i][2]*a[2]
	}
	return
}

func cross(a, b vec) vec {
	return vec{a[1]*b[2] - a[2]*b[1], a[2]*b[0] - a[0]*b[2], a[0]*b[1] - a[1]*b[0]}
}

func (b *body) height() float64 { return -b.p[2] - b.c.CG }

func (b *body) tilt() float64 {
	R := b.matrix()
	return math.Acos(math.Max(-1, math.Min(1, R[2][2]))) * 180 / math.Pi
}

// FlapPulse is how far the servo signal leaves its middle for full travel, in µs.
const FlapPulse = 270

// moveFlaps follows the servo signals: outputs 5 to 8 are the front, back, right and left flap. All four sit on the rocket in the
// same way, so for the same signal opposite flaps push in opposite directions.
func (b *body) moveFlaps(pwm *[16]uint16, dt float64) {
	const most, fastest = rocket.FlapTurn * math.Pi / 180, 4. // rad, rad/s
	for i := range b.flap {
		want := 0.
		if pwm[4+i] > 500 { // no signal: the servo stays in the middle
			want = max(-1, min(1, (float64(pwm[4+i])-1500)/FlapPulse)) * most
			if i%2 == 1 {
				want = -want
			}
		}
		if i == 0 && b.c.FlapStuck > 0 && b.fired >= 0 && b.t-b.fired > b.c.FlapStuck {
			want = most
		}
		b.flap[i] += max(-fastest, min(fastest, (want+b.c.FlapTrim[i]-b.flap[i])/.03)) * dt
	}
}

// step advances the model by dt with ArduPilot's servo outputs.
func (b *body) step(pwm *[16]uint16, dt float64) {
	c, R, g := &b.c, b.matrix(), b.rng.NormFloat64
	if pwm[8] > 1700 {
		b.spark += dt
	}
	if pwm[8] > 1700 && b.fired < 0 {
		b.fired = b.t
	}
	if b.fired2 < 0 && (pwm[14] > 1700 || c.Together && b.fired >= 0) {
		b.fired2 = b.t
	}
	if pwm[9] > 1700 && b.chute < 0 {
		b.chute = b.t
	}
	// Wind: mean plus gusts, weaker near the ground
	h := -b.p[2]
	k, dense := WindShare(h), 1.
	if c.High != nil {
		k, dense = c.High.wind(h), rocket.Air(h)/rocket.Rho
	}
	for i := range b.gust {
		b.gust[i] += -b.gust[i]*dt/1.5 + math.Sqrt(2*dt/1.5)*c.Gust*g()
	}
	air := vec{b.v[0] - k*(c.Wind[0]+b.gust[0]), b.v[1] - k*(c.Wind[1]+b.gust[1]), b.v[2]}
	va := toBody(&R, air)
	up := -va[2]

	// Propellers: 1 right, 2 left (counter-clockwise), 3 front, 4 back (clockwise)
	var T [4]float64
	b.amps = 0
	full, propArea := c.Drive.Thrust*dense, c.Drive.Area()
	if c.WeakPack {
		full *= .75
	}
	for i := range T {
		want := math.Max(0, math.Min(1, (float64(pwm[i])-1000)/1000))
		if i == 0 && c.PropOut > 0 && b.fired >= 0 && b.t-b.fired > c.PropOut {
			want = 0
		}
		if b.high != nil && (b.high.arms < 1 || c.High.ArmStays && i == 0) { // folded propellers cannot turn
			b.high.struck = b.high.struck || b.u[i] > .2 && b.high.arms < 1
			if want = math.Min(want, .3); b.high.arms >= 1 {
				want = 0
			}
		}
		b.u[i] += (want - b.u[i]) * dt / c.Spool
		u := b.u[i]
		t := full * c.Thrust[i] * (.35*u + .65*u*u)
		b.noise[i] += -b.noise[i]*dt/.15 + math.Sqrt(2*dt/.15)*g()
		if up > 0 {
			t *= c.Drive.Climb(up, u)
		} else if t > .05 { // vortex ring: strongest when sinking about as fast as the downwash
			x := -up / math.Sqrt(t/(2*rocket.Rho*propArea))
			e := (x - 1.2) / .6
			t *= 1 - c.WashLoss*math.Exp(-e*e)*(1+.4*b.noise[i])
		}
		if T[i] = math.Max(0, t); b.high != nil && b.high.arms < 1 {
			T[i] = 0
		}
		b.amps += c.Drive.Current(T[i])
	}
	b.wattSec += b.amps * c.Drive.Volts * dt
	r := c.Drive.Radius
	F := vec{0, 0, -(T[0] + T[1] + T[2] + T[3])}
	M := vec{r * (T[1] - T[0]), r * (T[2] - T[3]), yawPerLift * c.Drive.Diameter * (T[0] + T[1] - T[2] - T[3])}
	add := func(at, f vec) {
		m := cross(at, f)
		for i := range F {
			F[i] += f[i]
			M[i] += m[i]
		}
	}

	// Solid motors
	for i, o := range rocket.Layout(c.Count, c.Firings, c.Motor.Diameter) {
		fired, k, duds := b.fired, i, c.Duds
		late := c.LateFire
		if i >= c.Count {
			fired, k, duds, late = b.fired2, i-c.Count, c.Duds2, 0
		}
		if fired < 0 || k < duds {
			continue
		}
		if s := c.Motor.Thrust(b.t-fired-late) * c.Solid; s > 0 {
			add(vec{o[0] + c.Offset[0], o[1] + c.Offset[1], c.CG - c.Legs.Clearance/1000}, vec{c.Tilt[0] * s, c.Tilt[1] * s, -s})
			b.mass -= c.Motor.Propellant / 1000 * s * dt / (c.Motor.Impulse() * c.Solid)
			b.burnt += s * dt
		}
	}

	if b.engine != nil {
		b.unfold(pwm[14] > 1700, dt)
		M[2] += b.runEngine(pwm, dt, add)
	}
	if b.high != nil {
		b.runHigh(pwm, dt, add)
	}

	// Air: cross flow on the body, slender-body lift at the leading end, tail fins
	side := math.Hypot(va[0], va[1])
	size := c.size()
	area := size * size
	axial, across := b.drag()
	extra := 0. // along the axis, m²
	if b.c.Hoods {
		extra += rocket.CameraDrag
	}
	cd := .5 * rocket.Rho * sideArea * area * across * side
	lift := rocket.Rho * math.Pi * .035 * .035 * area * math.Abs(va[2])
	zl := .26 * size
	if up > 0 {
		zl = -.42 * size
	}
	fin, base := 0., c.CG-c.Legs.Lift() // base: down to the ground if it stood on the standard legs
	finZ := base - .185*size
	if c.Hybrid != nil {
		finZ = base - .39 // at the lower end of the tube, the chamber below has to swing
	}
	if c.Fins {
		fin = .5 * rocket.Rho * 3.5 * rocket.FinArea * area * math.Abs(va[2])
		if c.Fast > 0 {
			fin *= rocket.LargeFinArea / rocket.FinArea
		}
	}
	if c.Flaps {
		b.moveFlaps(pwm, dt)
		if up > 0 { // falling, the air meets the flaps first and they hardly turn it
			for i, d := range b.flap {
				f := fin / 2 * rocket.FlapEffect * up * math.Sin(d)
				at, push := vec{finRadius, 0, finZ}, vec{0, f, 0}
				if i > 1 {
					at, push = vec{0, finRadius, finZ}, vec{f, 0, 0}
				}
				if i%2 == 1 {
					at[0], at[1] = -at[0], -at[1]
				}
				push[2] = math.Abs(f * math.Sin(d))
				add(at, push)
			}
		}
		extra += rocket.FlapDrag
	}
	if b.high != nil {
		b.airHigh(va, add)
	} else {
		for _, x := range [][2]float64{{base - .5*size, cd}, {zl, lift}, {finZ, fin}} {
			add(vec{0, 0, x[0]}, vec{-x[1] * va[0], -x[1] * va[1], 0})
		}
		along := hybridArea*axial + extra
		if c.Hybrid == nil {
			along = rocket.TubeDrag + extra
			b.airOutside(va, add)
		}
		F[2] -= .5 * rocket.Rho * along * area * math.Abs(va[2]) * va[2]
	}
	for i, d := range []float64{.02, .02, .0005} {
		M[i] -= d * b.w[i] * (.1 + math.Abs(b.w[i])*.1)
	}
	if b.chute >= 0 { // opens over half a second, pulls at the upper body
		open := math.Min(1, math.Max(0, (b.t-b.chute-.3)/.5))
		s := math.Sqrt(air[0]*air[0] + air[1]*air[1] + air[2]*air[2])
		f, canopy, strong := vec{}, chuteArea, 40.
		if c.Hybrid != nil {
			canopy = c.Hybrid.Canopy
		}
		if c.High != nil {
			canopy, strong = c.High.Canopy, 120/math.Max(1, s/10)
		}
		for i := range f {
			f[i] = -math.Min(.5*rocket.Rho*canopy*open*s, strong) * air[i]
		}
		pull := -.25 * size
		if c.High != nil {
			pull = c.CG - 1.4
		}
		add(vec{0, 0, pull}, toBody(&R, f))
		for i := range M {
			M[i] -= .02 * area * area * open * b.w[i]
		}
	}

	// Four feet on the ground
	b.contact = false
	if h < c.CG+.15 {
		a := c.Legs.Radius / 1000 / math.Sqrt2
		for i, s := range [][2]float64{{1, 1}, {1, -1}, {-1, 1}, {-1, -1}, {0, 0}} {
			foot := vec{s[0] * a, s[1] * a, c.CG}
			if i == 4 { // without legs it lands on the nozzle
				foot[2] -= c.Legs.Clearance / 1000
			}
			if i < 4 && !b.stands(i) || i == 4 && b.folding() == nil {
				continue
			}
			deep := b.p[2] + toWorld(&R, foot)[2]
			if deep <= 0 {
				continue
			}
			b.contact = true
			vf := toWorld(&R, cross(b.w, foot))
			for i := range vf {
				vf[i] += b.v[i]
			}
			N := math.Max(0, c.Legs.Stiffness*deep+c.Legs.Damping*vf[2])
			kr := 12.
			if s := math.Hypot(vf[0], vf[1]); s > 1e-6 {
				kr = math.Min(12, friction*N/s)
			}
			add(foot, toBody(&R, vec{-kr * vf[0], -kr * vf[1], -N}))
		}
		// Body lying on its side
		if deep := b.p[2] + .035; deep > 0 {
			b.contact = true
			add(vec{}, toBody(&R, vec{-5 * b.v[0], -5 * b.v[1], -math.Max(0, 3000*deep+40*b.v[2])}))
			for i := range M {
				M[i] -= .05 * b.w[i]
			}
		}
	}

	if c.Cord > 0 { // from the ground to the lower end of the rocket, elastic, pulls only
		at := vec{0, 0, c.CG - c.Legs.Clearance/1000}
		end, turn := toWorld(&R, at), toWorld(&R, cross(b.w, at))
		far := 0.
		for i := range end {
			end[i] += b.p[i]
			turn[i] += b.v[i]
			far += end[i] * end[i]
		}
		if far = math.Sqrt(far); far > c.Cord {
			b.taut += dt
			out := (end[0]*turn[0] + end[1]*turn[1] + end[2]*turn[2]) / far
			pull := math.Max(0, 400*(far-c.Cord)+6*out)
			add(at, toBody(&R, vec{-pull * end[0] / far, -pull * end[1] / far, -pull * end[2] / far}))
		}
	}

	mass := b.mass
	if b.guided = b.guided && b.height() < c.Rail; b.guided {
		F[0], F[1], M = 0, 0, vec{}
		mass += rocket.Carriage
	}
	for i := range b.acc {
		b.acc[i] = F[i] / mass
	}
	aw := toWorld(&R, b.acc)
	aw[2] += rocket.G
	if b.guided { // only along the rail
		along := aw[0]*R[0][2] + aw[1]*R[1][2] + aw[2]*R[2][2]
		aw = vec{along * R[0][2], along * R[1][2], along * R[2][2]}
	}
	for i := range b.v {
		b.v[i] += aw[i] * dt
		b.p[i] += b.v[i] * dt
	}
	I, J, w := c.Pitch, c.Roll, b.w
	b.w = vec{w[0] + (M[0]-(J-I)*w[1]*w[2])/I*dt, w[1] + (M[1]-(I-J)*w[0]*w[2])/I*dt, w[2] + M[2]/J*dt}
	x, y, z, q := b.w[0]*dt/2, b.w[1]*dt/2, b.w[2]*dt/2, b.q
	n := [4]float64{q[0] - q[1]*x - q[2]*y - q[3]*z, q[1] + q[0]*x + q[2]*z - q[3]*y, q[2] + q[0]*y - q[1]*z + q[3]*x, q[3] + q[0]*z + q[1]*y - q[2]*x}
	l := math.Sqrt(n[0]*n[0] + n[1]*n[1] + n[2]*n[2] + n[3]*n[3])
	for i := range n {
		b.q[i] = n[i] / l
	}
	b.t += dt
}
