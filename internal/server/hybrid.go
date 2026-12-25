// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"encoding/json"
	"net/http"
	"runtime"
	"sync"
	"time"

	"github.com/JonathanHuettmann/hoplab/internal/hybrid"
	"github.com/JonathanHuettmann/hoplab/internal/rocket"
	"github.com/JonathanHuettmann/hoplab/internal/sim"
	"github.com/JonathanHuettmann/hoplab/parts"
)

// The experiment with a throttled, steerable engine. It is apart from the projects: nothing of it can be built from here.
func (s *Server) hybridRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/engine", func(w http.ResponseWriter, r *http.Request) {
		spec := hybrid.Standard()
		curve := [][3]float64{} // valve in %, thrust in N, flow in g/s
		for x := 0; x <= 100; x += 5 {
			f, flow := spec.Steady(float64(x) / 100)
			curve = append(curve, [3]float64{float64(x), f, flow * 1000})
		}
		reply(w, map[string]any{"engine": spec, "curve": curve})
	})
	// Answers with one line of JSON per flight as soon as it is over
	mux.HandleFunc("POST /api/engine/fly", func(w http.ResponseWriter, r *http.Request) {
		var q struct {
			sim.HybridSetup
			Flights int     `json:"flights"`
			Wind    float64 `json:"wind"`
			Fault   string  `json:"fault"`
		}
		if !read(w, r, &q) {
			return
		}
		ctx := r.Context()
		if _, err := sim.Simulator(ctx); err != nil {
			problem(w, 503, err)
			return
		}
		done, ok := s.turn(ctx)
		if !ok {
			return
		}
		defer done()
		var fault *sim.Fault
		for i := range sim.HybridFaults {
			if sim.HybridFaults[i].ID == q.Fault {
				fault = &sim.HybridFaults[i]
			}
		}
		list, _ := parts.Load("")
		base := sim.NewHybrid(hybrid.Standard(), q.HybridSetup, *parts.Kit(list, rocket.Config{}).Legs)
		seed := uint64(time.Now().UnixNano()%1e6) + 1
		var jobs []sim.Job
		for i := range min(30, max(1, q.Flights)) {
			c := base.VaryHybrid(seed+uint64(i), min(10, max(0, q.Wind)))
			if fault != nil {
				fault.Change(&c)
			}
			jobs = append(jobs, sim.Job{Flight: &sim.Flight{Case: c}, Fault: fault})
		}
		w.Header().Set("Content-Type", "application/x-ndjson")
		w.Header().Set("Cache-Control", "no-store")
		var mu sync.Mutex
		s.mu.Lock()
		workers := max(1, runtime.NumCPU()-1-s.simulating(nil))
		s.mu.Unlock()
		sim.RunAll(ctx, jobs, workers, func(i int, res sim.Result) {
			mu.Lock()
			defer mu.Unlock()
			line := map[string]any{"flight": i, "result": res, "passed": fault.Passed(res)}
			if i == 0 {
				line["trace"] = jobs[i].Flight.Trace
			}
			json.NewEncoder(w).Encode(line)
			http.NewResponseController(w).Flush()
		})
	})
}
