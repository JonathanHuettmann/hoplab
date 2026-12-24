// SPDX-License-Identifier: GPL-3.0-or-later

package sim

import (
	"context"
	"runtime"
	"slices"
	"sync"

	"github.com/mainlydesign/raketenbausatz/hoplab/internal/rocket"
)

// Fault is a failure the rocket has to survive or at least handle safely.
type Fault struct {
	ID     string            `json:"id"`
	Name   rocket.Text       `json:"name"`
	Want   []string          `json:"want"` // acceptable outcomes
	Change func(*Case)       `json:"-"`
	Script map[string]string `json:"-"`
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
	return slices.Contains(f.Want, r.Outcome)
}

// faultScript sets a simulator parameter some milliseconds after ignition.
func faultScript(param, value, after string) map[string]string {
	return map[string]string{"fault.lua": `local t0
local function loop()
  local p = SRV_Channels:get_output_pwm(94)
  if p and p > 1700 and not t0 then t0 = millis():tofloat() end
  if t0 and millis():tofloat() - t0 > ` + after + ` then param:set("` + param + `", ` + value + `) return end
  return loop, 50
end
return loop, 1000`}
}

var Faults = []Fault{
	{"no-ignition", rocket.Text{DE: "Feststoffmotor zündet nicht", EN: "Solid motor does not ignite"}, []string{"no-ignition"}, func(c *Case) { c.Duds = c.Count }, nil},
	{"late-ignition", rocket.Text{DE: "Motor zündet 3 s zu spät", EN: "Motor ignites 3 s late"}, []string{"landed"}, func(c *Case) { c.LateFire = 3 }, nil},
	{"one-dud", rocket.Text{DE: "Einer von mehreren Motoren zündet nicht", EN: "One of several motors does not ignite"}, []string{"landed", "parachute"}, func(c *Case) { c.Duds = 1 }, nil},
	{"range-stuck", rocket.Text{DE: "Abstandssensor hängt", EN: "Range sensor stuck"}, []string{"landed"}, func(c *Case) { c.RangeStuck = true }, nil},
	{"gps-loss", rocket.Text{DE: "GPS fällt im Fallen aus", EN: "GPS lost while falling"}, []string{"landed", "far"}, nil, faultScript("SIM_GPS1_ENABLE", "0", "5000")},
	{"weak-battery", rocket.Text{DE: "Schwacher Akku, 25 % weniger Schub", EN: "Weak battery, 25 % less thrust"}, []string{"landed"}, func(c *Case) { c.WeakPack = true }, nil},
	{"propeller", rocket.Text{DE: "Ein Propeller fällt nach 2 s aus", EN: "One propeller fails after 2 s"}, []string{"parachute"}, func(c *Case) { c.PropOut = 2 }, nil},
}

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
	for w := range workers {
		wg.Go(func() {
			for i := range next {
				f := jobs[i].Flight
				f.Instance, f.Auto = 1+w, true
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
