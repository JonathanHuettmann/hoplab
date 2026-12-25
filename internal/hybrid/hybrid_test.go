// SPDX-License-Identifier: GPL-3.0-or-later

package hybrid

import (
	"math"
	"testing"
)

func near(t *testing.T, name string, got, want, rel float64) {
	t.Helper()
	if math.Abs(got-want) > rel*math.Abs(want) {
		t.Errorf("%s: %.4g, want %.4g", name, got, want)
	}
}

// Reference values from CoolProp 7 for saturated nitrous oxide.
func TestNitrous(t *testing.T) {
	for _, r := range [][5]float64{{263.15, 23.9e5, 955, 63, 256e3}, {283.15, 40.0e5, 852, 115, 205e3}, {293.15, 50.5e5, 785, 158, 170e3}, {303.15, 63.1e5, 688, 233, 118e3}} {
		near(t, "pressure", pressure(r[0]), r[1], .01)
		near(t, "liquid", liquid(r[0]), r[2], .01)
		near(t, "vapour", vapour(r[0]), r[3], .02)
		near(t, "latent", latent(r[0]), r[4], .02)
	}
}

func TestSteady(t *testing.T) {
	s, last := Standard(), 0.
	for x := .3; x <= 1.001; x += .1 {
		f, m := s.Steady(x)
		t.Logf("valve %.1f: %.0f N, %.1f g/s, %.0f s", x, f, m*1000, f/m/9.81)
		if f < last-.1 {
			t.Errorf("thrust falls while the valve opens: %.1f after %.1f", f, last)
		}
		last = f
	}
	if last < 70 || last > 95 {
		t.Errorf("full thrust %.0f N", last)
	}
}

// What leaves the tank and the grain must be what flows through the nozzle, and the tank must cool down.
func TestBurn(t *testing.T) {
	e := New(Standard())
	start, dt := e.Nitrous, .002
	impulse := 0.
	for i := 0; i < 5000; i++ {
		e.Step(dt, .7, i < 500)
		impulse += e.Thrust() * dt
	}
	t.Logf("10 s: %.0f Ns, %.0f g used, tank %.1f bar, port %.1f mm, O/F %.1f, drop %.2f", impulse, e.Used*1000, e.Tank()/1e5, e.Port*1000, e.OF, e.Drop)
	if !e.Lit || e.T >= 293 || e.Tank() < 30e5 {
		t.Errorf("lit %v, T %.1f", e.Lit, e.T)
	}
	if used := start - e.Nitrous + e.Burnt; used < e.Used-1e-9 {
		t.Errorf("more flows out than was there: %.3f of %.3f kg", e.Used, used)
	}
	if isp := impulse / e.Used / 9.81; isp < 140 || isp > 200 {
		t.Errorf("specific impulse %.0f s", isp)
	}
	e.Position = 0
	for range 1000 {
		e.Step(dt, 0, false)
	}
	if e.Thrust() > 0 || e.Lit {
		t.Error("still burning with a closed valve")
	}
	e.Step(dt, 1, true)
	if e.Lit {
		t.Error("lit twice")
	}
}

func TestRead(t *testing.T) {
	for _, bad := range []string{"{}", "x", `{"tank":{"volume":1}}`} {
		if _, err := Read([]byte(bad)); err == nil {
			t.Errorf("accepted %s", bad)
		}
	}
}
