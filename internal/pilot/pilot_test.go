// SPDX-License-Identifier: GPL-3.0-or-later

package pilot_test

import (
	"context"
	"testing"

	"github.com/JonathanHuettmann/hoplab/internal/pilot"
	"github.com/JonathanHuettmann/hoplab/internal/rocket"
	"github.com/JonathanHuettmann/hoplab/internal/sim"
	"github.com/JonathanHuettmann/hoplab/parts"
)

func TestFly(t *testing.T) {
	sim.Pilot = pilot.Run
	defer func() { sim.Pilot = nil }()
	list, _ := parts.Load("")
	c := rocket.Config{Motor: "d9", Count: 1, Fins: true, Assist: 1.3}
	base := sim.NewCase(c, rocket.Compute(c, parts.Kit(list, c), []rocket.Load{{Mass: 100, Height: 85}}))
	var jobs []sim.Job
	for i := range 10 {
		jobs = append(jobs, sim.Job{Flight: &sim.Flight{Case: base.Vary(uint64(i+1), 4), Values: map[string]float64{"ASSIST": 1.3}}})
	}
	ok := 0
	sim.RunAll(context.Background(), jobs, 0, func(i int, r sim.Result) {
		if r.OK {
			ok++
		}
		t.Logf("%2d %-10s apogee %.1f touchdown %.2f sideways %.2f distance %.2f tilt %.0f %v %s", r.Seed, r.Outcome, r.Apogee, r.Touchdown, r.Sideways, r.Distance, r.MaxTilt, r.Phases, r.Error)
	})
	if ok < 9 {
		t.Errorf("%d of 10 landed", ok)
	}
}
