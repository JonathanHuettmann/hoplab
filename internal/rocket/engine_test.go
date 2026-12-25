// SPDX-License-Identifier: GPL-3.0-or-later

package rocket

import (
	"math"
	"strings"
	"testing"
)

func engineKit(folds float64) Kit {
	return Kit{Legs: &Legs{Name: Text{"legs", "Beine"}, Mass: 130, Radius: 270, Clearance: 150, Stiffness: 900, Damping: 14, Folds: folds}}
}

func says(r Report, level, part string) bool {
	for _, i := range r.Issues {
		if i.Level == level && strings.Contains(i.Text.EN, part) {
			return true
		}
	}
	return false
}

func TestEngineReport(t *testing.T) {
	c := Config{Engine: "hybrid-80n"}
	r := Compute(c, engineKit(0), []Load{{Mass: 40, Height: 30}})
	if r.Engine == nil || r.Mass < 4800 || r.Mass > 5800 || r.Apogee != StandardHop || r.ThrustRatio < 1.3 {
		t.Fatalf("%+v", r)
	}
	for _, i := range r.Issues { // motor, battery and propellers are not needed
		if i.Level == "error" {
			t.Error(i.Text.EN)
		}
	}
	sum := 0.
	for _, p := range r.Parts {
		sum += p.Mass
	}
	if math.Abs(sum-r.Mass) > .01 {
		t.Errorf("parts %.1f g, rocket %.1f g", sum, r.Mass)
	}
	f := Compute(c, engineKit(.6), nil).Engine
	if !f.Folding || f.Folded.CG <= f.Open.CG || f.Folded.Roll >= f.Open.Roll || math.Abs(f.Folded.Mass-f.Open.Mass) > 1e-9 {
		t.Errorf("folded legs: %+v", f)
	}
}

func TestEngineLimits(t *testing.T) {
	c := Config{Engine: "hybrid-80n"}
	c.Hop, c.Speed = 100, 3
	if r := Compute(c, engineKit(0), nil); !says(r, "error", "Not enough propellant") {
		t.Error("a hop of more than a minute needs more propellant than there is")
	}
	c.Hop, c.Speed = 10, 8
	if r := Compute(c, engineKit(.6), nil); !says(r, "error", "20 m") {
		t.Error("too low for the parachute")
	}
	c.Hop = 5000
	if r := Compute(c, engineKit(0), nil); !says(r, "error", "Possible are") || r.Apogee > 100 {
		t.Error("height is not limited")
	}
	c = Config{Engine: "nonsense"}
	if r := Compute(c, engineKit(0), nil); !says(r, "error", "does not know") {
		t.Error("unknown engine")
	}
	if r := Compute(Config{Engine: "hybrid-80n"}, engineKit(0), []Load{{Mass: 200, Height: 30}}); !says(r, "error", "heavier than") {
		t.Error("payload is not checked")
	}
	if r := Compute(Config{Engine: "hybrid-80n"}, Kit{}, nil); !says(r, "error", "landing legs") {
		t.Error("missing legs")
	}
	// Folding legs would hit the propellers of the standard rocket
	if r := Compute(Config{Motor: "d9", Count: 1, Assist: 1.3}, engineKit(.6), nil); !says(r, "error", "Folding legs only work") {
		t.Error("folding legs without engine")
	}
}
