// SPDX-License-Identifier: GPL-3.0-or-later

package rocket_test

import (
	"math"
	"slices"
	"testing"

	. "github.com/JonathanHuettmann/hoplab/internal/rocket"
	"github.com/JonathanHuettmann/hoplab/parts"
)

func kit(c Config) Kit {
	list, _ := parts.Load("")
	return parts.Kit(list, c)
}

func compute(c Config, l []Load) Report { return Compute(c, kit(c), l) }

func faults(r Report) (list []string) {
	for _, i := range r.Issues {
		if i.Level == "error" {
			list = append(list, i.Text.EN)
		}
	}
	return
}

func TestStandard(t *testing.T) {
	r := compute(Config{Motor: "d9", Count: 1, Fins: true, Assist: 1.3}, []Load{{Mass: 100, Height: 85}})
	if math.Abs(r.Mass-1120) > .5 || math.Abs(r.CG-413) > 1.5 {
		t.Fatalf("mass %.1f g, CG %.1f mm: the standard rocket has 1120 g and 413 mm", r.Mass, r.CG)
	}
	if r.Apogee < 25 || r.Apogee > 45 {
		t.Errorf("apogee %.1f m", r.Apogee)
	}
	for _, i := range r.Issues {
		if i.Level == "error" {
			t.Errorf("unexpected: %s", i.Text.EN)
		}
	}
	t.Logf("%.1f m, %.1f m/s, pitch %.6f, roll %.6f, hover %.0f W", r.Apogee, r.TopSpeed, r.Pitch, r.Roll, r.HoverPower)
}

func TestLimits(t *testing.T) {
	for name, tc := range map[string]struct {
		c Config
		l []Load
	}{
		"heavy": {Config{Motor: "d9", Count: 1, Fins: true, Assist: 1}, []Load{{Mass: 101, Height: 10}}}, "tall": {Config{Motor: "d9", Count: 1, Fins: true, Assist: 1}, []Load{{Mass: 10, Height: 86}}},
		"no fins": {Config{Motor: "d9", Count: 1, Fins: false, Assist: 1.5}, nil}, "count": {Config{Motor: "d9", Count: 9, Fins: true, Assist: 1}, nil}, "motor": {Config{Motor: "x", Count: 1, Fins: true, Assist: 1}, nil}, "assist": {Config{Motor: "d9", Count: 1, Fins: true, Assist: 9}, nil},
	} {
		found := false
		for _, i := range compute(tc.c, tc.l).Issues {
			found = found || i.Level == "error"
		}
		if !found {
			t.Errorf("%s: no error reported", name)
		}
	}
}

func TestImpulse(t *testing.T) {
	for id, want := range map[string]float64{"d9": 20, "e20": 35} {
		m := kit(Config{Motor: id}).Motor
		if math.Abs(m.Impulse()-want) > 1.5 {
			t.Errorf("%s: %.1f Ns, want about %.0f", id, m.Impulse(), want)
		}
	}
}

// Every built-in part has to work on the standard rocket.
func TestParts(t *testing.T) {
	list, _ := parts.Load("")
	standard := Config{Motor: "d9", Count: 1, Fins: true, Assist: 1.3}
	base := compute(standard, []Load{{Mass: 100, Height: 85}})
	if math.Abs(base.Gain[0]-1) > .1 || math.Abs(base.Gain[1]-1) > .1 { // the settings were tuned at 1040 g
		t.Errorf("standard rocket: gain %.3f", base.Gain)
	}
	for _, p := range list {
		if p.Library {
			continue // see TestLibrary
		}
		c := standard
		switch p.Kind {
		case parts.Battery:
			c.Battery = p.ID
		case parts.Drive:
			c.Drive = p.ID
		case parts.Legs:
			if p.Legs.Folds > 0 {
				continue // only for the throttled engine
			}
			c.Legs = p.ID
		default:
			continue
		}
		r := compute(c, []Load{{Mass: 100, Height: 85}})
		if f := faults(r); f != nil {
			t.Errorf("%s: %v", p.ID, f)
		}
		t.Logf("%-16s %4.0f g, CG %.0f, ratio %.2f, tip %.0f, hover %.0f W %.0f s, full %.0f A, apogee %.1f m, %.1f of %.1f m/s, gain %.2f", p.ID, r.Mass, r.CG, r.ThrustRatio, r.TipAngle, r.HoverPower, r.HoverTime, r.FullCurrent, r.Apogee, r.TopSpeed, r.SpeedLimit, r.Gain)
	}
}

// Every bought part from the library has to work in at least one rocket.
func TestLibrary(t *testing.T) {
	list, _ := parts.Load("")
	works := map[string]int{}
	for _, b := range list {
		for _, d := range list {
			if b.Kind != parts.Battery || d.Kind != parts.Drive {
				continue
			}
			c := Config{Motor: "d9", Count: 1, Fins: true, Assist: 1.3, Battery: b.ID, Drive: d.ID}
			if faults(compute(c, nil)) == nil {
				works[b.ID]++
				works[d.ID]++
			}
		}
	}
	for _, p := range list {
		if p.Kind == parts.SolidMotor {
			// Strong motors need fast propellers or large fins
			high := Config{Airframe: "high", Motor: p.ID, Count: 1, Fins: true, Battery: HighBattery, Drive: HighDrive, Legs: HighLegs}
			if faults(compute(high, []Load{{Mass: 330, Height: 115, Satellite: true}})) == nil {
				works[p.ID]++
				continue
			}
			for _, d := range [][2]string{{"", ""}, {"drive-velox-v2306-5-v2-2550-5146", ""}, {"drive-f60-pro-v-1950-5147", "battery-tattu-r-line-6-0-6s-1300"}} {
				c := Config{Motor: p.ID, Count: 1, Fins: true, Large: d[0] != "", Assist: 1, Drive: d[0], Battery: d[1]}
				if f := faults(compute(c, nil)); f == nil {
					works[p.ID]++
					break
				} else {
					t.Log(p.ID, d, f)
				}
			}
		}
		if p.Kind != parts.Payload && p.Kind != parts.Legs && works[p.ID] == 0 {
			t.Errorf("%s works with nothing", p.ID)
		}
	}
}

func TestPartLimits(t *testing.T) {
	c := Config{Motor: "d9", Count: 1, Fins: true, Assist: 1.3}
	for name, change := range map[string]func(*Kit){
		"no battery": func(k *Kit) { k.Battery = nil }, "no drive": func(k *Kit) { k.Drive = nil }, "no legs": func(k *Kit) { k.Legs = nil },
		"long battery": func(k *Kit) { k.Battery.Height = 120 }, "thick battery": func(k *Kit) { k.Battery.Width = 60 }, "weak battery": func(k *Kit) { k.Battery.MaxCurrent = 20 },
		"small battery": func(k *Kit) { k.Battery.Capacity = 200 }, "not tested with 6 cells": func(k *Kit) { k.Battery.Cells = 6 }, "weak drive": func(k *Kit) { k.Drive.Tests[0].Rows[5][1] = 450 },
		"hungry drive": func(k *Kit) { k.Drive.Tests[0].Rows[5][3] = 60; k.Battery.MaxCurrent = 500 },
	} {
		// Parts are shared by the whole program, so change copies
		k := kit(c)
		b, d := *k.Battery, *k.Drive
		d.Tests = []Test{{Cells: d.Tests[0].Cells, Rows: slices.Clone(d.Tests[0].Rows)}}
		k.Battery, k.Drive = &b, &d
		change(&k)
		if faults(Compute(c, k, nil)) == nil {
			t.Errorf("%s: no error reported", name)
		}
	}
}

func TestTwoPairs(t *testing.T) {
	load := []Load{{Mass: 100, Height: 85}}
	single := compute(Config{Motor: "d9", Count: 1, Fins: true, Assist: 1.3}, load)
	pair := compute(Config{Motor: "d9", Count: 2, Fins: true, Assist: 1.3}, load)
	two := compute(Config{Motor: "d9", Count: 2, Stages: 2, Fins: true, Assist: 1.3}, load)
	t.Logf("apogee %.0f, %.0f, %.0f m, speed %.1f, %.1f, %.1f of %.1f m/s, gap %.1f s, %.0f g", single.Apogee, pair.Apogee, two.Apogee, single.TopSpeed, pair.TopSpeed, two.TopSpeed, two.SpeedLimit, two.Gap, two.Mass)
	if two.Apogee < 1.8*pair.Apogee || two.TopSpeed > two.SpeedLimit || two.Gap < .3 || pair.Gap != 0 {
		t.Error("the second pair does not work as intended")
	}
	if two.Propellant != 2*pair.Propellant || len(faults(two)) > 0 {
		t.Error(two.Propellant, faults(two))
	}
	for _, c := range []Config{{Motor: "d9", Count: 1, Stages: 2, Fins: true, Assist: 1}, {Motor: "d9", Count: 2, Stages: 3, Fins: true, Assist: 1}} {
		if len(faults(compute(c, load))) == 0 {
			t.Errorf("%+v is accepted", c)
		}
	}
	// Partners sit opposite each other, neighbours do not overlap
	o := Layout(2, 2, 24)
	for i := range o {
		for k := range i {
			if d := math.Hypot(o[i][0]-o[k][0], o[i][1]-o[k][1]) * 1000; d < 24 {
				t.Errorf("motors %d and %d are %.1f mm apart", k, i, d)
			}
		}
	}
	if o[0][0] != -o[1][0] || o[0][1] != -o[1][1] || o[2][0] != -o[3][0] || o[2][1] != -o[3][1] {
		t.Error("pairs are not symmetric", o)
	}
}

func TestTallBay(t *testing.T) {
	c := Config{Motor: "d9", Count: 1, Fins: true, Assist: 1.3}
	can := []Load{{Mass: 350, Height: 115}}
	if len(faults(compute(c, can))) != 2 {
		t.Error("a can satellite must not fit the standard bay")
	}
	low := compute(c, []Load{{Mass: 100, Height: 85}})
	c.Tall = true
	r := compute(c, can)
	if f := faults(r); len(f) > 0 {
		t.Errorf("tall bay: %v", f)
	}
	if r.Mass < low.Mass+255 || r.Mass > low.Mass+265 || r.CG < low.CG+30 {
		t.Errorf("mass %.0f g, CG %.0f mm", r.Mass, r.CG)
	}
	c.Count, c.Stages = 2, 2
	if r := compute(c, can); !slices.ContainsFunc(r.Issues, func(i Issue) bool { return i.Level == "warning" }) {
		t.Error("two pairs with a satellite need a warning")
	}
	c.Count, c.Stages = 1, 0
	if len(faults(compute(c, []Load{{Mass: 351, Height: 119}}))) != 2 {
		t.Error("limits of the tall bay")
	}
}

// The kilometre rocket: figures that have to hold with its standard parts, and builds that have to be refused.
func TestHigh(t *testing.T) {
	c := Config{Airframe: "high", Motor: HighMotor, Count: 1, Fins: true, Battery: HighBattery, Drive: HighDrive, Legs: HighLegs}
	can := []Load{{Mass: 330, Height: 115, Satellite: true}}
	r := compute(c, can)
	if f := faults(r); f != nil || r.High == nil {
		t.Fatal(f, r.High)
	}
	h := r.High
	t.Logf("%.0f g, apogee %.0f m, %.0f m/s, rail %.0f m/s, margin %.1f, fall %.0f m/s for %.0f s, %.0f Wh, thrust %.1f", r.Mass, r.Apogee, r.TopSpeed, h.RailSpeed, h.Margin, h.Fall, h.FallTime, h.Energy, r.ThrustRatio)
	for _, i := range r.Issues {
		t.Log(i.Level, i.Text.EN)
	}
	if r.Apogee < 900 || r.Apogee > 1200 || h.Margin < 1.5 || h.Margin > 4 || h.RailSpeed < 20 || h.Satellite != 330 {
		t.Errorf("%+v", h)
	}
	for name, bad := range map[string]Report{
		"no fins":        compute(Config{Airframe: "high", Motor: HighMotor, Count: 1, Battery: HighBattery, Drive: HighDrive, Legs: HighLegs}, can),
		"small motor":    compute(Config{Airframe: "high", Motor: "d9", Count: 1, Fins: true, Battery: HighBattery, Drive: HighDrive, Legs: HighLegs}, can),
		"two satellites": compute(c, append(can, can...)),
		"small drive":    compute(Config{Airframe: "high", Motor: HighMotor, Count: 1, Fins: true}, can),
	} {
		if faults(bad) == nil {
			t.Error(name, "was accepted")
		}
	}
}

func TestFlaps(t *testing.T) {
	c := Config{Motor: "motor-cesaroni-e31", Count: 3, Fins: true, Large: true, Assist: 1.3}
	fixed := compute(c, nil)
	c.Flaps = true
	flaps := compute(c, nil)
	if flaps.SpeedLimit != FlapSpeed || fixed.SpeedLimit != LargeFinSpeed || flaps.Mass-fixed.Mass < 100 {
		t.Errorf("limits %v and %v, masses %v and %v", fixed.SpeedLimit, flaps.SpeedLimit, fixed.Mass, flaps.Mass)
	}
	if c.Outputs() != 1 {
		t.Error("one output is left beside the flaps")
	}
	c.Count, c.Stages = 2, 2
	if c.Outputs() != 0 {
		t.Error("the second pair needs the last output")
	}
	c.Large = false
	if c.HasFlaps() || c.Outputs() != 4 {
		t.Error("small fins carry no flaps")
	}
}
