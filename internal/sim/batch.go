// SPDX-License-Identifier: GPL-3.0-or-later

package sim

import (
	"context"
	"math"
	"runtime"
	"slices"
	"sync"

	"github.com/JonathanHuettmann/hoplab/internal/rocket"
)

// Fault is a failure the rocket has to survive or at least handle safely.
type Fault struct {
	ID     string            `json:"id"`
	Name   rocket.Text       `json:"name"`
	Want   []string          `json:"want"` // acceptable outcomes
	Change func(*Case)       `json:"-"`
	Script map[string]string `json:"-"`
	Motors int               `json:"motors,omitempty"` // needs at least this many motors per firing
	Pairs  bool              `json:"pairs,omitempty"`  // only for two pairs one after the other

	Engine  bool `json:"engine,omitempty"`  // only for the throttled engine
	Folding bool `json:"folding,omitempty"` // only with folding legs
	High    bool `json:"high,omitempty"`    // only for the kilometre rocket
	Release bool `json:"release,omitempty"` // only with a satellite on board
	Hover   bool `json:"hover,omitempty"`   // can also be practised on the tether
	Flaps   bool `json:"flaps,omitempty"`   // only with moving flaps on the fins
	Any     bool `json:"any,omitempty"`     // for every kind of rocket
}

// Applies reports whether the fault can happen to this rocket.
func (f *Fault) Applies(c rocket.Config, r rocket.Report) bool {
	if f.Any {
		return true
	}
	if h := r.High; h != nil {
		if f.High {
			return (!f.Folding || h.Folding) && (!f.Release || h.Satellite > 0)
		}
		return !f.Engine && slices.Contains([]string{"no-ignition", "late-ignition", "range-stuck", "weak-battery"}, f.ID)
	}
	if f.High || f.Engine != (r.Engine != nil) || f.Folding && !r.Engine.Folding {
		return false
	}
	if f.Flaps && !c.HasFlaps() {
		return false
	}
	return f.Engine || c.Count >= f.Motors && (!f.Pairs || c.Firings() > 1)
}

// Passed reports whether the rocket coped with the fault. A nil fault is a normal flight.
func (f *Fault) Passed(r Result) bool {
	if r.Payload != "" {
		return false
	}
	if f == nil {
		return r.OK
	}
	if f.ID == "gps-loss" && r.Outcome == "hard" { // an emergency landing may be a little rough
		return r.Touchdown < 2 && r.Sideways < 2.5
	}
	if f.ID == "false-speed" && r.Satellite != nil && r.Satellite.Out && r.Satellite.Height < r.Apogee-60 {
		return false // opened while still fast: a real hatch and its arms would break
	}
	if r.Hover != nil && f.ID == "propeller" { // no parachute that low: the motors stop and the tether keeps it close
		return r.Distance < 2.5 && slices.Contains([]string{"landed", "hard", "tipped"}, r.Outcome)
	}
	return slices.Contains(f.Want, r.Outcome)
}

// faultScript sets a simulator parameter some milliseconds after ignition.
func faultScript(param, value, after string) map[string]string {
	return map[string]string{"fault.lua": `local t0
local function loop()
  local p = SRV_Channels:get_output_pwm(94)
  if (p and p > 1700 or param:get("HOP_PHASE") == 17) and not t0 then t0 = millis():tofloat() end
  if t0 and millis():tofloat() - t0 > ` + after + ` then param:set("` + param + `", ` + value + `) return end
  return loop, 50
end
return loop, 1000`}
}

// barometer adds a wrong height in m to both simulated barometers some milliseconds after ignition. In the formula t is the time since then in s.
func barometer(after, wrong string) map[string]string {
	return map[string]string{"fault.lua": `local t0
local function loop()
  local p = SRV_Channels:get_output_pwm(94)
  if p and p > 1700 and not t0 then t0 = millis():tofloat() end
  local t = t0 and (millis():tofloat() - t0 - ` + after + `) * 0.001 or -1
  if t > 0 then local wrong = ` + wrong + `; param:set("SIM_BARO_GLITCH", wrong); param:set("SIM_BAR2_GLITCH", wrong) end
  return loop, 50
end
return loop, 1000`}
}

var Faults = []Fault{
	{ID: "no-ignition", Name: rocket.Text{DE: "Feststoffmotor zündet nicht", EN: "Solid motor does not ignite"}, Want: []string{"no-ignition"}, Change: func(c *Case) { c.Duds = c.Count }},
	{ID: "late-ignition", Name: rocket.Text{DE: "Motor zündet 3 s zu spät", EN: "Motor ignites 3 s late"}, Want: []string{"landed"}, Change: func(c *Case) { c.LateFire = 3 }},
	{ID: "one-dud", Name: rocket.Text{DE: "Einer von mehreren Motoren zündet nicht", EN: "One of several motors does not ignite"}, Want: []string{"landed", "parachute"}, Change: func(c *Case) { c.Duds = 1 }, Motors: 2},
	{ID: "second-none", Name: rocket.Text{DE: "Zweites Paar zündet nicht", EN: "Second pair does not ignite"}, Want: []string{"landed"}, Change: func(c *Case) { c.Duds2 = c.Count }, Pairs: true},
	{ID: "second-dud", Name: rocket.Text{DE: "Vom zweiten Paar zündet nur einer", EN: "Only one of the second pair ignites"}, Want: []string{"landed", "parachute"}, Change: func(c *Case) { c.Duds2 = 1 }, Pairs: true},
	{ID: "together", Name: rocket.Text{DE: "Beide Paare zünden gleichzeitig", EN: "Both pairs ignite together"}, Want: []string{"landed", "parachute"}, Change: func(c *Case) { c.Together = true }, Pairs: true},
	{ID: "range-stuck", Name: rocket.Text{DE: "Abstandssensor hängt", EN: "Range sensor stuck"}, Want: []string{"landed"}, Change: func(c *Case) { c.RangeStuck = true }, Hover: true},
	{ID: "gps-loss", Name: rocket.Text{DE: "GPS fällt nach 5 s aus", EN: "GPS lost after 5 s"}, Want: []string{"landed", "far", "parachute"}, Script: faultScript("SIM_GPS1_ENABLE", "0", "5000"), Hover: true},
	{ID: "weak-battery", Name: rocket.Text{DE: "Schwacher Akku, 25 % weniger Schub", EN: "Weak battery, 25 % less thrust"}, Want: []string{"landed"}, Change: func(c *Case) { c.WeakPack = true }, Hover: true},
	{ID: "propeller", Name: rocket.Text{DE: "Ein Propeller fällt nach 2 s aus", EN: "One propeller fails after 2 s"}, Want: []string{"parachute"}, Change: func(c *Case) { c.PropOut = 2 }, Hover: true},
	{ID: "flap-stuck", Name: rocket.Text{DE: "Eine Heckklappe klemmt voll ausgeschlagen", EN: "One tail flap jams at full travel"}, Want: []string{"landed", "parachute"}, Change: func(c *Case) { c.FlapStuck = .3 }, Flaps: true},
	{ID: "skewed", Name: rocket.Text{DE: "Flugregler 8° schief eingebaut", EN: "Flight controller mounted 8° askew"}, Want: []string{"no-start"}, Change: func(c *Case) { c.Skew = 8 * math.Pi / 180 }, Hover: true, Any: true},
	{ID: "height-high", Name: rocket.Text{DE: "Barometer zeigt im Flug 8 m zu hoch", EN: "Barometer reads 8 m too high in flight"}, Want: []string{"landed"}, Script: barometer("3000", "8"), Any: true},
	{ID: "height-low", Name: rocket.Text{DE: "Barometer sinkt langsam ab, 1 m je Sekunde", EN: "Barometer slowly drops, 1 m per second"}, Want: []string{"landed"}, Script: barometer("1000", "-t"), Any: true},
}

// AllFaults returns the failures of all kinds of rocket.
func AllFaults() []Fault { return slices.Concat(Faults, HybridFaults, HighFaults) }

// Job is one entry of a batch.
type Job struct {
	Flight *Flight
	Fault  *Fault
}

// RunAll flies all jobs in parallel and reports every result as it arrives.
func RunAll(ctx context.Context, jobs []Job, workers int, report func(i int, r Result)) {
	if workers < 1 {
		workers = max(1, runtime.NumCPU()-1)
	}
	next := make(chan int)
	var wg sync.WaitGroup
	var mu sync.Mutex
	for range workers {
		wg.Go(func() {
			for i := range next {
				f := jobs[i].Flight
				f.Auto = true
				r := f.Run(ctx)
				mu.Lock()
				report(i, r)
				mu.Unlock()
			}
		})
	}
	for i := range jobs {
		select {
		case next <- i:
		case <-ctx.Done():
		}
	}
	close(next)
	wg.Wait()
}
