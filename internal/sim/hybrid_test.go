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
	if v := c.VaryHybrid(3, 4); v.Hybrid.Engine.Valve.CdA == before || c.Hybrid.Engine.Valve.CdA != before {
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
		jobs = append(jobs, Job{Flight: &Flight{Case: base.VaryHybrid(seed+1, 4)}})
	}
	for i := range 3 { // no ignition, flame out, stuck valve
		c := base.VaryHybrid(7, 4)
		HybridFaults[i].Change(&c)
		jobs = append(jobs, Job{Flight: &Flight{Case: c}, Fault: &HybridFaults[i]})
	}
	RunAll(context.Background(), jobs, 0, func(i int, r Result) {
		if !jobs[i].Fault.Passed(r) {
			t.Errorf("flight %d: %s %s %v", i, r.Outcome, r.Error, r.Phases)
		}
	})
}
