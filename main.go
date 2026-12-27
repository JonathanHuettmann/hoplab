// SPDX-License-Identifier: GPL-3.0-or-later

// HopLab: build, wire, check and fly a self-landing model rocket.
package main

import (
	"bytes"
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io/fs"
	"math"
	"math/rand/v2"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"runtime"
	"sort"
	"strings"
	"syscall"
	"time"

	"github.com/JonathanHuettmann/hoplab/internal/link"
	"github.com/JonathanHuettmann/hoplab/internal/rocket"
	"github.com/JonathanHuettmann/hoplab/internal/server"
	"github.com/JonathanHuettmann/hoplab/internal/sim"
	"github.com/JonathanHuettmann/hoplab/internal/wiring"
	"github.com/JonathanHuettmann/hoplab/parts"
	"github.com/JonathanHuettmann/hoplab/web"
	"go.bug.st/serial"
)

var version = "dev"

//go:embed LICENSE
var licence string

//go:embed THIRD-PARTY.txt
var thirdParty string

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if len(os.Args) > 1 && os.Args[1] == "sim" {
		os.Exit(simulate(ctx, os.Args[2:]))
	}
	if len(os.Args) > 1 && os.Args[1] == "part" {
		os.Exit(checkParts(os.Args[2:]))
	}
	if len(os.Args) > 1 && os.Args[1] == "esp32" {
		os.Exit(pretend(ctx, os.Args[2:]))
	}
	if len(os.Args) > 1 && os.Args[1] == "wind" {
		os.Exit(breeze(ctx, os.Args[2:]))
	}
	if len(os.Args) > 1 && os.Args[1] == "hybrid" {
		os.Exit(hop(ctx, os.Args[2:]))
	}
	if len(os.Args) > 1 && os.Args[1] == "blueprint" {
		os.Exit(blueprint(ctx, os.Args[2:]))
	}
	if len(os.Args) > 1 && os.Args[1] == "sensors" {
		os.Exit(sensors(ctx, os.Args[2:]))
	}
	port := flag.Int("port", 8711, "port of the control centre")
	lan := flag.Bool("lan", false, "let other computers in the local network use this HopLab, with a team code")
	code := flag.String("code", "", "use this team code from now on, \"none\" lets everybody in")
	quiet := flag.Bool("no-browser", false, "do not open the browser")
	verbose := flag.Bool("verbose", false, "write down what happens: pages, requests, events and what the rockets send")
	show := flag.Bool("version", false, "print the version")
	terms := flag.Bool("licence", false, "print the licences of HopLab and of everything inside it")
	flag.Usage = func() {
		fmt.Fprintln(flag.CommandLine.Output(), "hoplab         open the control centre\nhoplab sim -h  fly test series on the command line\nhoplab hybrid  experiment: hops with a throttled engine, simulated\nhoplab part X  check a part folder, .zip or .eng file\nhoplab esp32   pretend to be a rocket with Wi-Fi, to test the connection\nhoplab wind    pretend to be a wind sensor\nhoplab sensors show and record the values of a sensor board on USB\nhoplab blueprint  check and try out payload blueprints (XML), with a guide for agents")
		flag.PrintDefaults()
	}
	flag.Parse()
	if *show {
		fmt.Println("hoplab", version)
		return
	}
	if *terms {
		fmt.Println(licence + "\n" + thirdParty)
		return
	}
	if err := serve(ctx, *port, *lan, *code, !*quiet, *verbose); err != nil {
		fmt.Fprintln(os.Stderr, "hoplab:", err)
		os.Exit(1)
	}
}

func serve(ctx context.Context, port int, lan bool, code string, browser, verbose bool) error {
	ui, err := fs.Sub(web.Dist, "dist")
	if err != nil {
		return err
	}
	network, host := "tcp", "127.0.0.1"
	if lan {
		network, host = "tcp4", "0.0.0.0"
	}
	l, err := net.Listen(network, fmt.Sprintf("%s:%d", host, port))
	if err != nil {
		return err
	}
	url := "http://localhost:" + fmt.Sprint(port)
	fmt.Println("HopLab", version, "-", url, "- Ctrl+C to quit")
	s := server.New(ctx, version)
	if verbose {
		s.Verbose = &server.Verbose{Out: os.Stdout}
	}
	if s.LAN, s.Port = lan, port; lan {
		if code != "none" {
			if s.Team, err = server.LoadTeam(server.Settings(), code); err != nil {
				return err
			}
			fmt.Println("Team code for other computers:", s.Team.Code)
		} else {
			fmt.Println("Everybody in the local network can use this HopLab, without a code.")
		}
		for _, a := range server.Addresses(port) {
			fmt.Println(" ", a)
		}
	}
	srv := &http.Server{Handler: s.Handler(ui), ReadHeaderTimeout: 10 * time.Second}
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
	stages := fs.Int("stages", 1, "2: a second pair of motors fires after the first, needs -count 2")
	fins := fs.Bool("fins", true, "tail fins")
	large := fs.Bool("large-fins", false, "larger tail fins for strong motors")
	flaps := fs.Bool("flaps", false, "moving flaps on the large tail fins")
	tall := fs.Bool("tall-bay", false, "taller payload bay for a can satellite, up to 350 g")
	assist := fs.Float64("assist", 1.3, "propeller thrust while climbing, multiple of the weight")
	engine := fs.String("engine", "", "experiment: hybrid-80n flies on the throttled engine, without solid motors and propellers")
	hover := fs.Float64("hover", 0, "only hover on a tether at this height in m, for 20 s and without solid motors")
	high := fs.Bool("high", false, "the kilometre rocket: large motor, lets a satellite of -payload grams out at the top")
	hop := fs.Float64("hop", rocket.StandardHop, "height of the hop in m, only with -engine")
	speed := fs.Float64("speed", rocket.StandardSpeed, "climb and descent speed in m/s, only with -engine")
	battery := fs.String("battery", rocket.StandardBattery, "id of the battery")
	drive := fs.String("drive", rocket.StandardDrive, "id of the propeller drive")
	legs := fs.String("legs", rocket.StandardLegs, "id of the landing legs")
	payload := fs.Float64("payload", 100, "payload in g")
	faults := fs.Bool("faults", false, "fly every failure case, n times each")
	only := fs.String("fault", "", "fly only this failure case")
	workers := fs.Int("j", 0, "parallel flights")
	asJSON := fs.Bool("json", false, "print every result as JSON")
	fs.Parse(args)
	set := map[string]bool{}
	fs.Visit(func(f *flag.Flag) { set[f.Name] = true })
	if *high { // other parts than the standard rocket
		for name, part := range map[string]string{"motor": rocket.HighMotor, "battery": rocket.HighBattery, "drive": rocket.HighDrive, "legs": rocket.HighLegs, "payload": "330"} {
			if !set[name] {
				fs.Set(name, part)
			}
		}
	}
	if *n < 1 {
		fmt.Fprintln(os.Stderr, "hoplab sim: -n must be at least 1")
		return 2
	}

	cfg := rocket.Config{Motor: *motor, Count: *count, Stages: *stages, Fins: *fins, Large: *large || *flaps, Flaps: *flaps, Assist: *assist, Battery: *battery, Drive: *drive, Legs: *legs, Tall: *tall, Engine: *engine, Hop: *hop, Speed: *speed}
	list, _ := parts.Load(parts.Dir())
	kit := parts.Kit(list, cfg)
	for id, missing := range map[*string]bool{motor: kit.Motor == nil, battery: kit.Battery == nil, drive: kit.Drive == nil, legs: kit.Legs == nil} {
		if missing {
			fmt.Fprintf(os.Stderr, "unknown part %q\n", *id)
			return 2
		}
	}
	height, load := 0., []rocket.Load{}
	if *high {
		cfg.Airframe, height = rocket.High, 115
	} else {
		height, _ = cfg.Bay()
	}
	if *payload > 0 {
		load = append(load, rocket.Load{Mass: *payload, Height: height, Satellite: *high})
	}
	rep := rocket.Compute(cfg, kit, load)
	for _, i := range rep.Issues {
		if i.Level == "error" {
			fmt.Fprintln(os.Stderr, "problem:", i.Text.EN)
		}
	}
	base := sim.NewCase(cfg, rep)
	if *hover > 0 {
		if !sim.CanHover(rep) {
			fmt.Fprintln(os.Stderr, "hoplab: only the standard rocket can hover on a tether")
			return 1
		}
		base = base.Tethered(rep, *hover, 20)
	}
	cases := []*sim.Fault{nil}
	if *only != "" {
		*faults = true
	}
	if *faults {
		cases = nil
		all := sim.AllFaults()
		var names []string
		for i := range all {
			if !all[i].Applies(cfg, rep) || *hover != 0 && !all[i].Hover {
				continue
			}
			names = append(names, all[i].ID)
			if *only == "" || *only == all[i].ID {
				cases = append(cases, &all[i])
			}
		}
		if len(cases) == 0 {
			fmt.Fprintf(os.Stderr, "hoplab sim: no failure %q for this rocket. Possible: %s\n", *only, strings.Join(names, ", "))
			return 2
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
			if cfg.Engine != "" || *high {
				fl.Values = nil
			}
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
		if *hover > 0 {
			of := func(g func(sim.Hover) float64) func(sim.Result) float64 {
				return func(r sim.Result) float64 {
					if r.Hover == nil {
						return 0
					}
					return g(*r.Hover)
				}
			}
			stat("at height", of(func(h sim.Hover) float64 { return h.Time }))
			stat("drift", of(func(h sim.Hover) float64 { return h.Drift }))
			stat("cord tight", of(func(h sim.Hover) float64 { return h.Taut }))
		}
		if h := rep.High; h != nil && h.Satellite > 0 {
			of := func(g func(sim.Satellite) float64) func(sim.Result) float64 {
				return func(r sim.Result) float64 {
					if r.Satellite == nil {
						return 0
					}
					return g(*r.Satellite)
				}
			}
			fmt.Println("satellite")
			stat("out at", of(func(s sim.Satellite) float64 { return s.Height }))
			stat("touchdown", of(func(s sim.Satellite) float64 { return s.Speed }))
			stat("distance", of(func(s sim.Satellite) float64 { return s.Distance }))
			stat("closest", of(func(s sim.Satellite) float64 { return s.Closest }))
		}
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

// pretend flies simulated rockets and sends their data over the network like an ESP32 on a real rocket.
func pretend(ctx context.Context, args []string) int {
	fs := flag.NewFlagSet("hoplab esp32", flag.ExitOnError)
	port := fs.Int("port", link.WiFiPort, "UDP port")
	loss := fs.Float64("loss", 0, "packets that get lost, in %")
	n := fs.Int("n", 0, "number of flights, 0 repeats until Ctrl+C")
	device := fs.String("serial", "", "send to a real ESP32 on this serial port instead, for example /dev/ttyACM0")
	baud := fs.Int("baud", 115200, "speed of the serial port")
	to := fs.String("to", "", "also send to a ground station that listens at this address, for example 127.0.0.1:14550 (then choose another -port)")
	fs.Parse(args)
	var ips []net.IP
	list, _ := net.InterfaceAddrs()
	if *device != "" {
		list = nil
	}
	for _, a := range list {
		if n, ok := a.(*net.IPNet); ok && n.IP.To4() != nil {
			ips = append(ips, n.IP)
		}
	}
	b, err := link.NewBridge(*port, ips...)
	if err != nil {
		fmt.Fprintln(os.Stderr, "hoplab:", err)
		return 1
	}
	defer b.Close()
	b.Loss = *loss / 100
	if *to != "" {
		if err := b.Send(*to); err != nil {
			fmt.Fprintln(os.Stderr, "hoplab:", err)
			return 1
		}
	}
	if *device != "" {
		w, err := serial.Open(*device, &serial.Mode{BaudRate: *baud})
		if err != nil {
			fmt.Fprintln(os.Stderr, "hoplab:", err)
			return 1
		}
		defer w.Close()
		go func() {
			var closed *serial.PortError
			if err := b.Wire(w, *baud); err != nil && !(errors.As(err, &closed) && closed.Code() == serial.PortClosed) {
				fmt.Fprintln(os.Stderr, "hoplab: serial port:", err)
			}
		}()
		fmt.Printf("Pretending to be the flight controller of a rocket on %s at %d baud.\n", *device, *baud)
	} else {
		fmt.Println("Pretending to be a rocket with an ESP32. In HopLab open Fly, \"Connect a real rocket\", and enter one of these addresses:")
	}
	for _, ip := range ips {
		if *port == link.WiFiPort {
			fmt.Println(" ", ip)
		} else {
			fmt.Printf("  %s:%d\n", ip, *port)
		}
	}
	all, _ := parts.Load("")
	air := parts.Find(all, parts.Payload, "air")
	cfg := rocket.Config{Motor: "d9", Count: 1, Fins: true, Assist: 1.3}
	base := sim.NewCase(cfg, rocket.Compute(cfg, parts.Kit(all, cfg), []rocket.Load{{Name: air.Name, Mass: air.Mass, Height: air.Height}}))
	prog := wiring.Compile(wiring.Graph{}, []wiring.Placed{{UID: "m1", Module: "air"}}, all, 4, true)
	for i := 1; (*n == 0 || i <= *n) && ctx.Err() == nil; i++ {
		f := &sim.Flight{Case: base.Vary(uint64(i), 5), Values: map[string]float64{"ASSIST": cfg.Assist}, Scripts: map[string]string{"payload.lua": prog.Lua}, Auto: true}
		if err := f.Reserve(); err != nil {
			fmt.Fprintln(os.Stderr, "hoplab:", err)
			return 1
		}
		flying, stop := context.WithCancel(ctx)
		go b.Serve(flying, fmt.Sprintf("127.0.0.1:%d", f.TelemetryPort()), func(m []byte) {
			if bytes.Contains(m, []byte("HOP READY")) {
				f.Realtime.Store(true) // start-up runs faster than real time
			}
		})
		r := f.Run(ctx)
		stop()
		if ctx.Err() != nil {
			break
		}
		fmt.Printf("flight %d: %s %s, receivers: %v\n", i, r.Outcome, r.Error, b.Clients())
		select {
		case <-ctx.Done():
		case <-time.After(3 * time.Second):
		}
	}
	return 0
}

// breeze pretends to be a wind sensor in the network, see docs/wind-sensor.md.
func breeze(ctx context.Context, args []string) int {
	fs := flag.NewFlagSet("hoplab wind", flag.ExitOnError)
	port := fs.Int("port", 8712, "port of the sensor")
	speed := fs.Float64("speed", 2.5, "mean wind at the ground in m/s")
	from := fs.Float64("from", 270, "direction the wind comes from in degrees")
	fs.Parse(args)
	start := time.Now()
	h := http.NewServeMux()
	h.HandleFunc("GET /wind", func(w http.ResponseWriter, r *http.Request) {
		t := time.Since(start).Seconds()
		v := *speed * (1 + .2*math.Sin(t/3.1) + .12*math.Sin(t/1.3) + .05*rand.NormFloat64())
		fmt.Fprintf(w, "wind=%.2f dir=%.0f\n", max(0, v), math.Mod(*from+12*math.Sin(t/7)+360, 360))
	})
	l, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", *port))
	if err != nil {
		fmt.Fprintln(os.Stderr, "hoplab:", err)
		return 1
	}
	fmt.Printf("Pretending to be a wind sensor. In HopLab open Fly, \"Connect a wind sensor\", and enter 127.0.0.1:%d\n", *port)
	s := &http.Server{Handler: h, ReadHeaderTimeout: 5 * time.Second}
	context.AfterFunc(ctx, func() { s.Close() })
	s.Serve(l)
	return 0
}
