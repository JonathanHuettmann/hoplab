// SPDX-License-Identifier: GPL-3.0-or-later

package rocket

import (
	"fmt"
	"math"

	"github.com/JonathanHuettmann/hoplab/internal/hybrid"
)

// The experimental rocket: about 5 kg, no propellers, it climbs, steers and lands on a throttled, steerable engine.
// All masses are estimates, nothing of it has been built. Heights follow engines/hybrid-80n/drawings.
const (
	EngineNose  = 1250.0 // mm above ground where the nose starts without a payload bay
	EngineTop   = 1420.0 // mm above ground
	EngineHinge = 330.0  // mm above ground, where the legs are fixed

	// Legs of the parts library belong to the 1 kg rocket. The same design for the large one, scaled
	legWider, legHeavier = 430. / 270, 380. / 130

	StandardHop, StandardSpeed = 50., 8.
)

// Vehicle is the balance of the rocket with the throttled engine.
type Vehicle struct {
	Parts                 []Part
	Mass, CG, Pitch, Roll float64 // kg, m above ground, kg m²
	Legs                  Legs    // scaled
}

// EngineVehicle balances the rocket. Bay is the length of the payload bay in mm, 0 without one. Folded: legs along the body.
func EngineVehicle(spec hybrid.Spec, legs Legs, loads []Load, bay, ballast float64, folded bool) Vehicle {
	fuel := spec.Grain.Density * math.Pi / 4 * (spec.Grain.Outer*spec.Grain.Outer - spec.Grain.Port*spec.Grain.Port) * spec.Grain.Length * 1e-6
	leg := Part{legs.Name, legs.Mass * legHeavier, 190, .38, "legs"}
	legR := .24
	if folded {
		leg.Height, leg.length, legR = EngineHinge+250, .5, .07
	}
	v := Vehicle{Parts: []Part{
		{Text{"Nose cone and body tube", "Spitze und Rumpfrohr"}, 420, 800, 1.3, "body"}, {Text{"Frames and tank mounts", "Spanten und Tankhalter"}, 250, 700, .9, "body"}, {Text{"Screws and glue", "Schrauben und Kleber"}, 80, 700, .9, "body"},
		{Text{"Emergency parachute with release", "Notfallschirm mit Auswurf"}, 230, 1160, .16, "parachute"},
		{Text{"Flight controller, radio, power supply", "Flugregler, Funk, Stromversorgung"}, 120, 1000, .06, "electronics"}, {Text{"Cables", "Kabel"}, 110, 700, .8, "electronics"}, {Text{"GPS", "GPS"}, 25, 1330, .02, "electronics"},
		{Text{"Battery for valves and servos", "Akku für Ventile und Servos"}, 80, 950, .06, "battery"},
		{Text{"Nitrous oxide", "Lachgas"}, spec.Tank.Fill, 620, .22, "tank"}, {Text{"Tank", "Tank"}, 650, 640, .3, "tank"}, {Text{"Safety fittings", "Sicherheitsarmaturen"}, 180, 640, .3, "tank"},
		{Text{"Throttle valve with servo", "Regelventil mit Servo"}, 260, 430, .09, "tank"}, {Text{"Shut-off valve", "Absperrventil"}, 190, 450, .05, "tank"},
		{Text{"Solid fuel", "Fester Brennstoff"}, fuel, 250, spec.Grain.Length / 1000, "engine"}, {Text{"Combustion chamber", "Brennkammer"}, 520, 250, .2, "engine"}, {Text{"Injector", "Einspritzplatte"}, 90, 350, .02, "engine"},
		{Text{"Nozzle", "Düse"}, 130, 165, .03, "engine"}, {Text{"Igniter", "Zünder"}, 40, 330, .02, "engine"}, {Text{"Pressure and temperature sensors", "Druck- und Temperatursensoren"}, 40, 420, .06, "engine"},
		{Text{"Gimbal with two servos", "Schwenkrahmen mit zwei Servos"}, 170, 340, .06, "engine"}, {Text{"Roll jets", "Rolldüsen"}, 120, 900, .06, "engine"},
		leg,
	}}
	if ballast > 0 {
		v.Parts = append(v.Parts, Part{Text{"Additional mass", "Zusätzliche Masse"}, ballast, 1230, .06, "body"})
	}
	if bay > 0 {
		for i := range v.Parts {
			if v.Parts[i].Height > EngineNose {
				v.Parts[i].Height += bay
			}
		}
		v.Parts = append(v.Parts, Part{Text{"Payload bay", "Nutzlastfach"}, 60 * bay / 100, EngineNose + bay/2, bay / 1000, "bay"})
		z := EngineNose + 9
		for _, l := range loads {
			v.Parts = append(v.Parts, Part{l.Name, l.Mass, z + l.Height/2, l.Height / 1000, "module"})
			z += l.Height
		}
	}
	for _, p := range v.Parts {
		v.Mass += p.Mass / 1000
		v.CG += p.Mass / 1000 * p.Height / 1000
	}
	v.CG /= v.Mass
	for _, p := range v.Parts {
		d := p.Height/1000 - v.CG
		v.Pitch += p.Mass / 1000 * (d*d + p.length*p.length/12)
	}
	v.Roll = leg.Mass/1000*legR*legR + v.Mass*.05*.05/2
	k := v.Mass / 1.07
	v.Legs = legs
	v.Legs.Radius, v.Legs.Clearance, v.Legs.Mass = legs.Radius*legWider, 1000*NozzleHeight, leg.Mass
	v.Legs.Stiffness, v.Legs.Damping = legs.Stiffness*k, legs.Damping*k
	return v
}

// EngineReport is the part of the report that only exists with a throttled engine.
type EngineReport struct {
	Most    float64 `json:"most"`  // N, valve fully open, full tank
	Burn    float64 `json:"burn"`  // s the propellant can carry the rocket, estimate
	Need    float64 `json:"need"`  // s the hop takes, estimate
	Hop     float64 `json:"hop"`   // m
	Speed   float64 `json:"speed"` // m/s, up and down
	Folding bool    `json:"folding"`
	Bay     float64 `json:"bay"` // mm, length of the payload bay

	Spec   hybrid.Spec `json:"-"`
	Open   Vehicle     `json:"-"` // legs open
	Folded Vehicle     `json:"-"` // legs along the body
}

func computeEngine(c Config, k Kit, loads []Load) Report {
	r := Report{Issues: []Issue{}}
	spec := hybrid.Standard()
	if c.Engine != spec.ID {
		r.add("error", "build", "Dieses Triebwerk kennt HopLab nicht.", "HopLab does not know this engine.")
	}
	var missing Report
	kit := k
	kit.Motor, kit.Battery, kit.Drive = &Motor{}, &Battery{}, &Drive{}
	_, _, _, legs := kit.orPlaceholder(&missing)
	r.Issues = append(r.Issues, missing.Issues...)
	hop, speed := c.Hop, c.Speed
	if hop == 0 {
		hop = StandardHop
	}
	if speed == 0 {
		speed = StandardSpeed
	}
	if hop < 5 || hop > 100 || speed < 2 || speed > 15 {
		hop, speed = math.Max(5, math.Min(100, hop)), math.Max(2, math.Min(15, speed))
		r.add("error", "build", "Möglich sind 5 bis 100 m Höhe und 2 bis 15 m/s.", "Possible are 5 to 100 m of height and 2 to 15 m/s.")
	}
	space, _ := c.Bay()
	bay := space + 15
	e := &EngineReport{Spec: spec, Hop: hop, Speed: speed, Folding: legs.Folds > 0, Bay: bay}
	e.Open = EngineVehicle(spec, legs, loads, bay, 0, false)
	e.Folded = EngineVehicle(spec, legs, loads, bay, 0, true)
	v := e.Open
	r.Engine, r.Parts, r.Legs, r.Cells, r.Gain = e, v.Parts, v.Legs, 4, [2]float64{1, 1}
	r.Mass, r.CG, r.Pitch, r.Roll = v.Mass*1000, v.CG*1000, v.Pitch, v.Roll
	for _, l := range loads {
		r.PayloadMass += l.Mass
		r.PayloadUsed += l.Height
	}
	most, flow := spec.Steady(1)
	e.Most = most
	fuel := 0.
	for _, p := range v.Parts {
		if p.Place == "engine" && p.Name.EN == "Solid fuel" {
			fuel = p.Mass
		}
	}
	r.Propellant = spec.Tank.Fill + fuel
	r.ThrustRatio = most / (v.Mass * G)
	r.TipAngle = math.Atan(v.Legs.Radius*math.Sqrt2/2/r.CG) * 180 / math.Pi
	r.Apogee, r.TopSpeed = hop, speed
	// The last vapour does not carry the rocket any more, and throttled down the engine uses its propellant less well
	burnt := .8 * spec.Tank.Fill / 1000 * 1.17
	e.Burn = burnt * most / flow / (.93 * v.Mass * G)
	e.Need = 2*hop/speed + .67*speed + 3.4 // from simulated flights: accelerating and braking take longer when fast

	r.add("info", "build", "Experiment, nur simuliert: Dieses Triebwerk hat noch niemand gebaut. Für echte Flugregler gibt es kein Programm dafür.", "Experiment, simulated only: nobody has built this engine. There is no program for it on real flight controllers.")
	r.checkPayload(c)
	switch {
	case r.ThrustRatio < 1.3:
		r.add("error", "build", "Zu schwer: Das Triebwerk kann die Rakete nicht sicher bremsen.", "Too heavy: the engine cannot brake the rocket safely.")
	case r.ThrustRatio < 1.4:
		r.add("warning", "build", "Wenig Schubreserve zum Bremsen, vor allem mit kaltem Tank.", "Little thrust reserve for braking, above all with a cold tank.")
	}
	if e.Need > .92*e.Burn {
		r.add("error", "build", "Der Treibstoff reicht nicht für diesen Sprung. Niedriger oder schneller fliegen.", "Not enough propellant for this hop. Fly lower or faster.")
	} else if e.Need > .84*e.Burn {
		r.add("warning", "build", "Wenig Treibstoffreserve für die Landung.", "Little propellant left for the landing.")
	}
	if e.Folding {
		r.add("info", "build", "Mit Klappbeinen startet die Rakete von einem Gestell. Am Gipfel klappen die Beine aus. Bleibt eins zu, kommt sie am Fallschirm herunter.", "With folding legs the rocket starts from a stand. The legs open at the top. If one stays shut, it comes down under the parachute.")
		if hop < 20 {
			r.add("error", "build", "Mit Klappbeinen mindestens 20 m hoch fliegen, sonst öffnet der Fallschirm nicht mehr rechtzeitig.", "Fly at least 20 m high with folding legs, otherwise the parachute cannot open in time.")
		}
	}
	return r
}

func (r *Report) checkPayload(c Config) {
	height, mass := c.Bay()
	if r.PayloadMass > mass {
		r.add("error", "build", fmt.Sprintf("Die Nutzlast ist schwerer als %.0f g.", mass), fmt.Sprintf("The payload is heavier than %.0f g.", mass))
	}
	if r.PayloadUsed > height {
		r.add("error", "build", fmt.Sprintf("Die Module sind zusammen höher als das Nutzlastfach (%.0f mm).", height), fmt.Sprintf("The modules are taller than the payload bay (%.0f mm).", height))
	}
}
