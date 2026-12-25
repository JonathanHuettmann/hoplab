// SPDX-License-Identifier: GPL-3.0-or-later

package main

import (
	"context"
	"encoding/csv"
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"sort"
	"strconv"

	"github.com/JonathanHuettmann/hoplab/internal/hybrid"
	"github.com/JonathanHuettmann/hoplab/internal/rocket"
	"github.com/JonathanHuettmann/hoplab/internal/sim"
	"github.com/JonathanHuettmann/hoplab/parts"
)

// hop flies the experiment with a throttled, steerable hybrid engine, see engines/hybrid-80n.
func hop(ctx context.Context, args []string) int {
	fs := flag.NewFlagSet("hoplab hybrid", flag.ExitOnError)
	n := fs.Int("n", 1, "number of flights; 1 flies in ideal conditions")
	from := fs.Uint64("from", 1, "first random seed")
	wind := fs.Float64("wind", 4, "strongest mean wind in m/s")
	file := fs.String("engine", "", "engine.json of your own engine, see engines/README.md")
	height := fs.Float64("height", 50, "height of the hop in m")
	speed := fs.Float64("speed", 8, "climb and descent speed in m/s")
	lag := fs.Float64("lag", 0, "time constant of the valve in s, 0 takes it from the engine")
	cold := fs.Float64("tank", 99, "temperature of the tank in °C, 99 takes it from the engine")
	ballast := fs.Float64("ballast", 0, "additional mass in kg")
	legs := fs.String("legs", rocket.StandardLegs, "id of the landing legs, for example legs-folding")
	faults := fs.Bool("faults", false, "fly the failures of the engine, n times each")
	seeded := fs.Bool("vary", false, "vary a single flight too")
	workers := fs.Int("j", 0, "parallel flights")
	asJSON := fs.Bool("json", false, "print every result as JSON")
	table := fs.String("csv", "", "write the first flight to this file")
	fs.Parse(args)
	spec := hybrid.Standard()
	if *file != "" {
		data, err := os.ReadFile(*file)
		if err == nil {
			spec, err = hybrid.Read(data)
		}
		if err != nil {
			fmt.Fprintln(os.Stderr, "hoplab:", err)
			return 2
		}
	}
	set := sim.HybridSetup{Hop: *height, Speed: *speed, Lag: spec.Valve.Lag, Temperature: spec.Tank.Temperature, Ballast: *ballast}
	if *lag > 0 {
		set.Lag = *lag
	}
	if *cold < 50 {
		set.Temperature = *cold
	}
	list, _ := parts.Load("")
	kit := parts.Kit(list, rocket.Config{Legs: *legs})
	if kit.Legs == nil || *n < 1 {
		fmt.Fprintln(os.Stderr, "hoplab hybrid: unknown legs, or -n below 1")
		return 2
	}
	base := sim.NewHybrid(spec, set, *kit.Legs)
	cases := []*sim.Fault{nil}
	if *faults {
		cases = nil
		for i := range sim.HybridFaults {
			if !sim.HybridFaults[i].Folding || kit.Legs.Folds > 0 {
				cases = append(cases, &sim.HybridFaults[i])
			}
		}
	}
	var jobs []sim.Job
	for _, f := range cases {
		for i := range *n {
			c := base
			if *n > 1 || *faults || *seeded {
				c = c.Vary(*from+uint64(i), *wind)
			}
			if f != nil {
				f.Change(&c)
			}
			jobs = append(jobs, sim.Job{Flight: &sim.Flight{Case: c}, Fault: f})
		}
	}
	fmt.Fprintf(os.Stderr, "Experiment, simulated: %s, %.2f kg at lift-off\n", spec.Name, base.Mass)
	res, good := make([]sim.Result, len(jobs)), 0
	sim.RunAll(ctx, jobs, *workers, func(i int, r sim.Result) {
		res[i] = r
		ok := jobs[i].Fault.Passed(r)
		if ok {
			good++
		}
		if *asJSON {
			d, _ := json.Marshal(r)
			fmt.Println(string(d))
		} else if !ok {
			fmt.Printf("seed %d: %s %s wind %.1f, apogee %.1f, touchdown %.1f, tilt %.0f, %v\n", r.Seed, r.Outcome, r.Error, r.Wind, r.Apogee, r.Touchdown, r.MaxTilt, r.Phases)
		}
	})
	if *table != "" {
		if err := writeTrace(*table, jobs[0].Flight.Trace); err != nil {
			fmt.Fprintln(os.Stderr, "hoplab:", err)
		}
	}
	for k, f := range cases {
		part, ok, got := res[k**n:(k+1)**n], 0, map[string]int{}
		for _, r := range part {
			got[r.Outcome]++
			if f.Passed(r) {
				ok++
			}
		}
		if f != nil {
			fmt.Printf("%-12s %3d of %d as expected %v\n", f.ID, ok, *n, got)
			continue
		}
		fmt.Printf("%d of %d landed %v\n", ok, *n, got)
		stat := func(name string, f func(sim.Result) float64) {
			v := make([]float64, len(part))
			for i, r := range part {
				v[i] = f(r)
			}
			sort.Float64s(v)
			fmt.Printf("  %-22s min %6.2f  median %6.2f  max %6.2f\n", name, v[0], v[len(v)/2], v[len(v)-1])
		}
		e := func(r sim.Result) sim.EngineResult {
			if r.Engine == nil {
				return sim.EngineResult{}
			}
			return *r.Engine
		}
		stat("height m", func(r sim.Result) float64 { return r.Apogee })
		stat("touchdown m/s", func(r sim.Result) float64 { return r.Touchdown })
		stat("distance m", func(r sim.Result) float64 { return r.Distance })
		stat("tilt deg", func(r sim.Result) float64 { return r.MaxTilt })
		stat("time s", func(r sim.Result) float64 { return r.Time })
		stat("least thrust N", func(r sim.Result) float64 { return e(r).Least })
		stat("most thrust N", func(r sim.Result) float64 { return e(r).Most })
		stat("nitrous oxide left g", func(r sim.Result) float64 { return e(r).Left })
		stat("tank at the end bar", func(r sim.Result) float64 { return e(r).Pressure })
		stat("injector drop / chamber", func(r sim.Result) float64 { return e(r).Drop })
	}
	if float64(good) < .95*float64(len(jobs)) {
		return 1
	}
	return 0
}

func writeTrace(name string, points []sim.Point) error {
	f, err := os.Create(name)
	if err != nil {
		return err
	}
	defer f.Close()
	w := csv.NewWriter(f)
	w.Write([]string{"t_s", "height_m", "climb_m_s", "engine_N", "nozzle_deg", "valve_percent", "tank_bar", "chamber_bar", "tilt_deg"})
	for _, p := range points {
		row := []string{}
		for _, v := range []float64{p.T, p.Height, p.Climb, p.Thrust, p.Swing, p.Valve, p.Tank, p.Chamber, p.Tilt} {
			row = append(row, strconv.FormatFloat(v, 'f', 2, 64))
		}
		w.Write(row)
	}
	w.Flush()
	return w.Error()
}
