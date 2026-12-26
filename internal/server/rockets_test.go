// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"bytes"
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"testing"

	"github.com/JonathanHuettmann/hoplab/internal/sim"
	"github.com/JonathanHuettmann/hoplab/rockets"
)

// Every ready-made rocket is complete and allowed to fly.
func TestReadyMade(t *testing.T) {
	list, err := rockets.All()
	if err != nil || len(list) < 5 {
		t.Fatal(len(list), err)
	}
	for _, r := range list {
		p := parse(r.Project)
		_, prog, rep, issues := p.flight()
		if r.Name.DE == "" || r.Name.EN == "" || r.About.DE == "" || r.About.EN == "" || r.License != "CC0-1.0" || len(r.Purpose) == 0 {
			t.Error(r.ID, "is incomplete")
		}
		for _, u := range r.Purpose {
			if !slices.Contains(rockets.Purposes, u) {
				t.Error(r.ID, "unknown purpose", u)
			}
		}
		for _, i := range issues {
			if i.Level == "error" {
				t.Errorf("%s: %s", r.ID, i.Text.EN)
			}
		}
		if !prog.OK() {
			t.Error(r.ID, "wiring")
		}
		if r.Tested == nil || r.Tested.Flights < 40 || r.Tested.Landed*100 < r.Tested.Flights*90 {
			t.Error(r.ID, "is not flown often enough or lands too rarely", r.Tested)
		} else if h := r.Tested.Height[1]; rep.Apogee < .7*h || rep.Apogee > 1.4*h {
			t.Errorf("%s: calculated for %.0f m, but flew to %.0f m", r.ID, rep.Apogee, h)
		}
	}
}

// Flies the ready-made rockets and writes the results into their files:
// HOPLAB_ROCKETS=40 go test -timeout 0 -run TestFlyReadyMade ./internal/server
func TestFlyReadyMade(t *testing.T) {
	n, _ := strconv.Atoi(os.Getenv("HOPLAB_ROCKETS"))
	if n == 0 {
		t.Skip("set HOPLAB_ROCKETS to the number of flights")
	}
	list, _ := rockets.All()
	for _, r := range list {
		if only := os.Getenv("HOPLAB_ONLY"); only != "" && only != r.ID {
			continue
		}
		p := parse(r.Project)
		base, _, _, issues := p.flight()
		if blocked(issues) {
			t.Error(r.ID, issues)
			continue
		}
		const wind = 4.
		var jobs []sim.Job
		for i := range n {
			jobs = append(jobs, sim.Job{Flight: &sim.Flight{Case: base.Case.Vary(uint64(i+1), wind), Values: base.Values, Scripts: base.Scripts}})
		}
		var heights []float64
		out := &rockets.Tested{Flights: n, Wind: wind}
		ends := map[string]int{}
		sim.RunAll(context.Background(), jobs, 0, func(_ int, x sim.Result) {
			ends[x.Outcome]++
			if x.Outcome == "landed" {
				out.Landed++
			}
			heights = append(heights, x.Apogee)
		})
		slices.Sort(heights)
		for i, h := range []float64{heights[0], heights[n/2], heights[n-1]} {
			out.Height[i] = float64(int(h + .5))
		}
		t.Log(r.ID, ends, out.Height)
		r.Tested = out
		var b bytes.Buffer
		e := json.NewEncoder(&b)
		e.SetEscapeHTML(false)
		e.SetIndent("", "  ")
		e.Encode(r)
		if err := os.WriteFile(filepath.Join("..", "..", "rockets", r.ID+".json"), b.Bytes(), 0o644); err != nil {
			t.Fatal(err)
		}
	}
}
