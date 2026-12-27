// SPDX-License-Identifier: GPL-3.0-or-later

package sim

import (
	"context"
	"os"
	"strings"
	"testing"

	"github.com/JonathanHuettmann/hoplab/internal/onboard"
	"github.com/JonathanHuettmann/hoplab/internal/rocket"
	"github.com/JonathanHuettmann/hoplab/parts"
)

func hoverCase(t *testing.T) Case {
	t.Helper()
	all, _ := parts.Load("")
	cfg := rocket.Config{Motor: "d9", Count: 1, Fins: true, Assist: 1.3}
	r := rocket.Compute(cfg, parts.Kit(all, cfg), nil)
	c := NewCase(cfg, r)
	h := c.Tethered(r, 1, 20)
	if h.Mass >= c.Mass || h.CG <= c.CG || h.Pitch <= 0 || h.Pitch >= c.Pitch {
		t.Errorf("without its motor the rocket is lighter and balances higher: %+v", h)
	}
	return h
}

// The program for the tether must not be able to reach igniters or the parachute, not even by mistake.
func TestHoverScript(t *testing.T) {
	s, err := onboard.HoverScript(map[string]float64{"HEIGHT": 1, "TIME": 20, "SLACK": .6, "WEIGHT": .2, "CELLS": 4, "AUTO": 0})
	if err != nil {
		t.Fatal(err)
	}
	for _, no := range []string{"SRV_Channels", "relay", "set_output", "-- SELFTEST"} {
		if strings.Contains(s, no) {
			t.Errorf("the hover program contains %q", no)
		}
	}
	for _, yes := range []string{"local function selftest(more)", "if not IS_SIM then"} {
		if !strings.Contains(s, yes) {
			t.Errorf("the hover program lacks %q", yes)
		}
	}
	if f, err := onboard.FlightScript(nil); err != nil || !strings.Contains(f, "local function selftest(more)") {
		t.Error("the flight program has no self-test", err)
	}
	for name, script := range map[string]func(map[string]float64) (string, error){"high": onboard.HighScript, "hybrid": func(v map[string]float64) (string, error) { return onboard.HybridScript(v, nil) }} {
		if f, err := script(nil); err != nil || !strings.Contains(f, "local function selftest(more)") || !strings.Contains(f, "selftest(folded)") {
			t.Error(name, "has no self-test", err)
		}
	}
	hoverCase(t)
}

func TestFlyHover(t *testing.T) {
	if os.Getenv("HOPLAB_FLY") == "" {
		t.Skip("set HOPLAB_FLY=1 to run the simulator")
	}
	base := hoverCase(t)
	jobs := []Job{}
	for i := range 10 {
		jobs = append(jobs, Job{Flight: &Flight{Case: base.Vary(uint64(i+1), 4)}})
	}
	for k := range Faults {
		if f := &Faults[k]; f.Hover {
			for i := range 4 {
				c := base.Vary(uint64(i+1), 4)
				if f.Change != nil {
					f.Change(&c)
				}
				jobs = append(jobs, Job{Flight: &Flight{Case: c, Scripts: f.Script}, Fault: f})
			}
		}
	}
	RunAll(context.Background(), jobs, 0, func(i int, r Result) {
		f, name := jobs[i].Fault, "normal"
		if f != nil {
			name = f.ID
		}
		if !f.Passed(r) || r.Spark > 0 {
			t.Errorf("%s: %+v %+v", name, r, r.Hover)
		}
	})
}
