// SPDX-License-Identifier: GPL-3.0-or-later

// Package hybrid is a model of a throttled hybrid engine: liquid nitrous oxide from a tank under its own vapour pressure
// flows through a servo valve and an injector into a chamber with solid fuel.
//
// EXPERIMENTAL. Nothing here has been compared with a measurement. See engines/hybrid-80n for sources and open questions.
package hybrid

import (
	"encoding/json"
	"errors"
	"math"
	"math/rand/v2"

	"github.com/JonathanHuettmann/hoplab/engines"
)

// Spec are the key figures of an engine, see engines/README.md for the units.
type Spec struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Status   string `json:"status"`
	Measured bool   `json:"measured"`
	Tank     struct {
		Volume      float64 `json:"volume"`      // l
		Fill        float64 `json:"fill"`        // g
		Temperature float64 `json:"temperature"` // °C
	} `json:"tank"`
	Valve struct {
		CdA   float64 `json:"cda"`   // mm², fully open
		Delay float64 `json:"delay"` // s, dead time
		Lag   float64 `json:"lag"`   // s, time constant
		Shape float64 `json:"shape"` // area = position^shape
	} `json:"valve"`
	Injector struct {
		CdA      float64 `json:"cda"`      // mm²
		TwoPhase float64 `json:"twoPhase"` // share of the flow that a liquid without boiling would have
	} `json:"injector"`
	Gimbal struct {
		Angle float64 `json:"angle"` // deg, largest swing of the nozzle in each direction
		Lag   float64 `json:"lag"`   // s
		Rate  float64 `json:"rate"`  // deg/s
	} `json:"gimbal"`
	Roll struct { // two small jets fed with vapour from the tank
		Torque float64 `json:"torque"` // N m
		Lag    float64 `json:"lag"`    // s
		Flow   float64 `json:"flow"`   // g/s at full torque
	} `json:"roll"`
	Grain struct {
		Fuel    string  `json:"fuel"`
		Outer   float64 `json:"outer"`   // mm
		Port    float64 `json:"port"`    // mm, before the burn
		Length  float64 `json:"length"`  // mm
		Density float64 `json:"density"` // kg/m³
		A       float64 `json:"a"`       // burn rate in mm/s = a G^n with G in kg/(m² s)
		N       float64 `json:"n"`
	} `json:"grain"`
	Chamber struct {
		Lag        float64 `json:"lag"`        // s, until the flame follows the flow
		Efficiency float64 `json:"efficiency"` // of combustion
		Gamma      float64 `json:"gamma"`
		Least      float64 `json:"least"` // bar, below it the flame goes out
	} `json:"chamber"`
	Nozzle struct {
		Throat     float64 `json:"throat"`    // mm
		Expansion  float64 `json:"expansion"` // exit area divided by throat area
		Efficiency float64 `json:"efficiency"`
	} `json:"nozzle"`
	CStar [][2]float64 `json:"cstar"` // oxidiser divided by fuel, characteristic velocity in m/s
}

// Read checks and returns the figures from an engine.json.
func Read(data []byte) (s Spec, err error) {
	if err = json.Unmarshal(data, &s); err != nil {
		return s, err
	}
	for _, v := range []float64{s.Tank.Volume, s.Tank.Fill, s.Valve.CdA, s.Valve.Lag, s.Valve.Shape, s.Injector.CdA, s.Injector.TwoPhase, s.Gimbal.Angle, s.Gimbal.Lag, s.Gimbal.Rate, s.Roll.Torque, s.Roll.Lag, s.Grain.Port, s.Grain.Length, s.Grain.Density, s.Grain.A, s.Grain.N, s.Chamber.Lag, s.Chamber.Efficiency, s.Nozzle.Throat, s.Nozzle.Efficiency} {
		if !(v > 0) {
			return s, errors.New("engine: a figure is missing or not above 0")
		}
	}
	if s.Chamber.Gamma <= 1 || s.Nozzle.Expansion <= 1 || s.Grain.Outer <= s.Grain.Port || len(s.CStar) < 2 {
		return s, errors.New("engine: gamma, expansion, grain or cstar are not plausible")
	}
	if s.Tank.Temperature < -30 || s.Tank.Temperature > 33 {
		return s, errors.New("engine: tank temperature must be between -30 and 33 °C")
	}
	if liquid(s.Tank.Temperature+273.15)*s.Tank.Volume*.95 < s.Tank.Fill {
		return s, errors.New("engine: too much nitrous oxide for this tank")
	}
	return s, nil
}

// Standard is the engine of engines/hybrid-80n.
func Standard() Spec {
	s, err := Read(engines.Hybrid80N)
	if err != nil {
		panic(err)
	}
	return s
}

// Saturated nitrous oxide, ESDU 91022. T in K, checked against CoolProp between -10 and 30 °C.
const criticalT, criticalP, criticalRho = 309.57, 72.51e5, 452.

func pressure(T float64) float64 {
	t := T / criticalT
	x := 1 - t
	return criticalP * math.Exp((-6.71893*x+1.35966*math.Pow(x, 1.5)-1.3779*math.Pow(x, 2.5)-4.051*math.Pow(x, 5))/t)
}

func liquid(T float64) float64 {
	x := 1 - T/criticalT
	return criticalRho * math.Exp(1.72328*math.Cbrt(x)-.8395*math.Pow(x, 2./3)+.5106*x-.10412*math.Pow(x, 4./3))
}

func vapour(T float64) float64 {
	x := criticalT/T - 1
	return criticalRho * math.Exp(-1.009*math.Cbrt(x)-6.28792*math.Pow(x, 2./3)+7.50332*x-7.90463*math.Pow(x, 4./3)+.629427*math.Pow(x, 5./3))
}

// latent is the heat of evaporation in J/kg.
func latent(T float64) float64 {
	x := 1 - T/criticalT
	a, b, c := math.Cbrt(x), math.Pow(x, 2./3), math.Pow(x, 4./3)
	return 1e3 * (324.012*a + 457.524*b - 360.698*x + 104.249*c)
}

func table(t [][2]float64, x float64) float64 {
	if x <= t[0][0] {
		return t[0][1]
	}
	for i := 1; i < len(t); i++ {
		if x < t[i][0] {
			a, b := t[i-1], t[i]
			return a[1] + (b[1]-a[1])*(x-a[0])/(b[0]-a[0])
		}
	}
	return t[len(t)-1][1]
}

var heat = [][2]float64{{243, 1900}, {263.15, 2100}, {273.15, 2270}, {283.15, 2570}, {293.15, 3200}, {298.15, 3910}, {303.15, 5750}} // J/(kg K)

const ambient = 101325.

// Engine is a running engine.
type Engine struct {
	Spec
	Nitrous  float64 // kg of liquid left
	T        float64 // K, tank
	Port     float64 // m
	Pressure float64 // Pa, chamber
	Position float64 // of the valve, 0 to 1
	Flow     float64 // kg/s, both propellants
	OF       float64 // oxidiser divided by fuel
	Drop     float64 // pressure drop across the injector divided by chamber pressure
	Lit, Out bool    // Out: the flame went out by itself
	Burnt    float64 // kg of fuel
	Used     float64 // kg, both
	queue    []float64
	burning  float64    // s
	Swing    [2]float64 // rad, nozzle: moment about x and y of the rocket
	Twist    float64    // N m
	exit     float64    // exit pressure divided by chamber pressure
}

func New(s Spec) *Engine {
	e := &Engine{Spec: s, T: s.Tank.Temperature + 273.15, Port: s.Grain.Port / 1000, Pressure: ambient}
	// Part of the filling is vapour above the liquid
	V, m, l, v := s.Tank.Volume/1000, s.Tank.Fill/1000, liquid(e.T), vapour(e.T)
	e.Nitrous = math.Max(0, (m-v*V)/(1-v/l))
	g := s.Chamber.Gamma
	lo, hi := 1.0001, 10.
	for range 60 { // Mach number at the exit
		M := (lo + hi) / 2
		if math.Pow(2/(g+1)*(1+(g-1)/2*M*M), (g+1)/2/(g-1))/M < s.Nozzle.Expansion {
			lo = M
		} else {
			hi = M
		}
	}
	e.exit = math.Pow(1+(g-1)/2*lo*lo, -g/(g-1))
	return e
}

func (e *Engine) throat() float64 { return math.Pi / 4 * math.Pow(e.Nozzle.Throat/1000, 2) }

// Tank returns the tank pressure in Pa.
func (e *Engine) Tank() float64 { return pressure(e.T) }

// Thrust in N at sea level.
func (e *Engine) Thrust() float64 {
	if e.Pressure < 1.2*ambient {
		return 0
	}
	g := e.Chamber.Gamma
	cf := math.Sqrt(2*g*g/(g-1)*math.Pow(2/(g+1), (g+1)/(g-1))*(1-math.Pow(e.exit, (g-1)/g))) + (e.exit-ambient/e.Pressure)*e.Nozzle.Expansion
	return math.Max(0, cf*e.Nozzle.Efficiency*e.Pressure*e.throat())
}

// Step moves the engine on by dt. Command is the wanted valve position. The igniter burns while ignite is true.
func (e *Engine) Step(dt, command float64, ignite bool) {
	e.queue = append(e.queue, math.Max(0, math.Min(1, command)))
	n := int(e.Valve.Delay / dt)
	if len(e.queue) > n {
		e.Position += (e.queue[len(e.queue)-1-n] - e.Position) * math.Min(1, dt/e.Valve.Lag)
		e.queue = e.queue[len(e.queue)-1-n:]
	}
	e.flow(dt, ignite)
}

// Steer moves the nozzle and the roll jets. The commands run from -1 to 1.
func (e *Engine) Steer(dt, x, y, twist float64) {
	limit := func(v, m float64) float64 { return math.Max(-m, math.Min(m, v)) }
	const deg = math.Pi / 180
	for i, c := range []float64{x, y} {
		step := (limit(c, 1)*e.Gimbal.Angle*deg - e.Swing[i]) * math.Min(1, dt/e.Gimbal.Lag)
		e.Swing[i] += limit(step, e.Gimbal.Rate*deg*dt)
	}
	e.Twist += (limit(twist, 1)*e.Roll.Torque - e.Twist) * math.Min(1, dt/e.Roll.Lag)
	if gas := math.Abs(e.Twist) / e.Roll.Torque * e.Roll.Flow / 1000 * dt; e.Nitrous > gas {
		e.Nitrous -= gas
		e.Used += gas
	} else {
		e.Twist = 0
	}
}

func (e *Engine) flow(dt float64, ignite bool) {
	tank, rho := e.Tank(), liquid(e.T)
	area := e.Valve.CdA * math.Pow(e.Position, e.Valve.Shape)
	ox := 0.
	e.Drop = 0
	if area > .01 && tank > e.Pressure {
		total := 1 / math.Sqrt(1/(area*area)+1/(e.Injector.CdA*e.Injector.CdA)) // valve and injector in series
		ox = e.Injector.TwoPhase * total * 1e-6 * math.Sqrt(2*rho*(tank-e.Pressure))
		if e.Nitrous <= 0 { // only vapour left
			ox *= math.Sqrt(vapour(e.T) / rho)
		}
		e.Drop = (tank - e.Pressure) * math.Pow(total/e.Injector.CdA, 2) / e.Pressure
	}
	if ignite && ox > .003 && !e.Out {
		e.Lit = true
	}
	fuel := 0.
	if e.Lit {
		e.burning += dt
		G := ox / (math.Pi / 4 * e.Port * e.Port)
		r := e.Grain.A / 1000 * math.Pow(G, e.Grain.N)
		if e.Port >= e.Grain.Outer/1000 {
			r = 0 // burnt through
		}
		fuel = e.Grain.Density * math.Pi * e.Port * e.Grain.Length / 1000 * r
		e.Port += 2 * r * dt
	}
	e.Flow = ox + fuel
	want := ambient
	if fuel > 0 {
		e.OF = ox / fuel
		want = math.Max(ambient, e.Flow*table(e.CStar, e.OF)*e.Chamber.Efficiency/e.throat())
	}
	e.Pressure += (want - e.Pressure) * math.Min(1, dt/e.Chamber.Lag)
	if e.Lit && e.burning > .5 && e.Pressure < e.Chamber.Least*1e5 {
		e.Lit, e.Out = false, true
	}
	e.Burnt += fuel * dt
	e.Used += e.Flow * dt
	if e.Nitrous > 0 {
		// Vapour fills the space of the liquid that left. Evaporating it cools the rest, so the pressure drops.
		steam := vapour(e.T) * ox * dt / rho
		e.T -= steam * latent(e.T) / (math.Max(.03, e.Nitrous) * table(heat, e.T))
		e.Nitrous -= ox*dt + steam
	}
}

// Steady returns the thrust in N of a fresh engine for a valve position.
func (s Spec) Steady(position float64) (thrust, flow float64) {
	e := New(s)
	e.Position, e.Lit, e.Pressure = position, true, 15e5
	for range 600 {
		e.flow(.002, true)
		if e.Out {
			return 0, 0
		}
		e.T, e.Port, e.Nitrous = s.Tank.Temperature+273.15, s.Grain.Port/1000, 1
	}
	return e.Thrust(), e.Flow
}

// Vary adds manufacturing spread and model uncertainty.
func (s Spec) Vary(r *rand.Rand) Spec {
	g := func(sd float64) float64 { return math.Max(.7, 1+sd*r.NormFloat64()) }
	s.Tank.Temperature = math.Min(28, s.Tank.Temperature+3*r.NormFloat64())
	s.Valve.CdA *= g(.04)
	s.Valve.Delay *= g(.2)
	s.Valve.Lag *= g(.2)
	s.Gimbal.Lag *= g(.2)
	s.Injector.TwoPhase *= g(.06)
	s.Grain.A *= g(.1)
	s.Chamber.Lag *= g(.25)
	s.Chamber.Efficiency = math.Min(.98, s.Chamber.Efficiency*g(.03))
	return s
}
