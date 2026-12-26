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

func highRocket(t *testing.T) (rocket.Config, rocket.Report) {
	list, _ := parts.Load("")
	c := rocket.Config{Airframe: rocket.High, Motor: rocket.HighMotor, Count: 1, Fins: true, Battery: rocket.HighBattery, Drive: rocket.HighDrive, Legs: rocket.HighLegs}
	r := rocket.Compute(c, parts.Kit(list, c), []rocket.Load{{Mass: 330, Height: 115, Satellite: true}})
	if r.High == nil {
		t.Fatal(r.Issues)
	}
	return c, r
}

func highFlight(t *testing.T) Case { return NewCase(highRocket(t)) }

func TestHighCase(t *testing.T) {
	c := highFlight(t)
	if c.High == nil || c.High.Satellite <= 0 || !c.High.Folding {
		t.Fatalf("%+v", c.High)
	}
	// A variation must not change the original
	before := *c.High
	if v := c.Vary(3, 6); v.High == c.High || *c.High != before {
		t.Error("variation")
	}
	s, err := onboard.HighScript(nil)
	if err != nil || !strings.Contains(s, "HOP launch is disabled on hardware") {
		t.Error("the program has to refuse real hardware", err)
	}
	cfg, r := highRocket(t)
	n := 0
	for _, f := range AllFaults() {
		if !f.Applies(cfg, r) {
			continue
		}
		n++
		if f.Engine {
			t.Errorf("%s belongs to the throttled engine", f.ID)
		}
		if f.Change != nil {
			v := c.Vary(1, 6)
			f.Change(&v)
		}
	}
	if n != 10 {
		t.Errorf("%d failures", n)
	}
}

// Flies with ArduPilot: HOPLAB_FLY=1 go test ./internal/sim
func TestHighFlight(t *testing.T) {
	if os.Getenv("HOPLAB_FLY") == "" {
		t.Skip("set HOPLAB_FLY=1")
	}
	jobs := []Job{{Flight: &Flight{Case: highFlight(t).Vary(2, 6)}}, {Flight: &Flight{Case: highFlight(t)}}}
	for i := range HighFaults {
		if id := HighFaults[i].ID; id == "arm-stays" || id == "false-speed" {
			f := &Flight{Case: highFlight(t).Vary(1, 6)} // in still air the parachute comes straight down on the tower
			HighFaults[i].Change(&f.Case)
			jobs = append(jobs, Job{Flight: f, Fault: &HighFaults[i]})
		}
	}
	RunAll(context.Background(), jobs, 0, func(i int, r Result) {
		// The igniter output must not stay on, whether the motor burns or not
		if r.Outcome != "no-start" && (r.Spark <= 0 || r.Spark > 1.7) {
			t.Errorf("flight %d: igniter output on for %.2f s", i, r.Spark)
		}
		t.Logf("%s %s apogee %.0f m, touchdown %.2f m/s, %.1f m away, %+v", r.Outcome, r.Error, r.Apogee, r.Touchdown, r.Distance, r.Satellite)
		if !jobs[i].Fault.Passed(r) || r.Apogee < 700 || r.Satellite == nil || !r.Satellite.Out || r.Satellite.Speed > 9 {
			t.Errorf("flight %d: %s", i, r.Outcome)
		}
	})
}
