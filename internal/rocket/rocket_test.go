package rocket_test

import (
	"math"
	"testing"

	. "github.com/mainlydesign/hoplab/internal/rocket"
	"github.com/mainlydesign/hoplab/parts"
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

func TestDraftD(t *testing.T) {
	r := compute(Config{Motor: "d9", Count: 1, Fins: true, Assist: 1.3}, []Load{{Mass: 100, Height: 85}})
	if math.Abs(r.Mass-1040) > .5 || math.Abs(r.CG-404) > 1.5 {
		t.Fatalf("mass %.1f g, CG %.1f mm: does not match the drawing (1040 g, 404 mm)", r.Mass, r.CG)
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
	if math.Abs(base.Gain[0]-1) > .01 || math.Abs(base.Gain[1]-1) > .01 {
		t.Errorf("standard rocket: gain %.3f", base.Gain)
	}
	for _, p := range list {
		c := standard
		switch p.Kind {
		case parts.Battery:
			c.Battery = p.ID
		case parts.Drive:
			c.Drive = p.ID
		case parts.Legs:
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

func TestPartLimits(t *testing.T) {
	c := Config{Motor: "d9", Count: 1, Fins: true, Assist: 1.3}
	for name, change := range map[string]func(*Kit){
		"no battery": func(k *Kit) { k.Battery = nil }, "no drive": func(k *Kit) { k.Drive = nil }, "no legs": func(k *Kit) { k.Legs = nil },
		"long battery": func(k *Kit) { k.Battery.Height = 120 }, "thick battery": func(k *Kit) { k.Battery.Width = 60 }, "weak battery": func(k *Kit) { k.Battery.MaxCurrent = 20 },
		"small battery": func(k *Kit) { k.Battery.Capacity = 200 }, "not tested with 6 cells": func(k *Kit) { k.Battery.Cells = 6 }, "weak drive": func(k *Kit) { k.Drive.Tests[0].Rows[5][1] = 450 },
		"hungry drive": func(k *Kit) { k.Drive.Tests[0].Rows[5][3] = 60; k.Battery.MaxCurrent = 500 },
	} {
		k := kit(c)
		change(&k)
		if faults(Compute(c, k, nil)) == nil {
			t.Errorf("%s: no error reported", name)
		}
	}
}
