// SPDX-License-Identifier: GPL-3.0-or-later

package sim

import (
	"context"
	"os"
	"strings"
	"testing"

	"github.com/JonathanHuettmann/hoplab/internal/hybrid"
	"github.com/JonathanHuettmann/hoplab/internal/onboard"
	"github.com/JonathanHuettmann/hoplab/internal/rocket"
	"github.com/JonathanHuettmann/hoplab/parts"
)

func hybridCase(s HybridSetup) Case {
	list, _ := parts.Load("")
	return NewHybrid(hybrid.Standard(), s, *parts.Kit(list, rocket.Config{}).Legs)
}

func TestHybridCase(t *testing.T) {
	c := hybridCase(HybridSetup{Hop: 50, Speed: 8, Lag: .06, Temperature: 20})
	most := c.Hybrid.Curve[len(c.Hybrid.Curve)-1][1]
	if c.Mass < 4.5 || c.Mass > 6 || most < 1.4*c.Mass*rocket.G {
		t.Errorf("mass %.2f kg, thrust %.0f N", c.Mass, most)
	}
	for i := 1; i < len(c.Hybrid.Curve); i++ {
		if a, b := c.Hybrid.Curve[i-1], c.Hybrid.Curve[i]; b[0] <= a[0] || b[1] <= a[1] {
			t.Errorf("the curve for the flight program has to rise: %v %v", a, b)
		}
	}
	if w := hybridCase(HybridSetup{Hop: 1e9, Speed: -1, Lag: 1e9, Temperature: 900, Ballast: 99}); w.Hybrid.Hop > 100 || w.Hybrid.Engine.Tank.Temperature > 30 || w.Mass > 9 {
		t.Error("limits do not work")
	}
	// A variation must not change the original
	before := c.Hybrid.Engine.Valve.CdA
	if v := c.Vary(3, 4); v.Hybrid.Engine.Valve.CdA == before || c.Hybrid.Engine.Valve.CdA != before {
		t.Error("variation")
	}
}

// The experiment must never run on a real flight controller: the first command of the script stops it there.
func TestHybridScriptOnlySimulated(t *testing.T) {
	c := hybridCase(HybridSetup{Hop: 50, Speed: 8, Lag: .06, Temperature: 20})
	s, err := onboard.HybridScript(c.Hybrid.values(c, map[string]float64{"AUTO": 1}), c.Hybrid.Curve)
	if err != nil {
		t.Fatal(err)
	}
	for _, line := range strings.Split(s, "\n") {
		if line == "" || strings.HasPrefix(line, "--") {
			continue
		}
		if !strings.HasPrefix(line, `if param:get("SIM_RATE_HZ") == nil then`) || !strings.Contains(line, " return end") {
			t.Fatalf("first command is %q", line)
		}
		return
	}
}

func TestHybridFly(t *testing.T) {
	if os.Getenv("HOPLAB_FLY") == "" {
		t.Skip("set HOPLAB_FLY=1 to fly in the simulator")
	}
	base, jobs := hybridCase(HybridSetup{Hop: 30, Speed: 8, Lag: .06, Temperature: 20}), []Job{}
	for seed := range uint64(6) {
		jobs = append(jobs, Job{Flight: &Flight{Case: base.Vary(seed+1, 4)}})
	}
	for i := range 3 { // no ignition, flame out, stuck valve
		c := base.Vary(7, 4)
		HybridFaults[i].Change(&c)
		jobs = append(jobs, Job{Flight: &Flight{Case: c}, Fault: &HybridFaults[i]})
	}
	list, _ := parts.Load("")
	cfg := rocket.Config{Engine: "hybrid-80n", Legs: "legs-folding", Hop: 30}
	folding := NewCase(cfg, rocket.Compute(cfg, parts.Kit(list, cfg), []rocket.Load{{Mass: 60, Height: 40}}))
	for seed := range uint64(3) {
		jobs = append(jobs, Job{Flight: &Flight{Case: folding.Vary(seed+1, 4)}})
	}
	for i := range HybridFaults {
		if f := &HybridFaults[i]; f.Folding {
			c := folding.Vary(9, 4)
			f.Change(&c)
			jobs = append(jobs, Job{Flight: &Flight{Case: c}, Fault: f})
		}
	}
	RunAll(context.Background(), jobs, 0, func(i int, r Result) {
		if !jobs[i].Fault.Passed(r) {
			t.Errorf("flight %d: %s %s %v", i, r.Outcome, r.Error, r.Phases)
		}
	})
}

// Opening the legs is an inner movement: the centre of gravity stays where it is in space, the balance ends up as with open legs.
func TestFoldingLegs(t *testing.T) {
	list, _ := parts.Load("")
	cfg := rocket.Config{Engine: "hybrid-80n", Legs: "legs-folding"}
	c := NewCase(cfg, rocket.Compute(cfg, parts.Kit(list, cfg), nil))
	if c.Hybrid == nil || c.Hybrid.Fold == nil {
		t.Fatal("no folding legs")
	}
	b := newBody(c)
	if b.c.CG <= c.CG || !b.stands(0) || b.locked() != 0 {
		t.Errorf("on the stand: centre of gravity %.3f m, open %.3f m", b.c.CG, c.CG)
	}
	b.p[2] = -20
	at := b.p
	b.unfold(false, .01)
	if b.stands(0) {
		t.Error("folded legs cannot carry the rocket")
	}
	if a, _ := b.drag(); a >= 1 {
		t.Error("folded legs should have less drag")
	}
	for range 100 {
		b.unfold(true, .01)
	}
	near := func(a, b float64) bool { return a-b < 1e-9 && b-a < 1e-9 }
	if !near(b.c.CG, c.CG) || !near(b.c.Pitch, c.Pitch) || !near(b.c.Roll, c.Roll) || b.p != at || b.locked() != 4 || !b.stands(0) {
		t.Errorf("open: %+v %v", b.legs, b.c.CG)
	}
	for i := range HybridFaults {
		if f := &HybridFaults[i]; f.Folding {
			f.Change(&c)
		}
	}
	b.c.Hybrid = c.Hybrid
	if b.locked() != 3 || b.stands(0) || !b.stands(1) {
		t.Error("the failure of a leg does nothing")
	}
}

func TestFaultsFitTheRocket(t *testing.T) {
	list, _ := parts.Load("")
	for _, cfg := range []rocket.Config{{Motor: "d9", Count: 1, Assist: 1.3}, {Engine: "hybrid-80n"}, {Engine: "hybrid-80n", Legs: "legs-folding"}} {
		r, n := rocket.Compute(cfg, parts.Kit(list, cfg), nil), map[string]bool{}
		for _, f := range AllFaults() {
			if f.Applies(cfg, r) {
				if n[f.ID] {
					t.Errorf("%s twice", f.ID)
				}
				n[f.ID] = true
			}
		}
		if n["propeller"] != (cfg.Engine == "") || n["flame-out"] != (cfg.Engine != "") || n["leg-stays"] != (cfg.Legs != "") {
			t.Errorf("%+v: %v", cfg, n)
		}
	}
}
