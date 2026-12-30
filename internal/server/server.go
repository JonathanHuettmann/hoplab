// SPDX-License-Identifier: GPL-3.0-or-later

// Package server is the local web server behind the control centre.
package server

import (
	"context"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"net/url"
	"path/filepath"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"go.bug.st/serial"

	"github.com/JonathanHuettmann/hoplab/firmware"
	"github.com/JonathanHuettmann/hoplab/internal/flightlog"
	"github.com/JonathanHuettmann/hoplab/internal/link"
	"github.com/JonathanHuettmann/hoplab/internal/measure"
	"github.com/JonathanHuettmann/hoplab/internal/rocket"
	"github.com/JonathanHuettmann/hoplab/internal/sim"
	"github.com/JonathanHuettmann/hoplab/internal/wind"
	"github.com/JonathanHuettmann/hoplab/internal/wiring"
	"github.com/JonathanHuettmann/hoplab/parts"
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
	LAN     bool   // serve other computers in the local network
	Team    *Team  // nil lets everybody in
	Store   *Store // projects of the team
	Flights *flightlog.Store
	Port    int
	Verbose *Verbose // nil keeps quiet
	ctx     context.Context
	files   sync.Mutex // imported parts

	mu      sync.Mutex
	desks   map[string]*desk
	spaces  map[string]*space // projects somebody has open
	wind    *wind.Sensor      // at the launch site
	lab     *measure.Lab      // sensor board on the desk
	shelf   shelf
	bench   bench
	turning turning
	lamps   lamps

	connecting sync.Mutex    // one connection attempt at a time
	checking   chan struct{} // one check at a time
}

func New(ctx context.Context, version string) *Server {
	lab := measure.New(filepath.Join(Settings(), "measurements"), version)
	context.AfterFunc(ctx, lab.Close)
	flights := &flightlog.Store{Dir: filepath.Join(Settings(), "flights"), Version: version}
	context.AfterFunc(ctx, flights.Close)
	return &Server{lab: lab, Flights: flights, Version: version, Store: &Store{Dir: filepath.Join(Settings(), "projects")}, ctx: ctx, desks: map[string]*desk{}, spaces: map[string]*space{}, checking: make(chan struct{}, 1)}
}

// check is a series of test flights.
type check struct {
	cancel context.CancelFunc
	mark   string // fingerprint of the project it belongs to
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
	Waiting bool           `json:"waiting"` // for the check of another computer
	Flights []CheckFlight  `json:"flights"`
	Issues  []rocket.Issue `json:"issues"`
	Verdict string         `json:"verdict"` // passed, failed, stopped
	Error   string         `json:"error"`
	By      string         `json:"by"`   // who started it
	Wind    float64        `json:"wind"` // m/s, the most
}

func (c *check) status() CheckStatus {
	c.mu.Lock()
	defer c.mu.Unlock()
	s := c.st
	s.Flights = slices.Clone(c.st.Flights)
	return s
}

// plan resolves parts and computes report and payload program.
func (p *Project) plan(simulated bool) (rocket.Report, wiring.Program) {
	list, _ := parts.Load(parts.Dir())
	var loads []rocket.Load
	var missing []rocket.Issue
	for _, pl := range p.Payload {
		if m := parts.Find(list, parts.Payload, pl.Module); m != nil {
			l := rocket.Load{Name: pl.Title(m), Mass: m.Mass, Height: m.Height, Satellite: m.Category == "satellite"}
			if pl.Mass > 0 && pl.Mass <= 1000 {
				l.Mass = pl.Mass
			} else if pl.Mass != 0 {
				missing = append(missing, rocket.Issue{Level: "error", Area: "build", Text: rocket.Text{DE: l.Name.DE + ": Die Masse muss zwischen 0 und 1000 g liegen.", EN: l.Name.EN + ": the mass must be between 0 and 1000 g."}})
			}
			if pl.Height > 0 && pl.Height <= 500 {
				l.Height = pl.Height
			} else if pl.Height != 0 {
				missing = append(missing, rocket.Issue{Level: "error", Area: "build", Text: rocket.Text{DE: l.Name.DE + ": Die Höhe muss zwischen 0 und 500 mm liegen.", EN: l.Name.EN + ": the height must be between 0 and 500 mm."}})
			}
			loads = append(loads, l)
		} else {
			missing = append(missing, rocket.Issue{Level: "error", Text: wiring.Missing(pl.Module), Area: "build"})
		}
	}
	rep := rocket.Compute(p.Rocket, parts.Kit(list, p.Rocket), loads)
	if rep.High == nil && rep.Engine == nil && rep.TopSpeed > rep.SpeedLimit {
		for i := range rep.Issues {
			if strings.HasPrefix(rep.Issues[i].Text.EN, "Too fast") {
				rep.Issues[i].Fixes = slower(p.Rocket, list, loads, rep, func(c rocket.Config) bool {
					prog := wiring.Compile(p.Wiring, p.placed(list), list, c.Outputs(), simulated)
					return c.Outputs() >= p.Rocket.Outputs() || prog.OK()
				})
			}
		}
	}
	rep.Issues = append(rep.Issues, missing...)
	prog := wiring.Compile(p.Wiring, p.placed(list), list, p.Rocket.Outputs(), simulated)
	events := wiring.Events(wiring.Kind(p.Rocket.Airframe, p.Rocket.Engine))
	for _, n := range p.Wiring.Nodes {
		if n.Type == "phase" && wiring.IsEvent(n.Phase) && (!slices.Contains(events, n.Phase) || n.Phase == "BOOST2" && p.Rocket.Firings() < 2) {
			prog.Issues = append(prog.Issues, rocket.Issue{Level: "warning", Area: "wire", Node: n.ID, Text: rocket.Text{DE: "Das Flugereignis " + n.Phase + " kommt bei dieser Rakete nicht vor.", EN: "The flight event " + n.Phase + " does not happen with this rocket."}})
		}
	}
	return rep, prog
}

func (p *Project) flight() (*sim.Flight, wiring.Program, rocket.Report, []rocket.Issue) {
	r, prog := p.plan(true)
	issues := slices.Clone(r.Issues)
	for _, i := range prog.Issues { // a missing part shows up in both
		if !slices.ContainsFunc(issues, func(o rocket.Issue) bool { return o.Text == i.Text }) {
			issues = append(issues, i)
		}
	}
	values := map[string]float64{"ASSIST": p.Rocket.Assist}
	if r.Engine != nil || r.High != nil {
		values = nil
	}
	return &sim.Flight{Case: sim.NewCase(p.Rocket, r), Values: values, Scripts: map[string]string{"payload.lua": prog.Lua}}, prog, r, issues
}

func blocked(issues []rocket.Issue) bool {
	return slices.ContainsFunc(issues, func(i rocket.Issue) bool { return i.Level == "error" })
}

func (s *Server) Handler(ui fs.FS) http.Handler {
	mux := http.NewServeMux()
	files := http.FileServerFS(ui)
	var packed sync.Map // name of a file in assets: its compressed content
	mux.HandleFunc("GET /", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/" {
			welcome(w, r)
			w.Header().Set("Cache-Control", "no-cache")
		}
		if strings.HasPrefix(r.URL.Path, "/assets/") && asset(w, r, ui, &packed) {
			return
		}
		files.ServeHTTP(w, r)
	})
	mux.HandleFunc("POST /api/login", s.login)
	mux.HandleFunc("GET /api/team", s.team)
	s.projects(mux)
	s.spaceRoutes(mux)
	s.measuring(mux)
	s.openRocketRoutes(mux)
	mux.HandleFunc("GET /api/info", func(w http.ResponseWriter, r *http.Request) {
		list, problems := parts.Load(parts.Dir())
		reply(w, map[string]any{"version": s.Version, "lan": s.LAN, "system": runtime.GOOS + "/" + runtime.GOARCH, "simulator": sim.Available(),
			"parts": list, "partProblems": problems, "partDir": parts.Dir(), "partFormat": parts.Format, "faults": sim.AllFaults(), "wiring": wiring.All(), "bay": map[string]float64{"height": rocket.BayHeight, "mass": rocket.BayMass}, "highBay": map[string]float64{"height": rocket.HighBayHeight, "mass": rocket.HighBayMass}, "tallBay": map[string]float64{"height": rocket.TallBayHeight, "mass": rocket.TallBayMass}})
	})
	mux.HandleFunc("POST /api/parts/import", func(w http.ResponseWriter, r *http.Request) {
		data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, parts.MaxImport))
		if err != nil {
			problem(w, 413, errors.New("the file is larger than 30 MB"))
			return
		}
		s.files.Lock()
		defer s.files.Unlock()
		list, err := parts.Import(parts.Dir(), r.URL.Query().Get("name"), data)
		if err != nil {
			problem(w, 400, err)
			return
		}
		reply(w, list)
	})
	mux.HandleFunc("POST /api/parts/remove", func(w http.ResponseWriter, r *http.Request) {
		var q struct {
			ID string `json:"id"`
		}
		if !read(w, r, &q) {
			return
		}
		s.files.Lock()
		defer s.files.Unlock()
		if err := parts.Remove(parts.Dir(), q.ID); err != nil {
			problem(w, 400, err)
			return
		}
		reply(w, true)
	})
	mux.HandleFunc("GET /api/parts/{id}/model", func(w http.ResponseWriter, r *http.Request) {
		list, _ := parts.Load(parts.Dir())
		i := slices.IndexFunc(list, func(p parts.Part) bool { return p.ID == r.PathValue("id") && p.Own && p.Model != "" })
		if i < 0 {
			problem(w, 404, errors.New("this part has no 3D model"))
			return
		}
		w.Header().Set("Content-Type", "model/stl")
		w.Header().Set("Cache-Control", "no-store")
		http.ServeFile(w, r, filepath.Join(parts.Dir(), list[i].ID, list[i].Model))
	})
	mux.HandleFunc("GET /api/firmware/{file}", func(w http.ResponseWriter, r *http.Request) {
		data, err := firmware.Files.ReadFile(r.PathValue("file"))
		if err != nil {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "application/octet-stream")
		w.Write(data)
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
		d := s.desk(r)
		s.mu.Lock()
		defer s.mu.Unlock()
		if d.space != nil && d.space.check != nil {
			d.space.check.cancel()
		}
		reply(w, true)
	})
	s.hybridRoutes(mux)
	s.flightRoutes(mux)
	s.controllerRoutes(mux)
	s.mapRoutes(mux)
	s.standRoutes(mux)
	s.turnRoutes(mux)
	s.lampRoutes(mux)
	s.blueprintRoutes(mux)
	mux.HandleFunc("POST /api/sim/start", s.startSim)
	mux.HandleFunc("GET /api/ports", func(w http.ResponseWriter, r *http.Request) {
		p, err := serial.GetPortsList()
		if err != nil || p == nil {
			p = []string{}
		}
		reply(w, p)
	})
	mux.HandleFunc("POST /api/connect", s.connect)
	mux.HandleFunc("POST /api/wind/connect", s.connectWind)
	mux.HandleFunc("POST /api/wind/end", s.endWind)
	mux.HandleFunc("POST /api/session/{do}", s.sessionCommand)
	s.listRoutes(mux)
	mux.HandleFunc("GET /api/session/log", s.log)
	mux.HandleFunc("GET /api/session/log.csv", s.logCSV)
	mux.HandleFunc("GET /api/session/payload.csv", func(w http.ResponseWriter, r *http.Request) {
		if c := s.current(s.desk(r)); c != nil {
			if st := c.status(); st.Result != nil && st.Result.Record != "" {
				download(w, "payload.csv")
				w.Write([]byte(st.Result.Record))
				return
			}
		}
		problem(w, 404, errors.New("no recording"))
	})
	mux.HandleFunc("GET /api/stream", s.stream)
	if s.Verbose != nil {
		go s.watch(s.ctx)
	}
	return s.watched(s.guard(mux))
}

// guard keeps strangers and other websites away from the control centre: only local addresses, and changes only with our own header,
// which browsers do not send across sites without permission.
func (s *Server) guard(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		host, _, err := net.SplitHostPort(r.Host)
		if err != nil {
			host = r.Host
		}
		if err := s.allowed(host, r.RemoteAddr); err != nil {
			problem(w, 403, err)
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
		if strings.HasPrefix(r.URL.Path, "/api/") && r.URL.Path != "/api/login" && !s.inside(r) {
			problem(w, 401, errors.New("team code needed"))
			return
		}
		h := w.Header()
		h.Set("Content-Security-Policy", "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'")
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

var checkFaults = []string{"no-ignition", "late-ignition", "propeller", "gps-loss", "skewed", "height-high", "height-low"}

func (s *Server) startCheck(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Flights int     `json:"flights"`
		Wind    float64 `json:"wind"`
	}
	if !read(w, r, &q) {
		return
	}
	d := s.desk(r)
	s.mu.Lock()
	defer s.mu.Unlock()
	x := d.space
	if x == nil {
		problem(w, 409, errNoSpace)
		return
	}
	if x.check != nil && x.check.status().Running {
		problem(w, 409, errors.New("a check is already running"))
		return
	}
	project := x.read()
	base, _, rep, issues := project.flight()
	q.Wind = min(10, max(0, q.Wind))
	ctx, cancel := context.WithCancel(s.ctx)
	c := &check{cancel: cancel, mark: x.mark, st: CheckStatus{Running: true, Issues: issues, Flights: []CheckFlight{}, By: d.name, Wind: q.Wind}}
	x.check = c
	if blocked(issues) {
		cancel()
		c.st.Running, c.st.Verdict = false, "failed"
		reply(w, c.st)
		return
	}
	var jobs []sim.Job
	seed := uint64(time.Now().UnixNano()%1e6) + 1
	add := func(f *sim.Fault, name rocket.Text) {
		fl := &sim.Flight{Case: base.Case.Vary(seed+uint64(len(jobs)), q.Wind), Values: base.Values, Scripts: map[string]string{"payload.lua": base.Scripts["payload.lua"]}}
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
	all := sim.AllFaults()
	for i := range all {
		f := &all[i]
		if f.Applies(project.Rocket, rep) && (slices.Contains(checkFaults, f.ID) || f.Motors > 1 || f.Pairs || f.High || f.Engine && f.ID != "roll-jets") {
			add(f, f.Name)
		}
	}
	reply(w, c.st)
	go func() {
		defer cancel()
		c.mu.Lock()
		c.st.Waiting = len(s.checking) > 0
		c.mu.Unlock()
		done, ok := s.turn(ctx)
		c.mu.Lock()
		if c.st.Waiting = false; !ok {
			c.st.Running, c.st.Verdict = false, "stopped"
		}
		c.mu.Unlock()
		if !ok {
			return
		}
		defer done()
		s.mu.Lock()
		workers := max(1, runtime.NumCPU()-1-s.simulating(nil)) // leave room for flights in real time
		s.mu.Unlock()
		if _, err := sim.Simulator(ctx); err != nil {
			c.mu.Lock()
			c.st.Running, c.st.Verdict, c.st.Error = false, "stopped", err.Error()
			c.mu.Unlock()
			return
		}
		sim.RunAll(ctx, jobs, workers, func(i int, r sim.Result) {
			c.mu.Lock()
			defer c.mu.Unlock()
			f := &c.st.Flights[i]
			if ctx.Err() != nil {
				return
			}
			f.Done, f.Result, f.Passed = true, &r, jobs[i].Fault.Passed(r)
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

func (s *Server) startSim(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Conditions Conditions `json:"conditions"`
	}
	if !read(w, r, &q) {
		return
	}
	d := s.desk(r)
	x, raw, err := s.pad(d)
	if err != nil {
		problem(w, 409, err)
		return
	}
	project := parse(raw)
	f, prog, rep, issues := project.flight()
	if blocked(issues) {
		problem(w, 422, errors.New("the project still has errors"))
		return
	}
	if k := &q.Conditions; k.Hover > 0 {
		if !sim.CanHover(rep) {
			problem(w, 422, errors.New("this rocket cannot hover on a tether"))
			return
		}
		f.Case, f.Values = f.Case.Tethered(rep, k.Hover, k.Time), nil
		k.Hover, k.Time = f.Case.Hover, f.Case.HoverTime
	}
	f.Case = conditions(f.Case, q.Conditions)
	if q.Conditions.Fault != "" {
		all := sim.AllFaults()
		i := slices.IndexFunc(all, func(x sim.Fault) bool {
			return x.ID == q.Conditions.Fault && x.Applies(project.Rocket, rep) && (q.Conditions.Hover == 0 || x.Hover)
		})
		if i < 0 {
			problem(w, 400, errors.New("unknown fault"))
			return
		}
		if c := all[i].Change; c != nil {
			c(&f.Case)
		}
		for k, v := range all[i].Script {
			f.Scripts[k] = v
		}
	}
	s.mu.Lock()
	s.sweep()
	full := s.simulating(x) >= maxSims()
	s.mu.Unlock()
	if full {
		problem(w, 503, errors.New("too many rockets are flying on this computer right now, try again in a moment"))
		return
	}
	if err := f.Reserve(); err != nil {
		problem(w, 500, err)
		return
	}
	ctx, cancel := context.WithCancel(s.ctx)
	n := &session{kind: "sim", flight: f, cancel: cancel, stage: "starting", channels: prog.Channels, project: raw, with: q.Conditions}
	n.list = s.listFor(x, project, rep, q.Conditions.Hover > 0)
	s.record(n, x, d.name)
	s.put(x, d, n, "")
	go n.runSim(ctx)
	reply(w, true)
}

// pad checks that a desk may put another rocket on the pad of its project.
func (s *Server) pad(d *desk) (*space, json.RawMessage, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	x := d.space
	if x == nil {
		return nil, nil, errNoSpace
	}
	if x.session != nil {
		if err := x.steer(d); err != nil {
			return nil, nil, err
		}
		if x.session.kind == "real" {
			return nil, nil, errors.New("a real rocket is connected, disconnect it first")
		}
	}
	return x, x.project, nil
}

// connect opens a connection to a real rocket, by cable, serial radio or Wi-Fi. It only shows data.
func (s *Server) connect(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Via     string `json:"via"` // serial or wifi
		Port    string `json:"port"`
		Baud    int    `json:"baud"`
		Address string `json:"address"`
	}
	if !read(w, r, &q) {
		return
	}
	phrase, err := radioKey(Settings())
	if err != nil {
		problem(w, 500, err)
		return
	}
	n := &session{kind: "real", wind: s.windState, stage: "ready"}
	var open func() (*link.Link, error)
	at := q.Address
	switch q.Via {
	case "wifi":
		open = func() (*link.Link, error) { return link.WiFi(q.Address, phrase, n.hooks()) }
	case "serial":
		if q.Baud < 1200 || q.Baud > 3e6 {
			problem(w, 400, errors.New("unknown speed"))
			return
		}
		// Only ports the system lists, so a request cannot open arbitrary files
		if ports, _ := serial.GetPortsList(); !slices.Contains(ports, q.Port) {
			problem(w, 400, errors.New("unknown port"))
			return
		}
		at = q.Port
		open = func() (*link.Link, error) { return link.Serial(q.Port, q.Baud, phrase, n.hooks()) }
	default:
		problem(w, 400, errors.New("unknown connection"))
		return
	}
	d := s.desk(r)
	s.connecting.Lock()
	defer s.connecting.Unlock()
	x, raw, err := s.pad(d)
	if err != nil {
		problem(w, 409, err)
		return
	}
	s.mu.Lock()
	o := s.realAt()
	s.mu.Unlock()
	if o != nil {
		problem(w, 409, fmt.Errorf("the real rocket is connected to the project %q", o.read().Name))
		return
	}
	project := parse(raw)
	rep, prog := project.plan(false) // names of the payload values
	n.list = s.listFor(x, project, rep, false)
	n.project, n.channels = raw, append([]wiring.Channel{}, prog.Channels...)
	s.record(n, x, d.name)
	l, err := open()
	if err != nil {
		n.rec.Close()
		problem(w, 502, err)
		return
	}
	n.link, n.cancel = l, func() {}
	s.put(x, d, n, at)
	reply(w, true)
}

func (s *Server) sessionCommand(w http.ResponseWriter, r *http.Request) {
	d := s.desk(r)
	c := s.current(d)
	if c == nil {
		problem(w, 409, errors.New("no rocket connected"))
		return
	}
	do := r.PathValue("do")
	if do != "abort" && do != "hold" { // these two are for everybody
		err := errNoSpace
		s.mu.Lock()
		if x := d.space; x != nil {
			err = x.steer(d)
		}
		s.mu.Unlock()
		if err != nil {
			problem(w, 409, err)
			return
		}
	}
	var err error
	switch do {
	case "count":
		err = c.count()
	case "hold":
		c.hold()
	case "launch":
		err = c.launch()
	case "abort":
		c.mu.Lock()
		l := c.link
		c.mu.Unlock()
		if c.kind != "sim" {
			err = errors.New("commands to real rockets are disabled in this version")
		} else if l == nil {
			err = errors.New("not connected")
		} else {
			err = l.Abort()
		}
	case "end":
		s.mu.Lock()
		x := d.space
		if x != nil && x.session == c {
			x.session, x.at, x.control = nil, "", nil
		}
		s.mu.Unlock()
		c.close()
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
	c := s.current(s.desk(r))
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
	c := s.current(s.desk(r))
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
	if c.kind == "real" {
		head = append(head, "wind at the ground")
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
		if c.kind == "real" {
			if p.Wind != nil {
				row = append(row, strconv.FormatFloat(*p.Wind, 'f', 2, 64))
			} else {
				row = append(row, "")
			}
		}
		out.Write(row)
	}
	out.Flush()
}

// maxShown is how many samples a page gets at most when it opens, two minutes. The rest is in the log.
const maxShown = 3000

// stream pushes status, samples, new events and check progress to the browser (server-sent events).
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
	d := s.desk(r)
	s.mu.Lock()
	d.streams++
	s.mu.Unlock()
	defer func() {
		s.mu.Lock()
		d.streams--
		d.seen = time.Now()
		s.mu.Unlock()
	}()
	var last *session
	var lastRoom room
	var in *space
	sent, drawn, n, version, lastCheck, lastWind, lastSpace := 0, 0, 0, 0, "", "", ""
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
		c := s.current(d)
		if c != last {
			last, sent, drawn = c, 0, 0
			var p json.RawMessage
			if c != nil {
				p = c.project
			}
			send("reset", map[string]any{"project": p})
		}
		if c != nil {
			st := c.status()
			c.mu.Lock()
			fresh := slices.Clone(c.events[sent:])
			sent = len(c.events)
			end := c.first + len(c.track)
			drawn = max(drawn, c.first, end-maxShown)
			track := slices.Clone(c.track[drawn-c.first:])
			drawn = end
			c.mu.Unlock()
			for _, e := range fresh {
				send("event", e)
			}
			if len(track) > 0 {
				send("track", track)
			}
			if st.Stage != "finished" && st.Stage != "failed" || n%10 == 0 {
				send("status", st)
			}
		} else if n%20 == 0 {
			send("status", nil)
		}
		s.mu.Lock()
		x := d.space
		var k *check
		var changed any
		if x != in {
			in, version, lastCheck, lastSpace = x, 0, "", ""
		}
		if x != nil {
			k = x.check
			if x.n != version {
				version = x.n
				changed = map[string]any{"id": x.id, "n": x.n, "by": x.by, "project": x.project}
			}
		}
		s.mu.Unlock()
		if changed != nil {
			send("project", changed)
		}
		if n%6 == 0 {
			status := []byte("null")
			if k != nil {
				status, _ = json.Marshal(k.status())
			}
			if string(status) != lastCheck {
				lastCheck = string(status)
				fmt.Fprintf(w, "event: check\ndata: %s\n\n", status)
			}
			if v, _ := json.Marshal(s.view(d)); string(v) != lastSpace {
				lastSpace = string(v)
				fmt.Fprintf(w, "event: space\ndata: %s\n\n", v)
			}
		}
		if n%6 == 0 {
			if now := s.room(); now != lastRoom {
				lastRoom = now
				send("room", now)
			}
			if v, _ := json.Marshal(s.windState()); string(v) != lastWind {
				lastWind = string(v)
				fmt.Fprintf(w, "event: wind\ndata: %s\n\n", v)
			}
		}
		fl.Flush()
	}
}
