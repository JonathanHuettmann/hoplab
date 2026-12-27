// SPDX-License-Identifier: GPL-3.0-or-later

package rocket

import (
	"fmt"
	"math"
	"slices"
)

// The kilometre rocket: 98 mm wide, about 4 kg, one large ready-made motor. It climbs on fins with everything folded,
// lets a satellite out through a hatch in its side, falls lying across the air, stands up and lands on its propellers.
// All masses are estimates, nothing of it has been built. Only the bay with its hatch is designed, see web/src/make/hatch.ts. Heights in mm above ground, standing on its legs.
const (
	High = "high" // value of Config.Airframe

	HighDiameter    = 98.0
	HighTop         = 1900.0
	HighNose        = 1620.0 // where the nose cone starts
	HighBayFloor    = 1440.0
	HighBayHeight   = 160.0
	HighBayMass     = 450.0
	HighArms        = 1010.0 // where the arms are hinged
	HighArmRadius   = .22    // m, propeller axis to centre line
	HighHinge       = 330.0  // of the legs
	HighPack        = 675.0  // the battery stands right above the motor: the lower the mass, the better the rocket falls across the air
	HighMountLength = 510.0
	HighMountWidth  = 54.0
	HighRail        = 2.2  // m, guided length of the launch tower unless the project says otherwise: 4 m of truss, see docs/launch-tower.md
	Carriage        = .5   // kg, holds the rocket on the tower, moves with it and stays there
	HighFinArea     = .013 // m², two opposite fins
	HighOpenAt      = 14.0 // m/s, climb speed at which the satellite goes out, the arms open right after
	HighFlipAt      = 130. // m, height at which it stands up

	// Parts it starts with
	HighMotor   = "motor-cesaroni-j453"
	HighBattery = "battery-tattu-r-line-6-0-sq-6s-1480"
	HighDrive   = "drive-f60-pro-v-1950-5147"
	HighLegs    = "legs-folding"

	// Legs of the parts library belong to the 1 kg rocket. The same design, scaled
	highWider, highHeavier = 1.7, 2.0
)

// Balance is mass, centre of gravity and inertia at one moment.
type Balance struct {
	Mass, CG, Pitch, Roll float64 // kg, m above ground, kg m²
}

// HighReport is the part of the report that only exists for the kilometre rocket.
type HighReport struct {
	Fall      float64 `json:"fall"`      // m/s, falling across the air
	FallTime  float64 `json:"fallTime"`  // s from the top until it stands up
	RailSpeed float64 `json:"railSpeed"` // m/s when leaving the launch rail
	Margin    float64 `json:"margin"`    // body diameters the centre of pressure lies below the centre of gravity
	Satellite float64 `json:"satellite"` // g it lets out, 0 for none
	Folding   bool    `json:"folding"`   // legs
	Energy    float64 `json:"energy"`    // Wh the descent takes, estimate

	Start Balance `json:"-"` // lift-off
	Burnt Balance `json:"-"` // motor empty
	Empty Balance `json:"-"` // satellite gone
	Top   float64 `json:"-"` // m above ground, tip of the nose
	Extra float64 `json:"-"` // m², drag area of the camera hoods
	BayZ  float64 `json:"-"` // m above ground, middle of the satellite
}

func balance(parts []Part, legs Legs) (b Balance) {
	for _, p := range parts {
		b.Mass += p.Mass / 1000
		b.CG += p.Mass / 1000 * p.Height / 1000
	}
	b.CG /= b.Mass
	for _, p := range parts {
		d := p.Height/1000 - b.CG
		b.Pitch += p.Mass / 1000 * (d*d + p.length*p.length/12)
	}
	b.Roll = (b.Mass-.5)*.04*.04 + legs.Mass/1000*.1*.1 + .3*HighArmRadius*HighArmRadius
	return
}

// HighDrag returns the drag area along the axis in m²: body and fins, plus what sticks out.
func HighDrag(arms, legs float64) float64 { return .0072 + .012*arms + .009*legs }

// HighAcross returns area times drag coefficient per metre of length for air from the side.
const HighAcross = HighDiameter / 1000 * .92

// Air returns the density in kg/m³ at a height above the ground.
func Air(height float64) float64 { return Rho * math.Exp(-math.Max(0, height)/9300) }

func computeHigh(c Config, k Kit, loads []Load) Report {
	r := Report{Issues: []Issue{}}
	m, pack, drive, legs := k.orPlaceholder(&r)
	tested := false
	r.Drive, tested = drive.On(pack)
	r.Drive.Radius = HighArmRadius
	h := &HighReport{Folding: legs.Folds > 0}
	r.High, r.Motor, r.Cells, r.Propellant = h, m, pack.Cells, m.Propellant
	legs.Radius, legs.Mass = legs.Radius*highWider, legs.Mass*highHeavier
	legs.Stiffness, legs.Damping, legs.Clearance = legs.Stiffness*3, legs.Damping*3, 1000*NozzleHeight
	r.Legs = legs
	leg := Part{legs.Name, legs.Mass, HighHinge + 230, .46, "legs"}
	if !h.Folding {
		leg.Height, leg.length = 200, .35
	}
	r.Parts = []Part{
		{Text{"Nose cone", "Spitze"}, 130, HighNose + 110, .25, "body"}, {Text{"Body tube", "Rumpfrohr"}, 430, 900, 1.45, "body"},
		{Text{"Motor mount and frames", "Motorhalterung und Spanten"}, 210, 480, .6, "body"}, {Text{"Screws and glue", "Schrauben und Kleber"}, 60, 800, .9, "body"},
		{Text{"Emergency parachute", "Notfallschirm"}, 170, 1330, .16, "parachute"}, {Text{"Release servo and piston", "Auswurf mit Servo und Kolben"}, 40, 1230, .04, "parachute"},
		{Text{"GPS and radio", "GPS und Funk"}, 45, HighNose + 60, .04, "electronics"}, {Text{"Flight controller and backup altimeter", "Flugregler und Reserve-Höhenmesser"}, 45, 1130, .04, "electronics"},
		{Text{"Motor controller", "Motorregler"}, 25, 1090, .02, "electronics"}, {Text{"Cables and connectors", "Kabel und Stecker"}, 90, 950, .6, "electronics"},
		{pack.Name, pack.Mass, HighPack + pack.Height/2, pack.Height / 1000, "battery"},
		{Text{"4 x " + drive.Name.EN, "4 x " + drive.Name.DE}, drive.Mass * PropCount, HighArms + 100, .06, "propellers"}, {Text{"4 folding arms", "4 klappbare Ausleger"}, 190, HighArms + 40, .1, "propellers"},
		{Text{"Payload bay with side hatch", "Nutzlastfach mit Seitenklappe"}, 185, HighBayFloor + 75, .18, "bay"},
		{Text{"4 tail fins", "4 Heckflossen"}, 110, 245, .14, "fins"}, leg, {Text{"Range sensor", "Abstandssensor"}, 5, 170, 0, "electronics"},
	}
	top, extra := HighTop, 0.
	if c.Camera != "" {
		top, extra = HighTop+CameraRing, CameraDrag
	}
	h.Top, h.Extra = top/1000, extra
	r.addCameras(c, k.Camera, HighBayFloor+HighBayHeight+10, HighDiameter/2-2, highRingMass)
	z := HighBayFloor
	var out []Part             // everything but the satellite
	satellites, stays := 0, 0. // g on board until the landing
	// The satellite stands at the bottom, in front of the hatch, whatever the order in the project
	loads = append([]Load{}, loads...)
	slices.SortStableFunc(loads, func(a, b Load) int {
		switch {
		case a.Satellite == b.Satellite:
			return 0
		case a.Satellite:
			return -1
		}
		return 1
	})
	for _, l := range loads {
		p := Part{l.Name, l.Mass, z + l.Height/2, l.Height / 1000, "module"}
		r.Parts = append(r.Parts, p)
		if l.Satellite {
			satellites++
			h.Satellite, h.BayZ = l.Mass, p.Height/1000
		} else {
			out = append(out, p)
			stays += l.Mass
		}
		z += l.Height
		r.PayloadMass += l.Mass
	}
	r.PayloadUsed = z - HighBayFloor
	base := r.Parts[:len(r.Parts)-len(loads)]
	motor := Part{Text{m.Name, m.Name}, m.Mass, 1000*NozzleHeight + m.Length/2, m.Length / 1000, "motor"}
	r.Parts = append(r.Parts, motor)
	h.Start = balance(r.Parts, legs)
	burnt := append([]Part{}, r.Parts...)
	burnt[len(burnt)-1].Mass -= m.Propellant
	h.Burnt = balance(burnt, legs)
	motor.Mass -= m.Propellant
	h.Empty = balance(append(append(append([]Part{}, base...), out...), motor), legs)

	r.Mass, r.CG, r.Pitch, r.Roll = h.Start.Mass*1000, h.Start.CG*1000, h.Start.Pitch, h.Start.Roll
	kg := h.Burnt.Mass // the worst case for landing: the hatch jams
	r.ThrustRatio = PropCount * r.Drive.Thrust / G / kg
	r.TipAngle = math.Atan(legs.Radius*math.Sqrt2/2/(h.Empty.CG*1000)) * 180 / math.Pi
	r.HoverPower = PropCount * r.Drive.Power(kg*G/PropCount)
	r.HoverTime = pack.Wh() * .8 * 3600 / r.HoverPower
	r.FullCurrent = PropCount * r.Drive.Current(r.Drive.Thrust)
	r.SpeedLimit = 250 // m/s: above it the air is no longer calculated correctly
	open := 0.
	if !h.Folding {
		open = 1
	}
	rail, _ := c.Tower()
	r.Apogee, r.TopSpeed, h.RailSpeed = climbHigh(m, h.Start.Mass, open, extra, rail)
	area := HighAcross*(top-NozzleHeight*1000-120)/1000 + .03
	// The propellers carry a part of the weight: the simulated flights fall at two thirds of the speed without them
	h.Fall = .66 * math.Sqrt(2*h.Empty.Mass*G/(Rho*area))
	h.FallTime = math.Max(0, r.Apogee-HighFlipAt) / h.Fall
	h.Energy = r.HoverPower * (.25*h.FallTime + 35) / 3600
	nose, fins := 2*math.Pi/4*.098*.098, 3.5*HighFinArea
	pressure := (nose*(top/1000-.14) + fins*.245) / (nose + fins)
	h.Margin = (h.Start.CG - pressure) / (HighDiameter / 1000)
	r.Gain[0] = h.Empty.Pitch / standardPitch * (.108 * 1.1 * G) / (r.Drive.Radius * r.Drive.Thrust)
	r.Gain[1] = h.Empty.Roll / standardRoll * (.129 * 1.1 * G) / (r.Drive.Diameter * r.Drive.Thrust)
	if !tested {
		r.untested(pack)
	}
	r.checkPack(pack, 130, 88)
	if h.Energy > .8*pack.Wh() {
		r.add("error", "build", "Der Akku reicht nicht für Fall und Landung.", "The battery does not last for the fall and the landing.")
	}
	if m.Length > HighMountLength || m.Diameter > HighMountWidth {
		r.add("error", "build", "Der Feststoffmotor passt nicht in die Halterung (höchstens 510 mm lang und 54 mm breit).", "The solid motor does not fit the mount (up to 510 mm long and 54 mm wide).")
	}
	if h.RailSpeed < 15 {
		r.add("error", "build", fmt.Sprintf("Zu wenig Schub: Die Rakete verlässt die Startschiene mit %.0f m/s. Ab 15 m/s halten die Flossen sie gerade.", h.RailSpeed), fmt.Sprintf("Not enough thrust: the rocket leaves the launch rail at %.0f m/s. The fins keep it straight from 15 m/s.", h.RailSpeed))
	}
	if h.Margin < 1 {
		r.add("error", "build", "Der Schwerpunkt liegt zu tief, die Rakete fliegt nicht stabil. Leichterer Motor oder mehr Masse oben.", "The centre of gravity is too low for stable flight. Use a lighter motor or more mass at the top.")
	}
	// 8 flights each with 24 motors: up to .905 m 95 of 104 landed, above .912 m 39 of 64
	if r.Risky = h.Empty.CG > .912; r.Risky {
		r.add("warning", "build", "Leergebrannt ist dieser Motor zu leicht: Ohne Gewicht im Heck kippt die Rakete im Fallen oft nach vorn und endet am Fallschirm. Nimm einen mit schwererer Hülse.", "This motor is too light once it is empty: without weight in the tail the rocket often tips nose down in the fall and ends under the parachute. Take one with a heavier case.")
	}
	if r.TopSpeed > r.SpeedLimit {
		r.add("error", "build", "Zu schnell: Über 250 m/s rechnet HopLab nicht mehr richtig.", "Too fast: HopLab does not calculate correctly above 250 m/s.")
	}
	if r.Apogee < 300 {
		r.add("error", "build", "Unter 300 m bleibt zu wenig Zeit zum Ausklappen und Aufrichten. Stärkeren Motor wählen.", "Below 300 m there is not enough time to unfold and stand up. Choose a stronger motor.")
	}
	if r.ThrustRatio < 2 {
		r.add("error", "build", "Zu schwer: Der Propellerschub reicht nicht sicher zum Bremsen.", "Too heavy: propeller thrust is not enough to brake safely.")
	}
	if satellites > 1 {
		r.add("error", "build", "Die Klappe lässt nur einen Satelliten hinaus.", "The hatch lets out one satellite only.")
	}
	if stays > 50 {
		r.add("warning", "build", fmt.Sprintf("%.0f g Nutzlast bleiben bis zur Landung an Bord. Damit fällt die Rakete unruhiger, in Testflügen kam sie ab etwa 60 g oft am Fallschirm herunter.", stays), fmt.Sprintf("%.0f g of payload stay on board until the landing. The rocket falls less steadily with it: from about 60 g it often came down under the parachute in test flights.", stays))
	}
	if !c.Fins {
		r.add("error", "build", "Diese Rakete steigt ohne laufende Propeller und braucht Heckflossen.", "This rocket climbs without running propellers and needs tail fins.")
	}
	if !h.Folding {
		r.add("info", "build", "Feste Beine bremsen im Steigflug stark. Mit Klappbeinen kommt die Rakete höher.", "Fixed legs cause a lot of drag on the way up. With folding legs the rocket gets higher.")
	}
	if r.TipAngle < 20 {
		r.add("warning", "build", "Die Rakete steht wackelig. Breitere Beine helfen.", "The rocket stands on narrow legs and tips over easily. Wider legs help.")
	}
	r.checkPayload(c)
	r.add("info", "build", "Nur simuliert: Diese Rakete hat noch niemand gebaut. Motoren dieser Größe brauchen in vielen Ländern eine Erlaubnis, der Flug eine Genehmigung.", "Simulated only: nobody has built this rocket. In many countries motors of this size need a licence and the flight needs a permit.")
	return r
}

// climbHigh integrates a vertical flight on the solid motor alone.
func climbHigh(m Motor, kg, legs, extra, guided float64) (h, vmax, rail float64) {
	const dt = .002
	v, burnt, total := 0., 0., m.Impulse()
	for t := 0.; t < 60; t += dt {
		f := m.Thrust(t)
		burnt += f * dt
		mass := kg - m.Propellant/1000*math.Min(1, burnt/total)
		if h < guided {
			mass += Carriage
		}
		v += ((f-.5*Air(h)*(HighDrag(0, legs)+extra)*v*math.Abs(v))/mass - G) * dt
		if h <= 0 && v < 0 {
			v = 0
		}
		h += v * dt
		vmax = math.Max(vmax, v)
		if h < guided {
			rail = v
		}
		if t > m.BurnTime() && v <= 0 {
			break
		}
	}
	return
}
