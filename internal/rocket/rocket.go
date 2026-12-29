// SPDX-License-Identifier: GPL-3.0-or-later

// Package rocket describes the rocket and derives mass, balance and expected performance.
// Dimensions follow the concept drawing, draft D. Masses of printed parts come from their 3D models.
package rocket

import (
	"encoding/json"
	"fmt"
	"math"
)

const (
	G   = 9.81
	Rho = 1.225

	PropCount     = 4
	FinArea       = 0.006 // m², two opposite fins
	SmallFinSpeed = 36.0  // m/s, faster than this the standard fins do not hold the rocket, however fast its propellers are
	LargeFinSpeed = 46.5  // m/s, the same for large fins
	LargeFinArea  = 0.010 // the same for large fins: smaller ones do not hold a fast rocket, larger ones catch too much wind
	FlapSpeed     = 55.0  // m/s, the same for large fins with moving flaps
	FlapTurn      = 10.0  // degrees, a flap turns this far to each side. More steers better, but a stuck servo then tips the rocket over
	FlapEffect    = .55   // a flap of a third of the fin turns the air as much as 0.55 of the whole fin would
	FlapDrag      = .0014 // m², the four servos on the outside
	SensorHeight  = 0.268 // m, range sensor above the ground, in its housing on the tube
	NozzleHeight  = 0.150 // m above ground on the standard legs. All heights below refer to these legs
	BayFloor      = 699.0 // mm above ground
	BayHeight     = 85.0  // mm
	BayMass       = 100.0 // g
	ClearSaves    = 9.0   // g less with windows, from the printed volumes in web/src/make/cad.ts

	// The taller bay takes a can satellite: 66 mm wide, 115 mm high, up to 350 g
	TallBay       = 40.0  // mm more
	TallBayHeight = 118.0 // mm
	TallBayMass   = 350.0 // g
	MountLength   = 84.0  // mm, space for solid motors
	MountRadius   = 32.0  // mm
	PackLength    = 110.0 // mm, space for the battery
	PackWidth     = 64.0  // mm, diagonal
	ESCCurrent    = 55.0  // A per motor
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

// Firings is how often solid motors ignite, 1 or 2.
func (c Config) Firings() int { return max(1, c.Stages) }

// Layout returns the positions of all solid motors, those of the first firing first. Two pairs sit on a square, the
// partners opposite each other, so each pair pushes through the centre line.
func Layout(count, firings int, diameter float64) [][2]float64 {
	if firings < 2 {
		return Offsets(count, diameter)
	}
	d := (diameter + 3) / 2000
	return [][2]float64{{d, d}, {-d, -d}, {d, -d}, {-d, d}}
}

// Time from burnout of the first pair until the second fires, s. The least is what it takes to detect the burnout.
const minGap, maxGap = .3, 3.

// Load is a payload module as the balance needs it.
type Load struct {
	Name   Text
	Mass   float64 // g
	Height float64 // mm

	Satellite bool // let out at the top by the kilometre rocket
}

// Config is what a team chooses for its rocket.
type Config struct {
	Motor  string  `json:"motor"`
	Count  int     `json:"count"`            // solid motors that fire together
	Stages int     `json:"stages,omitempty"` // 2: a second group fires after the first has burnt out
	Fins   bool    `json:"fins"`
	Large  bool    `json:"largeFins,omitempty"` // larger fins that lead when the rocket is too fast for its propellers, standard rocket only
	Flaps  bool    `json:"finFlaps,omitempty"`  // four servos move a flap on each of the large fins
	Tall   bool    `json:"tallBay,omitempty"`   // payload bay for a can satellite
	Clear  bool    `json:"clearBay,omitempty"`  // payload bay with windows of clear film, standard rocket only
	Assist float64 `json:"assist"`              // propeller thrust while climbing, multiple of the weight

	// Airframe is empty for the standard rocket or High, see high.go
	Airframe string `json:"airframe,omitempty"`

	// Engine replaces solid motors and propellers with a throttled, steerable engine, see engine.go. Empty: the standard rocket
	Engine string  `json:"engine,omitempty"`
	Hop    float64 `json:"hop,omitempty"`   // m, engine only
	Speed  float64 `json:"speed,omitempty"` // m/s, engine only

	// ids of parts, empty for the standard part
	Battery string `json:"battery"`
	Drive   string `json:"drive"`
	Legs    string `json:"legs"`
	Camera  string `json:"camera,omitempty"` // for the camera ring, empty for none, see camera.go

	// Only for the kilometre rocket: how far the launch tower guides it, in m, 0 for the usual length. It cannot land where
	// the tower stands, so it lands LandAway m from it, Toward degrees from north. The others lift off from their own legs.
	Rail   float64 `json:"rail,omitempty"`
	Toward float64 `json:"toward,omitempty"`
}

// HasFlaps reports whether moving flaps steer the rocket. Only the large fins of the standard rocket can carry them.
func (c Config) HasFlaps() bool {
	return c.Flaps && c.Fins && c.Large && c.Engine == "" && c.Airframe == ""
}

// Outputs is how many switched outputs are left for the payload.
func (c Config) Outputs() int {
	switch {
	case c.HasFlaps() && c.Firings() > 1:
		return 0
	case c.HasFlaps():
		return 1
	case c.Airframe == High:
		return 3 // the hatch takes one
	}
	return 4
}

// LandAway is the distance between a launch tower and the landing point in m. Guy wires need some of it.
const LandAway = 10

// Tower returns the guided length in m, 0 without a tower, and the landing point north and east of the launch point.
func (c Config) Tower() (rail float64, land [2]float64) {
	if c.Airframe != High {
		return 0, land
	}
	if rail = HighRail; c.Rail > 0 {
		rail = math.Max(1, math.Min(8, c.Rail))
	}
	a := c.Toward * math.Pi / 180
	return rail, [2]float64{LandAway * math.Cos(a), LandAway * math.Sin(a)}
}

// Bay returns the usable height in mm and the largest payload in g.
func (c Config) Bay() (height, mass float64) {
	if c.Airframe == High {
		return HighBayHeight, HighBayMass
	}
	if c.Tall {
		return TallBayHeight, TallBayMass
	}
	return BayHeight, BayMass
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
	Area  string `json:"area"`           // build, wire, flight
	Node  string `json:"node,omitempty"` // step of the wiring it is about, or from>to for a route
	Fixes []Fix  `json:"fixes,omitempty"`
}

// Fix is a change of the rocket that solves a problem.
type Fix struct {
	Text   Text   `json:"text"`
	Rocket Config `json:"rocket"`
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
	FullCurrent float64 `json:"fullCurrent"` // A, all propellers at full throttle
	SpeedLimit  float64 `json:"speedLimit"`  // m/s, above it the rocket is likely to tip over
	PropSpeed   float64 `json:"-"`           // m/s, up to here the propellers steer

	Engine *EngineReport `json:"engine,omitempty"`
	High   *HighReport   `json:"high,omitempty"`

	Motor  Motor      `json:"-"`
	Drive  Propulsion `json:"-"`
	Legs   Legs       `json:"-"`
	Cells  int        `json:"-"`
	Gap    float64    `json:"gap,omitempty"` // s between two pairs, long enough to stay below the speed limit
	Risky  bool       `json:"-"`             // allowed, but the motor suits the rocket badly, so nothing suggests it
	Sensor float64    `json:"sensor"`        // m, range sensor above the ground while the rocket stands
	Gain   [2]float64 `json:"-"`             // on the control settings for tilting and turning, 1 for the standard rocket
}

// Throttle inverts the thrust curve 0.35u + 0.65u² for a share of full thrust.
func Throttle(share float64) float64 {
	share = math.Min(1, math.Max(0, share))
	return (-.35 + math.Sqrt(.35*.35+4*.65*share)) / 1.3
}

// Inertia of the rocket the control settings were tuned with (1040 g), kg m²
const standardPitch, standardRoll = .044452, .005642

// Compute derives the report for a configuration. The motor is nil if the part is missing.
func Compute(c Config, k Kit, loads []Load) Report {
	if c.Engine != "" {
		return computeEngine(c, k, loads)
	}
	if c.Airframe != "" {
		r := computeHigh(c, k, loads)
		if c.Airframe != High {
			r.add("error", "build", "Diese Rakete kennt HopLab nicht.", "HopLab does not know this rocket.")
		}
		return r
	}
	r := Report{}
	m, pack, drive, legs := k.orPlaceholder(&r)
	if c.Count < 1 || c.Count > 3 {
		c.Count = min(3, max(1, c.Count))
		r.add("error", "build", "Möglich sind 1 bis 3 Feststoffmotoren.", "Choose 1 to 3 solid motors.")
	}
	if c.Assist < .5 || c.Assist > 2 {
		c.Assist = math.Min(2, math.Max(.5, c.Assist))
		r.add("error", "build", "Der Propellerschub muss zwischen 0,5 und 2 liegen.", "Propeller thrust must be between 0.5 and 2.")
	}
	if c.Firings() > 1 && (c.Stages != 2 || c.Count != 2) {
		c.Stages, c.Count = 2, 2
		r.add("error", "build", "Nacheinander zünden geht nur mit zwei Paaren.", "Firing one after the other works with two pairs only.")
	}
	n := float64(c.Count * c.Firings())
	tested := false
	r.Drive, tested = drive.On(pack)
	r.Legs, r.Cells = legs, pack.Cells
	r.Parts = []Part{
		// Printed parts weigh what web/src/make/cad.ts computes for solid PETG
		{Text{"Nose cone", "Spitze"}, 32, 830, .12, "body"}, {Text{"Body tube", "Rumpfrohr"}, 85, 420, .54, "body"},
		{Text{"Emergency parachute", "Notfallschirm"}, 53, 610, .13, "parachute"}, {Text{"Release servo and piston", "Auswurf mit Servo und Kolben"}, 27, 535, .04, "parachute"},
		{Text{"GPS and radio", "GPS und Funk"}, 20, 783, .02, "electronics"},
		{Text{"Flight controller", "Flugregler"}, 7, 497, .01, "electronics"}, {pack.Name, pack.Mass, 415, pack.Height / 1000, "battery"},
		{Text{"Motor controller", "Motorregler"}, 20, 305, .01, "electronics"}, {Text{"Mounts and heat shield", "Halterungen und Hitzeschott"}, 80 + 14*(n-1)*m.Diameter/18, 270, .25, "body"},
		{Text{"4 x " + drive.Name.EN, "4 x " + drive.Name.DE}, drive.Mass * PropCount, 349, .02, "propellers"}, {Text{"Arm cross", "Auslegerkreuz"}, 60 + 23*r.Drive.Radius/.108, 331, .02, "propellers"},
		{Text{"Payload bay", "Nutzlastfach"}, 40, 730, .1, "bay"}, {Text{"Cables and connectors", "Kabel und Stecker"}, 45, 350, .3, "electronics"}, {Text{"Screws and glue", "Schrauben und Kleber"}, 25, 330, .3, "body"},
	}
	if c.Tall {
		for i := range r.Parts {
			switch p := &r.Parts[i]; {
			case p.Place == "bay":
				p.Mass, p.Height, p.length = p.Mass+11, p.Height+TallBay/2, p.length+TallBay/1000
			case p.Height > BayFloor: // nose and GPS
				p.Height += TallBay
			}
		}
	}
	if c.Clear { // the frame and its film weigh less than the closed tube
		for i := range r.Parts {
			if r.Parts[i].Place == "bay" {
				r.Parts[i].Mass -= ClearSaves
			}
		}
	}
	bayTop := BayFloor + 91
	if c.Tall {
		bayTop += TallBay
	}
	r.addCameras(c, k.Camera, bayTop-8, bodyRadius*1000-2, CameraRingMass) // the GPS plate sits inside the top of the bay
	if c.HasFlaps() {
		r.Parts = append(r.Parts, Part{Text{"4 large tail fins with flaps", "4 große Heckflossen mit Klappen"}, 48, 187, .07, "fins"}, Part{Text{"4 flap servos with holders and power supply", "4 Klappenservos mit Haltern und Stromversorgung"}, 102, 275, .04, "fins"})
	} else if c.Fins && c.Large {
		r.Parts = append(r.Parts, Part{Text{"4 large tail fins", "4 große Heckflossen"}, 30, 190, .07, "fins"})
	} else if c.Fins {
		r.Parts = append(r.Parts, Part{Text{"4 tail fins", "4 Heckflossen"}, 17, 185, .06, "fins"})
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
	lift := legs.Lift() * 1000
	for i := range r.Parts {
		r.Parts[i].Height += lift
	}
	r.Sensor = SensorHeight + legs.Lift()
	if c.HasFlaps() { // their servos sit where the sensor would, so it hangs on a leg
		r.Sensor = .1
	}
	r.Parts = append(r.Parts, Part{legs.Name, legs.Mass, .43 * (325 + lift), .24, "legs"}, Part{Text{"Range sensor", "Abstandssensor"}, 5, r.Sensor * 1000, 0, "electronics"})
	for _, p := range r.Parts {
		r.Mass += p.Mass
		r.CG += p.Mass * p.Height
	}
	r.CG /= r.Mass
	for _, p := range r.Parts {
		d := (p.Height - r.CG) / 1000
		r.Pitch += p.Mass / 1000 * (d*d + p.length*p.length/12)
	}
	props, feet := drive.Mass*PropCount/1000*r.Drive.Radius*r.Drive.Radius, legs.Mass/1000*math.Pow(legs.Radius/1000*.556, 2)
	r.Pitch += props/2 + feet/2 + .0002
	r.Roll = props + feet + .0003 + (r.Mass/1000-.4)*.03*.03
	if c.Fins {
		r.Roll += .024 * .06 * .06
	}
	kg := r.Mass / 1000
	r.ThrustRatio = PropCount * r.Drive.Thrust / G / kg
	r.TipAngle = math.Atan(legs.Radius*math.Sqrt2/2/r.CG) * 180 / math.Pi
	r.HoverPower = PropCount * r.Drive.Power(kg*G/PropCount)
	r.HoverTime = pack.Wh() * .8 * 3600 / r.HoverPower
	r.FullCurrent = PropCount * r.Drive.Current(r.Drive.Thrust)
	r.PropSpeed = .52 * r.Drive.Zero
	r.SpeedLimit = math.Min(r.PropSpeed, SmallFinSpeed)
	if c.Fins && c.Large {
		r.SpeedLimit = math.Max(r.SpeedLimit, LargeFinSpeed)
	}
	if c.HasFlaps() {
		r.SpeedLimit = math.Max(r.SpeedLimit, FlapSpeed)
	}
	if c.Firings() > 1 {
		r.Gap = minGap
	}
	var second, unused float64 // speed at the second ignition, part of the impulse that comes too late
	r.Apogee, r.TopSpeed, second, unused = climb(c, m, legs, kg, r.Drive, r.Gap)
	for r.Gap > 0 && r.Gap < maxGap && r.TopSpeed > .8*r.SpeedLimit && second > 9 {
		r.Gap = math.Round(r.Gap*10+1) / 10
		r.Apogee, r.TopSpeed, second, unused = climb(c, m, legs, kg, r.Drive, r.Gap)
	}
	if r.Gap > 0 && second == 0 {
		r.add("error", "build", "Das zweite Paar zündet nicht: Dafür ist die Rakete nach dem ersten zu tief oder zu langsam. Nimm stärkere Motoren oder nur ein Paar.", "The second pair does not ignite: after the first one the rocket is too low or too slow for it. Use stronger motors or one pair only.")
	} else if r.Risky = unused > .3; r.Risky {
		r.add("warning", "build", "Der Feststoffmotor ist schwach für diese Rakete: Er brennt noch, wenn das Flugprogramm schon auf die Landung umschaltet. Nimm einen stärkeren oder mehrere.", "The solid motor is weak for this rocket: it still burns when the flight program already prepares the landing. Use a stronger one or several.")
	}
	// The control settings were tuned with the standard rocket. Same reaction for others: more inertia needs more, stronger
	// propellers on longer arms need less.
	r.Gain[0] = r.Pitch / standardPitch * (.108 * 1.1 * G) / (r.Drive.Radius * r.Drive.Thrust)
	r.Gain[1] = r.Roll / standardRoll * (.129 * 1.1 * G) / (r.Drive.Diameter * r.Drive.Thrust)
	if !tested {
		r.untested(pack)
	}
	r.check(c, m, pack)
	if r.Issues == nil {
		r.Issues = []Issue{}
	}
	return r
}

func (r *Report) add(level, area, de, en string) {
	r.Issues = append(r.Issues, Issue{Level: level, Text: Text{EN: en, DE: de}, Area: area})
}

func (r *Report) untested(pack Battery) {
	r.add("error", "build", fmt.Sprintf("Für diesen Propellerantrieb gibt es keine Schubmessung mit %d Zellen. Wähle einen anderen Akku oder Antrieb.", pack.Cells), fmt.Sprintf("There is no thrust test of this propeller drive with %d cells. Choose another battery or drive.", pack.Cells))
}

func (r *Report) checkPack(pack Battery, length, width float64) {
	if pack.Height > length || math.Hypot(pack.Width, pack.Depth) > width {
		r.add("error", "build", fmt.Sprintf("Der Akku passt nicht ins Akkufach (höchstens %.0f mm lang, Diagonale höchstens %.0f mm).", length, width), fmt.Sprintf("The battery does not fit its compartment (up to %.0f mm long, %.0f mm across the diagonal).", length, width))
	}
	if pack.Cells < 3 || pack.Cells > 6 {
		r.add("error", "build", "Der Motorregler verträgt nur Akkus mit 3 bis 6 Zellen.", "The motor controller takes batteries with 3 to 6 cells only.")
	}
	if need := PropCount * r.Drive.Current(math.Min(r.Drive.Thrust, 2*r.Mass/1000*G/PropCount)); pack.MaxCurrent < need {
		r.add("error", "build", "Der Akku liefert nicht genug Strom zum Bremsen.", "The battery cannot deliver enough current to brake.")
	} else if pack.MaxCurrent < r.FullCurrent {
		r.add("warning", "build", "Bei Vollgas wird der Akku überlastet.", "Full throttle overloads the battery.")
	}
	if r.FullCurrent > ESCCurrent*PropCount {
		r.add("error", "build", "Der Antrieb zieht mehr Strom, als der Motorregler verträgt (55 A je Motor).", "The drive draws more current than the motor controller can take (55 A per motor).")
	}
	if r.HoverTime < 60 {
		r.add("error", "build", "Der Akku ist zu klein: weniger als eine Minute Schwebezeit.", "The battery is too small: less than a minute of hovering.")
	} else if r.HoverTime < 120 && r.High == nil { // the kilometre rocket hovers for seconds only and has its own energy check
		r.add("warning", "build", "Wenig Reserve im Akku: keine zwei Minuten Schwebezeit.", "Little reserve in the battery: less than two minutes of hovering.")
	}
}

func (r *Report) check(c Config, m Motor, pack Battery) {
	r.checkPack(pack, PackLength, PackWidth)
	if r.Legs.Folds > 0 {
		r.add("error", "build", "Klappbeine gehen bisher nur mit dem regelbaren Triebwerk, hier wären ihnen die Propeller im Weg.", "Folding legs only work with the throttled engine so far, here the propellers are in their way.")
	}
	if r.TipAngle < 20 {
		r.add("warning", "build", "Die Rakete steht wackelig. Breitere Beine helfen.", "The rocket stands on narrow legs and tips over easily. Wider legs help.")
	}
	if o := Layout(c.Count, c.Firings(), m.Diameter)[0]; m.Length > MountLength || math.Hypot(o[0], o[1])*1000+m.Diameter/2 > MountRadius || c.Count > 1 && m.Diameter > 25 { // the screws need room beside several motors
		r.add("error", "build", "Der Feststoffmotor passt so nicht in die Halterung (höchstens 84 mm lang, zusammen höchstens 64 mm breit).", "The solid motor does not fit the mount like this (up to 84 mm long, together up to 64 mm wide).")
	}
	if c.Firings() > 1 && r.PayloadMass > 200 {
		r.add("warning", "build", "Zwei Paare nacheinander sind mit so schwerer Nutzlast heikel: In der Simulation endete jeder fünfte Flug am Fallschirm. Nimm lieber ein Paar.", "Two pairs in a row are risky with such a heavy payload: in simulation one flight in five ended under the parachute. Better use one pair.")
	}
	if c.Firings() > 1 && c.HasFlaps() {
		r.add("warning", "build", "Bei zwei Paaren nacheinander helfen Klappen nicht: In der Simulation landeten 26 von 30 Flügen, mit großen festen Flossen 29.", "Flaps do not help two pairs in a row: in simulation 26 of 30 flights landed, with large fixed fins 29.")
	}
	r.checkPayload(c)
	strong := c.Assist > 1.4 || c.Count > 1 || m.Impulse()/m.BurnTime() > 12
	if !c.Fins && strong {
		r.add("error", "build", "Mit so viel Schub braucht die Rakete Heckflossen, sonst kippt sie bei Wind um.", "With this much thrust the rocket needs tail fins, otherwise wind can tip it over.")
	} else if !c.Fins {
		r.add("warning", "build", "Ohne Heckflossen ist die Rakete bei starkem Wind weniger stabil.", "Without tail fins the rocket is less stable in strong wind.")
	}
	if r.ThrustRatio < 2 {
		r.add("error", "build", "Zu schwer: Der Propellerschub reicht nicht sicher zum Bremsen.", "Too heavy: propeller thrust is not enough to brake safely.")
	}
	if r.TopSpeed > r.SpeedLimit {
		r.add("error", "build", fmt.Sprintf("Zu schnell: Die Rakete würde %.0f m/s erreichen. Über etwa %.0f m/s kippt sie in der Simulation oft um.", r.TopSpeed, r.SpeedLimit), fmt.Sprintf("Too fast: the rocket would reach %.0f m/s. Above about %.0f m/s it often tips over in simulation.", r.TopSpeed, r.SpeedLimit))
	}
	if r.Apogee > 110 {
		r.add("warning", "build", "Die Rakete steigt über 100 m. Kläre die erlaubte Flughöhe, und rechne damit, dass das WLAN dort oben abreißt.", "The rocket climbs above 100 m. Check the permitted height, and expect Wi-Fi to drop out up there.")
	}
	if c.Count > 1 {
		r.add("warning", "build", "Zündet einer der Motoren nicht, schiebt der Rest schief. Prüfe auch diesen Fall in der Simulation.", "If one motor fails to ignite, the others push off-centre. Simulate this case too.")
	}
	if c.Firings() > 1 {
		r.add("warning", "build", "Das Abgas des ersten Paars kann das zweite zu früh zünden. Düsen abdecken und auch diesen Fall in der Simulation prüfen.", "The exhaust of the first pair can ignite the second too early. Cover its nozzles and simulate this case too.")
	}
	if r.Propellant > 20 {
		r.add("info", "build", "Mehr als 20 g Treibstoff: Kläre vor dem Flug, welche Genehmigung ihr braucht.", "More than 20 g of propellant: check which permit you need before flying.")
	}
	if mean := m.Impulse() / m.BurnTime() * float64(c.Count); mean > r.Mass/1000*G {
		r.add("info", "build", "Der Feststoffmotor hebt die Rakete auch ohne Propeller an. Die Propeller müssen vor der Zündung sicher laufen.", "The solid motor lifts the rocket even without propellers. Make sure they run before ignition.")
	}
}

// climb integrates a vertical flight without wind until apogee. It follows the rules of the flight program, see flight.lua:
// little more push than from the propellers alone counts as burnout, even if the motor goes on. A gap above 0 fires a second
// pair that long after the first, but only if the rocket is high and fast enough by then. If not, vsecond is 0.
// unused is the part of the impulse that burns after the flight program has given up on the motor.
func climb(c Config, m Motor, legs Legs, kg float64, d Propulsion, gap float64) (h, vmax, vsecond, unused float64) {
	area := TubeDrag + OutsideDrag(legs, d.Radius)
	if c.Camera != "" {
		area += CameraDrag
	}
	if c.HasFlaps() {
		area += FlapDrag
	}
	const (
		dt    = .005
		boost = iota
		waiting
		boost2
		coast
	)
	phase, began, weak, second := boost, 0., 0., math.Inf(1)
	full := PropCount * d.Thrust / G / kg // of all propellers, multiple of the weight
	v, burn := 0., m.BurnTime()
	for t := 0.; t < 40; t += dt {
		in := t - began
		assist := c.Assist
		if phase == boost && t < .15 {
			assist = .8
		} else if phase == coast {
			assist = .6 + (c.Assist-.6)*math.Max(0, math.Min(1, (v-10)/5))
		}
		if c.Fins && c.Large || c.HasFlaps() { // too fast for the propellers: they turn faster to keep a grip
			assist = math.Max(assist, .6*full*math.Max(0, math.Min(1, (v/(.52*d.Zero)-.7)/.3)))
		}
		push := 0.
		if t < burn {
			push = m.Thrust(t)
		}
		if t > second {
			push += m.Thrust(t - second)
		}
		f := push*float64(c.Count) + assist*kg*G*d.Climb(math.Max(0, v), Throttle(assist/full)) - .5*Rho*area*v*math.Abs(v)
		if weak += dt; f/(kg*G) > c.Assist*1.1 || phase == boost && in < 1.2 || phase == boost2 && in < .6 {
			weak = 0
		}
		over := weak > .1 || in > 4
		switch {
		case phase == boost && over && gap > 0:
			phase, began = waiting, t
		case (phase == boost || phase == boost2) && over:
			phase, began = coast, t
			for x := t; x < burn; x += dt {
				unused += m.Thrust(x) * dt / m.Impulse()
			}
		case phase == waiting && (in+.1 >= gap || v < 8):
			if phase, began = coast, t; h > 8 && v > 5 {
				phase, second, vsecond, weak = boost2, t, v, 0
			}
		}
		v += (f/kg - G) * dt
		if h <= 0 && v < 0 {
			v = 0
		}
		h += v * dt
		vmax = math.Max(vmax, v)
		if v <= 0 && phase == coast {
			break
		}
	}
	return h, vmax, vsecond, unused
}
