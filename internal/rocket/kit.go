// SPDX-License-Identifier: GPL-3.0-or-later

package rocket

import "math"

// Parts a new project starts with. Projects from before these parts could be chosen name none and get them as well.
const (
	StandardBattery = "battery-4s-1500"
	StandardDrive   = "drive-2207-5in"
	StandardLegs    = "legs-damped"
)

// Kit holds the chosen parts. A missing part is nil.
type Kit struct {
	Motor   *Motor
	Battery *Battery
	Drive   *Drive
	Legs    *Legs
	Camera  *Camera // nil without cameras
}

// Battery is a lithium polymer pack.
type Battery struct {
	Name       Text    `json:"-"`
	Mass       float64 `json:"-"`          // g
	Height     float64 `json:"-"`          // mm, along the rocket
	Cells      int     `json:"cells"`      // in series
	Capacity   float64 `json:"capacity"`   // mAh
	MaxCurrent float64 `json:"maxCurrent"` // A, continuous
	Width      float64 `json:"width"`      // mm
	Depth      float64 `json:"depth"`      // mm
}

const CellVolts = 3.7

func (b Battery) Volts() float64 { return CellVolts * float64(b.Cells) }
func (b Battery) Wh() float64    { return b.Capacity / 1000 * b.Volts() }

// Drive is one motor with its propeller. The rocket has four.
type Drive struct {
	Name     Text    `json:"-"`
	Mass     float64 `json:"-"`        // g, one motor with cable, propeller and nut
	Diameter float64 `json:"diameter"` // mm
	Pitch    float64 `json:"pitch"`    // mm per turn
	KV       float64 `json:"kv"`       // turns per minute and volt
	Estimate bool    `json:"estimate"` // the tests are estimates, not measurements
	Tests    []Test  `json:"tests"`
}

// Test is a bench measurement at a battery voltage. Rows: throttle in %, thrust in g, voltage in V, current in A.
type Test struct {
	Cells int          `json:"cells"`
	Rows  [][4]float64 `json:"rows"`
}

// Propulsion is a drive on a certain battery.
type Propulsion struct {
	Thrust   float64 // N per propeller, static, full throttle
	Diameter float64 // m
	Radius   float64 // m, motor to centre line
	Zero     float64 // m/s, climb speed at which full throttle gives no thrust any more
	Volts    float64
	Eff      [][2]float64 // thrust in N, ideal power divided by electrical power
}

const (
	bodyRadius = .035
	propGap    = .0085 // m between propeller and body
	// Propellers still pull a little beyond their pitch speed. The motor reaches about 80 % of its free speed.
	overPitch = 1.13 * .8
)

func (p Propulsion) Area() float64 { return math.Pi * p.Diameter * p.Diameter / 4 }

func ideal(thrust, area float64) float64 { return math.Pow(thrust, 1.5) / math.Sqrt(2*Rho*area) }

// Power returns the electrical power in W of one drive for a static thrust in N.
func (p Propulsion) Power(thrust float64) float64 {
	e := p.Eff[0][1]
	for i := 1; i < len(p.Eff) && thrust > p.Eff[i-1][0]; i++ {
		a, b := p.Eff[i-1], p.Eff[i]
		e = a[1] + (b[1]-a[1])*math.Min(1, (thrust-a[0])/(b[0]-a[0]))
	}
	return ideal(math.Max(0, thrust), p.Area()) / e
}

func (p Propulsion) Current(thrust float64) float64 { return p.Power(thrust) / p.Volts }

// Climb returns the factor on thrust when climbing at v with throttle u.
func (p Propulsion) Climb(v, u float64) float64 {
	return math.Max(0, 1-v/(p.Zero*(.9*u+.1)))
}

// On returns the drive on a battery, and whether there is a test for its voltage. Without one it is a rough guess.
func (d Drive) On(b Battery) (Propulsion, bool) {
	p := Propulsion{Diameter: d.Diameter / 1000, Radius: bodyRadius + d.Diameter/2000 + propGap, Volts: b.Volts()}
	p.Zero = overPitch * d.KV * p.Volts * d.Pitch / 1000 / 60
	t, ok := d.Tests[0], false
	for _, x := range d.Tests {
		if x.Cells == b.Cells {
			t, ok = x, true
		}
	}
	scale := math.Pow(float64(b.Cells)/float64(t.Cells), 2)
	for _, r := range t.Rows {
		n := r[1] / 1000 * G * scale
		p.Eff = append(p.Eff, [2]float64{n, math.Min(.8, ideal(r[1]/1000*G, p.Area())/(r[2]*r[3]))})
		p.Thrust = n
	}
	return p, ok
}

// Legs is a set of four landing legs.
type Legs struct {
	Name      Text    `json:"-"`
	Mass      float64 `json:"-"`               // g, all four
	Radius    float64 `json:"radius"`          // mm, foot to centre line
	Clearance float64 `json:"clearance"`       // mm between nozzle and ground
	Stiffness float64 `json:"stiffness"`       // N/m, one leg
	Damping   float64 `json:"damping"`         // N s/m, one leg
	Folds     float64 `json:"folds,omitempty"` // s to open, 0: fixed legs. Folding legs lie along the body until the top of the flight
}

// Lift is how much higher the rocket stands than on the standard legs, in m.
func (l Legs) Lift() float64 { return l.Clearance/1000 - NozzleHeight }

// orPlaceholder replaces missing parts, so that the rest of the rocket can still be shown.
func (k Kit) orPlaceholder(r *Report) (Motor, Battery, Drive, Legs) {
	m := Motor{Name: "?", Diameter: 18, Length: 70, Mass: 27, Propellant: 16, Curve: [][2]float64{{0, 0}, {.1, 10}, {2, 0}}}
	unknown := Text{EN: "?", DE: "?"}
	b := Battery{Name: unknown, Mass: 174, Height: 76, Cells: 4, Capacity: 1500, MaxCurrent: 150, Width: 36, Depth: 33}
	d := Drive{Name: unknown, Mass: 37.5, Diameter: 129, Pitch: 91, KV: 2450, Tests: []Test{{4, [][4]float64{{100, 1100, 15, 30}}}}}
	l := Legs{Name: unknown, Mass: 130, Radius: 270, Clearance: 150, Stiffness: 900, Damping: 14}
	if k.Motor != nil {
		m = *k.Motor
	} else {
		r.add("error", "build", "Der Feststoffmotor dieses Projekts fehlt. Importiere ihn oder wähle einen anderen.", "The solid motor of this project is missing. Import it or choose another one.")
	}
	if k.Battery != nil {
		b = *k.Battery
	} else {
		r.add("error", "build", "Der Akku dieses Projekts fehlt. Importiere ihn oder wähle einen anderen.", "The battery of this project is missing. Import it or choose another one.")
	}
	if k.Drive != nil {
		d = *k.Drive
	} else {
		r.add("error", "build", "Der Propellerantrieb dieses Projekts fehlt. Importiere ihn oder wähle einen anderen.", "The propeller drive of this project is missing. Import it or choose another one.")
	}
	if k.Legs != nil {
		l = *k.Legs
	} else {
		r.add("error", "build", "Die Landebeine dieses Projekts fehlen. Importiere sie oder wähle andere.", "The landing legs of this project are missing. Import them or choose others.")
	}
	return m, b, d, l
}
