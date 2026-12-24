// SPDX-License-Identifier: GPL-3.0-or-later

// Package server is the local web server behind the control centre.
package server

import (
	"context"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"net"
	"net/http"
	"net/url"
	"runtime"
	"slices"
	"strconv"
	"sync"
	"time"

	"go.bug.st/serial"

	"github.com/mainlydesign/raketenbausatz/hoplab/internal/link"
	"github.com/mainlydesign/raketenbausatz/hoplab/internal/rocket"
	"github.com/mainlydesign/raketenbausatz/hoplab/internal/sim"
	"github.com/mainlydesign/raketenbausatz/hoplab/internal/wiring"
	"github.com/mainlydesign/raketenbausatz/hoplab/modules"
)

// Project is everything a team sets up. The browser stores it and sends it along.
type Project struct {
	Name    string          `json:"name"`
	Rocket  rocket.Config   `json:"rocket"`
	Payload []wiring.Placed `json:"payload"`
	Wiring  wiring.Graph    `json:"wiring"`
}

type Server struct {
	Version string
	ctx     context.Context
	mu      sync.Mutex
	session *session
	check   *check
}

func New(ctx context.Context, version string) *Server { return &Server{Version: version, ctx: ctx} }

// check is a series of test flights.
type check struct {
	cancel context.CancelFunc
	mu     sync.Mutex
	st     CheckStatus
}

type CheckFlight struct {
	Fault  string      `json:"fault"` // empty for a normal flight
	Name   rocket.Text `json:"name"`
	Done   bool        `json:"done"`
	Passed bool        `json:"passed"`
	Result *sim.Result `json:"result"`
}

type CheckStatus struct {
	Running bool           `json:"running"`
	Flights []CheckFlight  `json:"flights"`
	Issues  []rocket.Issue `json:"issues"`
	Verdict string         `json:"verdict"` // passed, failed, stopped
	Error   string         `json:"error"`
}

func (c *check) status() CheckStatus {
	c.mu.Lock()
	defer c.mu.Unlock()
	s := c.st
	s.Flights = slices.Clone(c.st.Flights)
	return s
}

// plan resolves modules and computes report and payload program.
func (p *Project) plan(simulated bool) (rocket.Report, wiring.Program) {
	mods, _ := modules.Load(modules.Dir())
	var loads []rocket.Load
	for _, pl := range p.Payload {
		for _, m := range mods {
			if m.ID == pl.Module {
				loads = append(loads, rocket.Load{Name: m.Name, Mass: m.Mass, Height: m.Height})
			}
		}
	}
	return rocket.Compute(p.Rocket, loads), wiring.Compile(p.Wiring, p.Payload, mods, simulated)
}

func (p *Project) flight() (*sim.Flight, wiring.Program, []rocket.Issue) {
	r, prog := p.plan(true)
	issues := append(slices.Clone(r.Issues), prog.Issues...)
	return &sim.Flight{Case: sim.NewCase(p.Rocket, r), Values: map[string]float64{"ASSIST": p.Rocket.Assist}, Scripts: map[string]string{"payload.lua": prog.Lua}}, prog, issues
}

func blocked(issues []rocket.Issue) bool {
	return slices.ContainsFunc(issues, func(i rocket.Issue) bool { return i.Level == "error" })
}

func (s *Server) Handler(ui fs.FS) http.Handler {
	mux := http.NewServeMux()
	mux.Handle("GET /", http.FileServerFS(ui))
	mux.HandleFunc("GET /api/info", func(w http.ResponseWriter, r *http.Request) {
		mods, problems := modules.Load(modules.Dir())
		simulator := (runtime.GOOS == "linux" && runtime.GOARCH == "amd64") || sim.HasOverride()
		reply(w, map[string]any{"version": s.Version, "system": runtime.GOOS + "/" + runtime.GOARCH, "simulator": simulator, "motors": rocket.Motors,
			"modules": mods, "moduleProblems": problems, "moduleDir": modules.Dir(), "faults": sim.Faults, "bay": map[string]float64{"height": rocket.BayHeight, "mass": rocket.BayMass}})
	})
	mux.HandleFunc("POST /api/plan", func(w http.ResponseWriter, r *http.Request) {
		var p Project
		if read(w, r, &p) {
			rep, prog := p.plan(r.URL.Query().Get("for") != "rocket")
			reply(w, map[string]any{"report": rep, "program": prog})
		}
	})
	mux.HandleFunc("POST /api/check/start", s.startCheck)
	mux.HandleFunc("POST /api/check/stop", func(w http.ResponseWriter, r *http.Request) {
		s.mu.Lock()
		defer s.mu.Unlock()
		if s.check != nil {
			s.check.cancel()
		}
		reply(w, true)
	})
	mux.HandleFunc("POST /api/sim/start", s.startSim)
	mux.HandleFunc("GET /api/ports", func(w http.ResponseWriter, r *http.Request) {
		p, err := serial.GetPortsList()
		if err != nil || p == nil {
			p = []string{}
		}
		reply(w, p)
	})
	mux.HandleFunc("POST /api/usb/connect", s.connect)
	mux.HandleFunc("POST /api/session/{do}", s.sessionCommand)
	mux.HandleFunc("GET /api/session/log", s.log)
	mux.HandleFunc("GET /api/session/log.csv", s.logCSV)
	mux.HandleFunc("GET /api/session/payload.csv", func(w http.ResponseWriter, r *http.Request) {
		if c := s.current(); c != nil {
			if st := c.status(); st.Result != nil && st.Result.Record != "" {
				download(w, "payload.csv")
				w.Write([]byte(st.Result.Record))
				return
			}
		}
		problem(w, 404, errors.New("no recording"))
	})
	mux.HandleFunc("GET /api/stream", s.stream)
	return guard(mux)
}

// guard keeps other websites away from the control centre: only local host names, and changes only with our own header,
// which browsers do not send across sites without permission.
func guard(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		host, _, err := net.SplitHostPort(r.Host)
		if err != nil {
			host = r.Host
		}
		if ip := net.ParseIP(host); host != "localhost" && (ip == nil || !ip.IsLoopback()) {
			problem(w, 403, errors.New("open HopLab through localhost"))
			return
		}
		if o := r.Header.Get("Origin"); o != "" {
			if u, err := url.Parse(o); err != nil || u.Host != r.Host {
				problem(w, 403, errors.New("foreign origin"))
				return
			}
		}
		if r.Method != "GET" && r.Method != "HEAD" && r.Header.Get("X-HopLab") != "1" {
			problem(w, 403, errors.New("missing header"))
			return
		}
		h := w.Header()
		h.Set("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'")
		h.Set("X-Content-Type-Options", "nosniff")
		next.ServeHTTP(w, r)
	})
}

func reply(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	json.NewEncoder(w).Encode(v)
}

func problem(w http.ResponseWriter, code int, err error) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(map[string]string{"error": err.Error()})
}

func read(w http.ResponseWriter, r *http.Request, v any) bool {
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(v); err != nil {
		problem(w, 400, err)
		return false
	}
	return true
}

func download(w http.ResponseWriter, name string) {
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="`+name+`"`)
}

func (s *Server) current() *session {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.session
}

var checkFaults = []string{"no-ignition", "late-ignition", "propeller", "gps-loss"}

func (s *Server) startCheck(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Project Project `json:"project"`
		Flights int     `json:"flights"`
		Wind    float64 `json:"wind"`
	}
	if !read(w, r, &q) {
		return
	}
	base, _, issues := q.Project.flight()
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.check != nil {
		if s.check.status().Running {
			problem(w, 409, errors.New("a check is already running"))
			return
		}
	}
	ctx, cancel := context.WithCancel(s.ctx)
	c := &check{cancel: cancel, st: CheckStatus{Running: true, Issues: issues, Flights: []CheckFlight{}}}
	s.check = c
	if blocked(issues) {
		cancel()
		c.st.Running, c.st.Verdict = false, "failed"
		reply(w, c.st)
		return
	}
	var jobs []sim.Job
	seed := uint64(time.Now().UnixNano()%1e6) + 1
	add := func(f *sim.Fault, name rocket.Text) {
		fl := &sim.Flight{Case: base.Case.Vary(seed+uint64(len(jobs)), min(10, max(0, q.Wind))), Values: base.Values, Scripts: map[string]string{"payload.lua": base.Scripts["payload.lua"]}}
		id := ""
		if f != nil {
			id = f.ID
			if f.Change != nil {
				f.Change(&fl.Case)
			}
			for k, v := range f.Script {
				fl.Scripts[k] = v
			}
		}
		jobs = append(jobs, sim.Job{Flight: fl, Fault: f})
		c.st.Flights = append(c.st.Flights, CheckFlight{Fault: id, Name: name})
	}
	for i := range min(100, max(1, q.Flights)) {
		add(nil, rocket.Text{DE: fmt.Sprintf("Testflug %d", i+1), EN: fmt.Sprintf("Test flight %d", i+1)})
	}
	for i := range sim.Faults {
		f := &sim.Faults[i]
		if slices.Contains(checkFaults, f.ID) || (f.ID == "one-dud" && q.Project.Rocket.Count > 1) {
			add(f, f.Name)
		}
	}
	reply(w, c.st)
	go func() {
		defer cancel()
		if _, err := sim.Simulator(ctx); err != nil {
			c.mu.Lock()
			c.st.Running, c.st.Verdict, c.st.Error = false, "stopped", err.Error()
			c.mu.Unlock()
			return
		}
		sim.RunAll(ctx, jobs, 0, func(i int, r sim.Result) {
			c.mu.Lock()
			defer c.mu.Unlock()
			f := &c.st.Flights[i]
			if ctx.Err() != nil {
				return
			}
			f.Done, f.Result, f.Passed = true, &r, r.OK
			if jobs[i].Fault != nil {
				f.Passed = slices.Contains(jobs[i].Fault.Want, r.Outcome) && r.Payload == ""
			}
		})
		c.mu.Lock()
		defer c.mu.Unlock()
		c.st.Running, c.st.Verdict = false, "passed"
		for _, f := range c.st.Flights {
			if !f.Done {
				c.st.Verdict = "stopped"
				return
			}
			if !f.Passed {
				c.st.Verdict = "failed"
			}
		}
	}()
}

// replace ends the old session and installs a new one.
func (s *Server) replace(n *session) {
	s.mu.Lock()
	old := s.session
	s.session = n
	s.mu.Unlock()
	if old != nil {
		old.close()
	}
}

func (s *Server) startSim(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Project    Project    `json:"project"`
		Conditions Conditions `json:"conditions"`
	}
	if !read(w, r, &q) {
		return
	}
	f, prog, issues := q.Project.flight()
	if blocked(issues) {
		problem(w, 422, errors.New("the project still has errors"))
		return
	}
	f.Case = conditions(f.Case, q.Conditions)
	if q.Conditions.Fault != "" {
		i := slices.IndexFunc(sim.Faults, func(x sim.Fault) bool { return x.ID == q.Conditions.Fault })
		if i < 0 {
			problem(w, 400, errors.New("unknown fault"))
			return
		}
		if c := sim.Faults[i].Change; c != nil {
			c(&f.Case)
		}
		for k, v := range sim.Faults[i].Script {
			f.Scripts[k] = v
		}
	}
	port, err := freeInstance()
	if err != nil {
		problem(w, 500, err)
		return
	}
	f.Instance = port
	ctx, cancel := context.WithCancel(s.ctx)
	n := &session{kind: "sim", flight: f, cancel: cancel, stage: "starting", channels: prog.Channels}
	s.replace(n)
	go n.runSim(ctx)
	reply(w, true)
}

// freeInstance finds simulator ports nobody uses. Batch flights use the instances from 1 upwards.
func freeInstance() (int, error) {
	for i := 150; i < 190; i++ {
		f := sim.Flight{Instance: i}
		u, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1), Port: f.FDMPort()})
		if err != nil {
			continue
		}
		u.Close()
		t, err := net.Listen("tcp4", fmt.Sprintf("127.0.0.1:%d", f.TelemetryPort()))
		if err != nil {
			continue
		}
		t.Close()
		return i, nil
	}
	return 0, errors.New("no free network port for the simulator")
}

func (s *Server) connect(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Port string `json:"port"`
		Baud int    `json:"baud"`
	}
	if !read(w, r, &q) {
		return
	}
	if q.Baud == 0 {
		q.Baud = 115200
	}
	// Only ports the system lists, so a request cannot open arbitrary files
	ports, _ := serial.GetPortsList()
	if !slices.Contains(ports, q.Port) {
		problem(w, 400, errors.New("unknown port"))
		return
	}
	ctx, cancel := context.WithCancel(s.ctx)
	n := &session{kind: "usb", cancel: cancel, stage: "ready", channels: []wiring.Channel{}}
	l, err := link.Serial(q.Port, q.Baud, n.onEvent)
	if err != nil {
		cancel()
		problem(w, 502, err)
		return
	}
	n.link = l
	s.replace(n)
	go n.record(ctx)
	reply(w, true)
}

func (s *Server) sessionCommand(w http.ResponseWriter, r *http.Request) {
	c := s.current()
	if c == nil {
		problem(w, 409, errors.New("no rocket connected"))
		return
	}
	var err error
	switch r.PathValue("do") {
	case "launch":
		err = c.launch()
	case "abort":
		c.mu.Lock()
		l := c.link
		c.mu.Unlock()
		if l == nil {
			err = errors.New("not connected")
		} else {
			err = l.Abort()
		}
	case "end":
		s.replace(nil)
	default:
		err = errors.New("unknown command")
	}
	if err != nil {
		problem(w, 409, err)
		return
	}
	reply(w, true)
}

func (s *Server) log(w http.ResponseWriter, r *http.Request) {
	c := s.current()
	if c == nil {
		reply(w, map[string]any{"track": []Sample{}, "events": []link.Event{}})
		return
	}
	c.mu.Lock()
	t, e := slices.Clone(c.track), slices.Clone(c.events)
	c.mu.Unlock()
	reply(w, map[string]any{"track": append([]Sample{}, t...), "events": append([]link.Event{}, e...)})
}

func (s *Server) logCSV(w http.ResponseWriter, r *http.Request) {
	c := s.current()
	if c == nil {
		problem(w, 404, errors.New("no flight"))
		return
	}
	c.mu.Lock()
	track := slices.Clone(c.track)
	c.mu.Unlock()
	download(w, "flight.csv")
	head := []string{"time", "phase", "height", "climb", "north", "east", "roll", "pitch", "yaw", "volts", "amps"}
	for _, ch := range c.channels {
		head = append(head, ch.Label.EN)
	}
	out := csv.NewWriter(w)
	out.Write(head)
	for _, p := range track {
		row := []string{strconv.FormatFloat(p.T, 'f', 3, 64), p.Phase}
		for _, v := range []float64{p.Height, p.Climb, p.North, p.East, p.Roll, p.Pitch, p.Yaw, p.Volts, p.Amps} {
			row = append(row, strconv.FormatFloat(v, 'f', 3, 64))
		}
		for _, ch := range c.channels {
			if v, ok := p.Values[ch.Name]; ok {
				row = append(row, strconv.FormatFloat(v, 'f', 3, 64))
			} else {
				row = append(row, "")
			}
		}
		out.Write(row)
	}
	out.Flush()
}

// stream pushes status, new events and check progress to the browser (server-sent events).
func (s *Server) stream(w http.ResponseWriter, r *http.Request) {
	fl, ok := w.(http.Flusher)
	if !ok {
		problem(w, 500, errors.New("streaming not supported"))
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-store")
	tick := time.NewTicker(50 * time.Millisecond)
	defer tick.Stop()
	var last *session
	sent, n, lastCheck := 0, 0, ""
	send := func(kind string, v any) {
		d, _ := json.Marshal(v)
		fmt.Fprintf(w, "event: %s\ndata: %s\n\n", kind, d)
	}
	for {
		select {
		case <-r.Context().Done():
			return
		case <-s.ctx.Done():
			return
		case <-tick.C:
		}
		n++
		c := s.current()
		if c != last {
			last, sent = c, 0
			send("reset", c != nil)
		}
		if c != nil {
			st := c.status()
			c.mu.Lock()
			fresh := slices.Clone(c.events[sent:])
			sent = len(c.events)
			c.mu.Unlock()
			for _, e := range fresh {
				send("event", e)
			}
			if st.Stage != "finished" && st.Stage != "failed" || n%10 == 0 {
				send("status", st)
			}
		} else if n%20 == 0 {
			send("status", nil)
		}
		s.mu.Lock()
		k := s.check
		s.mu.Unlock()
		if k != nil && n%6 == 0 {
			if d, _ := json.Marshal(k.status()); string(d) != lastCheck {
				lastCheck = string(d)
				fmt.Fprintf(w, "event: check\ndata: %s\n\n", d)
			}
		}
		fl.Flush()
	}
}
