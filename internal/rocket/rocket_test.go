package rocket_test

import (
	"math"
	"testing"

	. "github.com/mainlydesign/hoplab/internal/rocket"
	"github.com/mainlydesign/hoplab/parts"
)

func motor(id string) *Motor {
	list, _ := parts.Load("")
	if m, ok := parts.Motor(list, id); ok {
		return &m
	}
	return nil
}

func TestDraftD(t *testing.T) {
	r := Compute(Config{"d9", 1, true, 1.3}, motor("d9"), []Load{{Mass: 100, Height: 85}})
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
	t.Logf("%.1f m, %.1f m/s, pitch %.4f, roll %.4f, hover %.0f W", r.Apogee, r.TopSpeed, r.Pitch, r.Roll, r.HoverPower)
}

func TestLimits(t *testing.T) {
	for name, tc := range map[string]struct {
		c Config
		l []Load
	}{
		"heavy": {Config{"d9", 1, true, 1}, []Load{{Mass: 101, Height: 10}}}, "tall": {Config{"d9", 1, true, 1}, []Load{{Mass: 10, Height: 86}}},
		"no fins": {Config{"d9", 1, false, 1.5}, nil}, "count": {Config{"d9", 9, true, 1}, nil}, "motor": {Config{"x", 1, true, 1}, nil}, "assist": {Config{"d9", 1, true, 9}, nil},
	} {
		found := false
		for _, i := range Compute(tc.c, motor(tc.c.Motor), tc.l).Issues {
			found = found || i.Level == "error"
		}
		if !found {
			t.Errorf("%s: no error reported", name)
		}
	}
}

func TestImpulse(t *testing.T) {
	for id, want := range map[string]float64{"d9": 20, "e20": 35} {
		m := motor(id)
		if math.Abs(m.Impulse()-want) > 1.5 {
			t.Errorf("%s: %.1f Ns, want about %.0f", id, m.Impulse(), want)
		}
	}
}
