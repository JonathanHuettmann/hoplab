// SPDX-License-Identifier: GPL-3.0-or-later

// Package rocket describes the rocket and derives mass, balance and expected performance.
// Dimensions and masses follow the concept drawing, draft D.
package rocket

import (
	"encoding/json"
	"math"
)

const (
	G   = 9.81
	Rho = 1.225

	PropCount    = 4
	PropDiameter = 0.129
	PropThrust   = 1.1 * G // N per propeller, static. Assumption until the test bench has run
	MotorRadius  = 0.108
	FinArea      = 0.006 // m², two opposite fins
	FootRadius   = 0.270
	NozzleHeight = 0.150
	BayFloor     = 699.0 // mm above ground
	BayHeight    = 85.0  // mm
	BayMass      = 100.0 // g
	MountLength  = 80.0  // mm, space for solid motors
	MountRadius  = 32.0  // mm
	BatteryWh    = 1.5 * 14.8
	Volts        = 14.8
	Efficiency   = 0.55 // overall, assumption
)

// Text is a message in all supported languages. English is the base language.
type Text struct {
	EN string `json:"en"`
	DE string `json:"de"`
}

// UnmarshalJSON accepts plain English text or an object with translations.
func (t *Text) UnmarshalJSON(data []byte) error {
	if len(data) > 0 && data[0] == '"' {
		if err := json.Unmarshal(data, &t.EN); err != nil {
			return err
		}
		t.DE = t.EN
		return nil
	}
	type plain Text
	if err := json.Unmarshal(data, (*plain)(t)); err != nil {
		return err
	}
	if t.EN == "" {
		t.EN = t.DE
	}
	if t.DE == "" {
		t.DE = t.EN
	}
	return nil
}

// Motor is a commercial solid motor.
type Motor struct {
	ID         string       `json:"id"`
	Name       string       `json:"name"`
	Diameter   float64      `json:"diameter"`   // mm
	Length     float64      `json:"length"`     // mm
	Mass       float64      `json:"mass"`       // g
	Propellant float64      `json:"propellant"` // g
	Curve      [][2]float64 `json:"curve"`      // s, N
}

// Thrust returns the thrust in N at t seconds after ignition.
func (m Motor) Thrust(t float64) float64 {
	c := m.Curve
	for i := 1; i < len(c); i++ {
		if t >= c[i-1][0] && t < c[i][0] {
			return c[i-1][1] + (c[i][1]-c[i-1][1])*(t-c[i-1][0])/(c[i][0]-c[i-1][0])
		}
	}
	return 0
}

func (m Motor) BurnTime() float64 { return m.Curve[len(m.Curve)-1][0] }

func (m Motor) Impulse() float64 {
	s := 0.
	for i := 1; i < len(m.Curve); i++ {
		s += (m.Curve[i][1] + m.Curve[i-1][1]) / 2 * (m.Curve[i][0] - m.Curve[i-1][0])
	}
	return s
}

// Offsets returns the position of n motors with a diameter in mm relative to the centre line, in m.
func Offsets(n int, diameter float64) [][2]float64 {
	space := (diameter + 3) / 1000 // between two axes
	switch n {
	case 2:
		return [][2]float64{{0, space / 2}, {0, -space / 2}}
	case 3:
		o := make([][2]float64, 3)
		for i := range o {
			a := float64(i) * 2 * math.Pi / 3
			o[i] = [2]float64{space / math.Sqrt(3) * math.Cos(a), space / math.Sqrt(3) * math.Sin(a)}
		}
		return o
	}
	return [][2]float64{{0, 0}}
}

// Load is a payload module as the balance needs it.
type Load struct {
	Name   Text
	Mass   float64 // g
	Height float64 // mm
}

// Config is what a team chooses for its rocket.
type Config struct {
	Motor  string  `json:"motor"`
	Count  int     `json:"count"`
	Fins   bool    `json:"fins"`
	Assist float64 `json:"assist"` // propeller thrust while climbing, multiple of the weight
}

type Part struct {
	Name   Text    `json:"name"`
	Mass   float64 `json:"mass"`   // g
	Height float64 `json:"height"` // mm above ground
	length float64 // m
	Place  string  `json:"place"` // which part of the 3D model it belongs to
}

// Issue is a finding of a check. Level: error, warning, info.
type Issue struct {
	Level string `json:"level"`
	Text  Text   `json:"text"`
	Area  string `json:"area"` // build, wire, flight
}

type Report struct {
	Parts       []Part  `json:"parts"`
	Mass        float64 `json:"mass"` // g
	PayloadMass float64 `json:"payloadMass"`
	PayloadUsed float64 `json:"payloadUsed"` // mm
	CG          float64 `json:"cg"`          // mm above ground
	Pitch       float64 `json:"pitch"`       // kg m², across
	Roll        float64 `json:"roll"`        // kg m², along
	ThrustRatio float64 `json:"thrustRatio"`
	TipAngle    float64 `json:"tipAngle"`
	Propellant  float64 `json:"propellant"` // g
	Apogee      float64 `json:"apogee"`     // m, rough
	TopSpeed    float64 `json:"topSpeed"`   // m/s, rough
	HoverPower  float64 `json:"hoverPower"` // W
	HoverTime   float64 `json:"hoverTime"`  // s, 80 % of the battery
	Issues      []Issue `json:"issues"`
	Motor       Motor   `json:"-"`
}

func HoverPower(massKg float64) float64 {
	a := PropCount * math.Pi * PropDiameter * PropDiameter / 4
	return math.Pow(massKg*G, 1.5) / math.Sqrt(2*Rho*a) / Efficiency
}

// Climb returns the factor on propeller thrust when climbing at v with throttle u.
func Climb(v, u float64) float64 { return math.Max(0, 1-v/(45*u+5)) }

// Throttle inverts the thrust curve 0.35u + 0.65u² for a share of full thrust.
func Throttle(share float64) float64 {
	share = math.Min(1, math.Max(0, share))
	return (-.35 + math.Sqrt(.35*.35+4*.65*share)) / 1.3
}

// Compute derives the report for a configuration. The motor is nil if the part is missing.
func Compute(c Config, motor *Motor, loads []Load) Report {
	r := Report{}
	m := Motor{Name: "?", Diameter: 18, Length: 70, Mass: 27, Propellant: 16, Curve: [][2]float64{{0, 0}, {.1, 10}, {2, 0}}}
	if motor != nil {
		m = *motor
	} else {
		r.add("error", "build", "Der Feststoffmotor dieses Projekts fehlt. Importiere ihn oder wähle einen anderen.", "The solid motor of this project is missing. Import it or choose another one.")
	}
	if c.Count < 1 || c.Count > 3 {
		c.Count = min(3, max(1, c.Count))
		r.add("error", "build", "Möglich sind 1 bis 3 Feststoffmotoren.", "Choose 1 to 3 solid motors.")
	}
	if c.Assist < .5 || c.Assist > 2 {
		c.Assist = math.Min(2, math.Max(.5, c.Assist))
		r.add("error", "build", "Der Propellerschub muss zwischen 0,5 und 2 liegen.", "Propeller thrust must be between 0.5 and 2.")
	}
	n := float64(c.Count)
	r.Parts = []Part{
		{Text{"Nose cone", "Spitze"}, 28, 835, .12, "body"}, {Text{"Body tube", "Rumpfrohr"}, 85, 420, .54, "body"},
		{Text{"Emergency parachute", "Notfallschirm"}, 50, 600, .13, "parachute"}, {Text{"GPS and radio", "GPS und Funk"}, 20, 640, .04, "electronics"},
		{Text{"Flight controller", "Flugregler"}, 7, 497, .01, "electronics"}, {Text{"Battery 4S 1500 mAh", "Akku 4S 1500 mAh"}, 174, 415, .076, "battery"},
		{Text{"Motor controller", "Motorregler"}, 20, 305, .01, "electronics"}, {Text{"Frame and heat shield", "Träger und Hitzeschott"}, 80, 260, .2, "body"},
		{Text{"4 motors with propellers", "4 Motoren mit Propellern"}, 150, 349, .02, "propellers"}, {Text{"Arm cross", "Auslegerkreuz"}, 60, 331, .01, "propellers"},
		{Text{"4 landing legs", "4 Landebeine"}, 130, 140, .24, "legs"}, {Text{"Range sensor", "Abstandssensor"}, 5, 100, 0, "electronics"},
		{Text{"Payload bay", "Nutzlastfach"}, 35, 735, .1, "bay"}, {Text{"Cables and connectors", "Kabel und Stecker"}, 45, 350, .3, "electronics"},
	}
	if c.Fins {
		r.Parts = append(r.Parts, Part{Text{"4 tail fins", "4 Heckflossen"}, 24, 185, .06, "fins"})
	}
	r.Parts = append(r.Parts, Part{Text{m.Name, m.Name}, m.Mass * n, 1000*NozzleHeight + m.Length/2, m.Length / 1000, "motor"})
	z := BayFloor
	for _, l := range loads {
		r.Parts = append(r.Parts, Part{l.Name, l.Mass, z + l.Height/2, l.Height / 1000, "module"})
		z += l.Height
		r.PayloadMass += l.Mass
	}
	r.PayloadUsed = z - BayFloor
	r.Propellant, r.Motor = m.Propellant*n, m
	for _, p := range r.Parts {
		r.Mass += p.Mass
		r.CG += p.Mass * p.Height
	}
	r.CG /= r.Mass
	for _, p := range r.Parts {
		d := (p.Height - r.CG) / 1000
		r.Pitch += p.Mass / 1000 * (d*d + p.length*p.length/12)
	}
	r.Pitch += .150*MotorRadius*MotorRadius/2 + .130*.15*.15/2 + .0002
	r.Roll = .150*MotorRadius*MotorRadius + .130*.15*.15 + .0003 + (r.Mass/1000-.4)*.03*.03
	if c.Fins {
		r.Roll += .024 * .06 * .06
	}
	kg := r.Mass / 1000
	r.ThrustRatio = PropCount * PropThrust / G / kg
	r.TipAngle = math.Atan(FootRadius*math.Sqrt2/2/(r.CG/1000)) * 180 / math.Pi
	r.HoverPower = HoverPower(kg)
	r.HoverTime = BatteryWh * .8 * 3600 / r.HoverPower
	r.Apogee, r.TopSpeed = climb(c, m, kg)
	r.check(c, m)
	if r.Issues == nil {
		r.Issues = []Issue{}
	}
	return r
}

func (r *Report) add(level, area, de, en string) {
	r.Issues = append(r.Issues, Issue{level, Text{EN: en, DE: de}, area})
}

func (r *Report) check(c Config, m Motor) {
	if o := Offsets(c.Count, m.Diameter)[0]; m.Length > MountLength || math.Hypot(o[0], o[1])*1000+m.Diameter/2 > MountRadius {
		r.add("error", "build", "Der Feststoffmotor passt so nicht in die Halterung (höchstens 80 mm lang, zusammen höchstens 64 mm breit).", "The solid motor does not fit the mount like this (up to 80 mm long, together up to 64 mm wide).")
	}
	if r.PayloadMass > BayMass {
		r.add("error", "build", "Die Nutzlast ist schwerer als 100 g.", "The payload is heavier than 100 g.")
	}
	if r.PayloadUsed > BayHeight {
		r.add("error", "build", "Die Module sind zusammen höher als das Nutzlastfach (85 mm).", "The modules are taller than the payload bay (85 mm).")
	}
	strong := c.Assist > 1.4 || c.Count > 1 || m.Impulse()/m.BurnTime() > 12
	if !c.Fins && strong {
		r.add("error", "build", "Mit so viel Schub braucht die Rakete Heckflossen, sonst kippt sie bei Wind um.", "With this much thrust the rocket needs tail fins, otherwise wind can tip it over.")
	} else if !c.Fins {
		r.add("warning", "build", "Ohne Heckflossen ist die Rakete bei starkem Wind weniger stabil.", "Without tail fins the rocket is less stable in strong wind.")
	}
	if r.ThrustRatio < 2 {
		r.add("error", "build", "Zu schwer: Der Propellerschub reicht nicht sicher zum Bremsen.", "Too heavy: propeller thrust is not enough to brake safely.")
	}
	if r.TopSpeed > 26 {
		r.add("error", "build", "Zu schnell: Über etwa 26 m/s verlieren die Propeller ihre Steuerwirkung. Weniger Motoren oder weniger Propellerschub wählen.", "Too fast: above about 26 m/s the propellers lose control. Choose fewer motors or less propeller thrust.")
	}
	if c.Count > 1 {
		r.add("warning", "build", "Zündet einer der Motoren nicht, schiebt der Rest schief. Prüfe auch diesen Fall in der Simulation.", "If one motor fails to ignite, the others push off-centre. Simulate this case too.")
	}
	if r.Propellant > 20 {
		r.add("info", "build", "Mehr als 20 g Treibstoff: Kläre vor dem Flug, welche Genehmigung ihr braucht.", "More than 20 g of propellant: check which permit you need before flying.")
	}
	if mean := m.Impulse() / m.BurnTime() * float64(c.Count); mean > r.Mass/1000*G {
		r.add("info", "build", "Der Feststoffmotor hebt die Rakete auch ohne Propeller an. Die Propeller müssen vor der Zündung sicher laufen.", "The solid motor lifts the rocket even without propellers. Make sure they run before ignition.")
	}
}

// climb integrates a vertical flight without wind until apogee.
func climb(c Config, m Motor, kg float64) (h, vmax float64) {
	area := math.Pi * .13 * .13 / 4
	const dt = .002
	v, t := 0., 0.
	burn := m.BurnTime()
	for t < 30 {
		assist := .3
		if t < burn {
			assist = c.Assist
			if t < .15 {
				assist = .8
			}
		}
		share := assist * kg / (PropCount * PropThrust / G)
		f := m.Thrust(t)*float64(c.Count) + assist*kg*G*Climb(math.Max(0, v), Throttle(share)) - .5*Rho*.9*area*v*math.Abs(v)
		v += (f/kg - G) * dt
		if h <= 0 && v < 0 {
			v = 0
		}
		h += v * dt
		t += dt
		vmax = math.Max(vmax, v)
		if t > burn && v <= 0 {
			break
		}
	}
	return h, vmax
}
