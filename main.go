// SPDX-License-Identifier: GPL-3.0-or-later

// HopLab: build, wire, check and fly a self-landing model rocket.
package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"io/fs"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"runtime"
	"sort"
	"syscall"
	"time"

	"github.com/mainlydesign/hoplab/internal/rocket"
	"github.com/mainlydesign/hoplab/internal/server"
	"github.com/mainlydesign/hoplab/internal/sim"
	"github.com/mainlydesign/hoplab/parts"
	"github.com/mainlydesign/hoplab/web"
)

var version = "dev"

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if len(os.Args) > 1 && os.Args[1] == "sim" {
		os.Exit(simulate(ctx, os.Args[2:]))
	}
	if len(os.Args) > 1 && os.Args[1] == "part" {
		os.Exit(checkParts(os.Args[2:]))
	}
	port := flag.Int("port", 8711, "port of the control centre")
	quiet := flag.Bool("no-browser", false, "do not open the browser")
	show := flag.Bool("version", false, "print the version")
	flag.Usage = func() {
		fmt.Fprintln(flag.CommandLine.Output(), "hoplab         open the control centre\nhoplab sim -h  fly test series on the command line\nhoplab part X  check a part folder, .zip or .eng file")
		flag.PrintDefaults()
	}
	flag.Parse()
	if *show {
		fmt.Println("hoplab", version)
		return
	}
	if err := serve(ctx, *port, !*quiet); err != nil {
		fmt.Fprintln(os.Stderr, "hoplab:", err)
		os.Exit(1)
	}
}

func serve(ctx context.Context, port int, browser bool) error {
	ui, err := fs.Sub(web.Dist, "dist")
	if err != nil {
		return err
	}
	l, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", port))
	if err != nil {
		return err
	}
	url := "http://localhost:" + fmt.Sprint(port)
	fmt.Println("HopLab", version, "-", url, "- Ctrl+C to quit")
	srv := &http.Server{Handler: server.New(ctx, version).Handler(ui), ReadHeaderTimeout: 10 * time.Second}
	go func() {
		<-ctx.Done()
		c, stop := context.WithTimeout(context.Background(), 2*time.Second)
		defer stop()
		srv.Shutdown(c)
	}()
	if browser {
		name, args := "xdg-open", []string{url}
		switch runtime.GOOS {
		case "darwin":
			name = "open"
		case "windows":
			name, args = "rundll32", []string{"url.dll,FileProtocolHandler", url}
		}
		exec.Command(name, args...).Start()
	}
	if err := srv.Serve(l); err != http.ErrServerClosed {
		return err
	}
	time.Sleep(300 * time.Millisecond) // let simulators stop and clean up
	return nil
}

func simulate(ctx context.Context, args []string) int {
	fs := flag.NewFlagSet("hoplab sim", flag.ExitOnError)
	n := fs.Int("n", 1, "number of flights; 1 flies in ideal conditions")
	from := fs.Uint64("from", 1, "first random seed")
	wind := fs.Float64("wind", 6, "strongest mean wind in m/s")
	motor := fs.String("motor", "d9", "id of the solid motor, for example d9 or e20")
	count := fs.Int("count", 1, "number of solid motors")
	fins := fs.Bool("fins", true, "tail fins")
	assist := fs.Float64("assist", 1.3, "propeller thrust while climbing, multiple of the weight")
	payload := fs.Float64("payload", 100, "payload in g")
	faults := fs.Bool("faults", false, "fly every failure case, n times each")
	only := fs.String("fault", "", "fly only this failure case")
	workers := fs.Int("j", 0, "parallel flights")
	asJSON := fs.Bool("json", false, "print every result as JSON")
	fs.Parse(args)

	cfg := rocket.Config{Motor: *motor, Count: *count, Fins: *fins, Assist: *assist}
	list, _ := parts.Load(parts.Dir())
	solid, ok := parts.Motor(list, *motor)
	if !ok {
		fmt.Fprintf(os.Stderr, "unknown solid motor %q\n", *motor)
		return 2
	}
	rep := rocket.Compute(cfg, &solid, []rocket.Load{{Mass: *payload, Height: 85}})
	base := sim.NewCase(cfg, rep)
	cases := []*sim.Fault{nil}
	if *only != "" {
		*faults = true
	}
	if *faults {
		cases = nil
		for i := range sim.Faults {
			if (sim.Faults[i].ID != "one-dud" || *count > 1) && (*only == "" || *only == sim.Faults[i].ID) {
				cases = append(cases, &sim.Faults[i])
			}
		}
	}
	var jobs []sim.Job
	for _, f := range cases {
		for i := range *n {
			c := base
			if *n > 1 {
				c = c.Vary(*from+uint64(i), *wind)
			}
			fl := &sim.Flight{Case: c, Values: map[string]float64{"ASSIST": *assist}}
			if f != nil {
				if f.Change != nil {
					f.Change(&fl.Case)
				}
				fl.Scripts = f.Script
			}
			jobs = append(jobs, sim.Job{Flight: fl, Fault: f})
		}
	}
	res := make([]sim.Result, len(jobs))
	sim.RunAll(ctx, jobs, *workers, func(i int, r sim.Result) {
		res[i] = r
		if *asJSON {
			d, _ := json.Marshal(r)
			fmt.Println(string(d))
		} else if jobs[i].Fault == nil && !r.OK {
			fmt.Printf("seed %d: %s %s wind %.1f, apogee %.1f, tilt %.0f, %v\n", r.Seed, r.Outcome, r.Error, r.Wind, r.Apogee, r.MaxTilt, r.Phases)
		}
	})
	bad := 0
	if *faults {
		for k, f := range cases {
			got, ok, hits := map[string]int{}, 0, []float64{}
			for _, r := range res[k**n : (k+1)**n] {
				got[r.Outcome]++
				if f.Passed(r) {
					ok++
				}
				hits = append(hits, r.Touchdown)
			}
			bad += *n - ok
			sort.Float64s(hits)
			fmt.Printf("%-14s %3d/%d as expected  %v  touchdown median %.1f, max %.1f m/s\n", f.ID, ok, *n, got, hits[len(hits)/2], hits[len(hits)-1])
		}
	} else {
		ok := 0
		for _, r := range res {
			if r.OK {
				ok++
			}
		}
		bad = len(res) - ok
		fmt.Printf("%d of %d landed\n", ok, len(res))
		stat := func(name string, f func(sim.Result) float64) {
			v := make([]float64, len(res))
			for i, r := range res {
				v[i] = f(r)
			}
			sort.Float64s(v)
			fmt.Printf("  %-10s min %6.2f  median %6.2f  max %6.2f\n", name, v[0], v[len(v)/2], v[len(v)-1])
		}
		stat("apogee", func(r sim.Result) float64 { return r.Apogee })
		stat("speed", func(r sim.Result) float64 { return r.TopSpeed })
		stat("touchdown", func(r sim.Result) float64 { return r.Touchdown })
		stat("distance", func(r sim.Result) float64 { return r.Distance })
		stat("tilt", func(r sim.Result) float64 { return r.MaxTilt })
		stat("time", func(r sim.Result) float64 { return r.Time })
		stat("energy", func(r sim.Result) float64 { return r.Energy })
	}
	if float64(bad) > .05*float64(len(res)) {
		return 1
	}
	return 0
}

// checkParts validates part folders, zip files and .eng files without storing them.
func checkParts(args []string) int {
	if len(args) == 0 {
		fmt.Println("usage: hoplab part <folder, .zip, .eng or part.json> ...")
		return 2
	}
	bad := 0
	for _, a := range args {
		list, err := inspect(a)
		if err != nil {
			fmt.Printf("%s: %v\n", a, err)
			bad = 1
		}
		for _, p := range list {
			fmt.Printf("%s: ok, %s %q, %g g, %g mm\n", a, p.Kind, p.Name.EN, p.Mass, p.Height)
			if p.Motor != nil {
				fmt.Printf("  %.1f Ns in %.2f s, %g g propellant, %g mm wide\n", p.Motor.Impulse(), p.Motor.BurnTime(), p.Motor.Propellant, p.Motor.Diameter)
			}
		}
	}
	return bad
}

func inspect(path string) ([]parts.Part, error) {
	if i, err := os.Stat(path); err != nil {
		return nil, err
	} else if i.IsDir() {
		p, err := parts.Read(os.DirFS(path), ".")
		if err != nil {
			return nil, err
		}
		return []parts.Part{p}, nil
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	dir, err := os.MkdirTemp("", "hoplab-part-")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(dir)
	return parts.Import(dir, path, data)
}
