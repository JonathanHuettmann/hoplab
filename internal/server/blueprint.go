// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/JonathanHuettmann/hoplab/internal/flightlog"
	"github.com/JonathanHuettmann/hoplab/internal/onboard"
	"github.com/JonathanHuettmann/hoplab/internal/rocket"
	"github.com/JonathanHuettmann/hoplab/internal/sim"
	"github.com/JonathanHuettmann/hoplab/internal/wiring"
	"github.com/JonathanHuettmann/hoplab/parts"
)

// Ran is something the payload program did in a trial flight: a step that ran, or a route that was taken or not.
type Ran struct {
	Time   float64 `json:"time"` // s after ignition, -1 before
	Height float64 `json:"height"`
	Run    int     `json:"run"` // everything one trigger has set off, delayed steps included, has the same number
	Step   string  `json:"step,omitempty"`
	Value  string  `json:"value,omitempty"` // what a step calculated or sent
	From   string  `json:"from,omitempty"`
	To     string  `json:"to,omitempty"`
	Passed bool    `json:"passed"`
	Seen   []Seen  `json:"seen,omitempty"` // the values it looked at, in this moment
}

// Seen is a value a step or filter has used.
type Seen struct {
	ID    string `json:"id"`
	Value string `json:"value"`
}

// Moment is a point of the flight.
type Moment struct {
	Time   float64 `json:"time"`
	Height float64 `json:"height"`
	Speed  float64 `json:"speed"`
	Load   float64 `json:"load"`
	Phase  string  `json:"phase"`
}

// Trial is a simulated flight that shows what a blueprint does.
type Trial struct {
	Result sim.Result     `json:"result"`
	Ran    []Ran          `json:"ran"`
	Curve  []Moment       `json:"curve"`
	Cut    bool           `json:"cut,omitempty"` // the end is missing, there was too much to write down
	Issues []rocket.Issue `json:"issues"`
}

// Payload returns the modules with the cameras, which are chosen elsewhere.
func (p *Project) placed(list []parts.Part) []wiring.Placed {
	if c := parts.Find(list, parts.Payload, p.Rocket.Camera); c != nil && p.Rocket.Camera != "" && p.Rocket.Engine == "" {
		return append(slices.Clone(p.Payload), wiring.Placed{UID: wiring.Cameras, Module: c.ID})
	}
	return p.Payload
}

// Try flies once, as fast as the computer can.
func (p *Project) Try(ctx context.Context, fault string) (Trial, error) {
	f, prog, rep, issues := p.flight()
	t := Trial{Issues: prog.Issues, Ran: []Ran{}, Curve: []Moment{}}
	if blocked(issues) {
		t.Issues = issues
		return t, errors.New("the project has errors")
	}
	if fault != "" {
		all := sim.AllFaults()
		i := slices.IndexFunc(all, func(x sim.Fault) bool { return x.ID == fault && x.Applies(p.Rocket, rep) })
		if i < 0 {
			ids := []string{}
			for _, x := range all {
				if x.Applies(p.Rocket, rep) {
					ids = append(ids, x.ID)
				}
			}
			return t, fmt.Errorf("this rocket has no failure %q, there are: %s", fault, strings.Join(ids, ", "))
		}
		if all[i].Change != nil {
			all[i].Change(&f.Case)
		}
		for n, s := range all[i].Script {
			f.Scripts[n] = s
		}
	}
	f.Auto = true
	t.Result = f.Run(ctx)
	t.Ran, t.Curve = p.ran(t.Result.Steps), moments(t.Result.Curve)
	t.Cut = len(t.Ran) >= 20000
	if t.Result.Outcome == "error" {
		return t, errors.New(t.Result.Error)
	}
	if t.Result.Payload != "" {
		return t, errors.New("payload program: " + t.Result.Payload)
	}
	return t, nil
}

// ran reads what the payload program has written down. It counts steps and connections, the project knows their names.
func (p *Project) ran(text string) []Ran {
	out := []Ran{}
	for _, l := range strings.Split(text, "\n") {
		c := strings.Split(l, "\t")
		if len(c) < 6 {
			continue
		}
		k, err := strconv.Atoi(c[4])
		r := Ran{Passed: true}
		r.Time, _ = strconv.ParseFloat(c[0], 64)
		r.Height, _ = strconv.ParseFloat(c[1], 64)
		r.Run, _ = strconv.Atoi(c[2])
		for _, x := range c[6:] {
			if id, v, ok := strings.Cut(x, "="); ok {
				r.Seen = append(r.Seen, Seen{id, v})
			}
		}
		switch {
		case err != nil || k < 1:
			continue
		case c[3] == "step" && k <= len(p.Wiring.Nodes):
			if r.Step = p.Wiring.Nodes[k-1].ID; c[5] != "nil" {
				r.Value = c[5]
			}
		case c[3] == "route" && k <= len(p.Wiring.Edges):
			e := p.Wiring.Edges[k-1]
			r.From, r.To, r.Passed = e.From, e.To, c[5] == "true"
		default:
			continue
		}
		out = append(out, r)
	}
	return out
}

func moments(text string) []Moment {
	out := []Moment{}
	for _, l := range strings.Split(text, "\n") {
		var m Moment
		var k int
		if n, _ := fmt.Sscan(l, &m.Time, &m.Height, &m.Speed, &m.Load, &k); n == 5 && k >= 0 && k < len(onboard.Phases) {
			m.Phase = onboard.Phases[k]
			out = append(out, m)
		}
	}
	return out
}

// Steps is a part of what the payload program did in a flight that goes on or was recorded.
type Steps struct {
	Project json.RawMessage `json:"project,omitempty"` // as it was flown, only with the first part
	Ran     []Ran           `json:"ran"`
	Curve   []Moment        `json:"curve"`
	At      [2]int64        `json:"at"`   // where the next part begins
	Live    bool            `json:"live"` // more may come
	Result  json.RawMessage `json:"result"`
}

func (s *Server) steps(id string, at [2]int64) (Steps, error) {
	out := Steps{At: at, Live: s.Flights.Live(id) != nil, Result: json.RawMessage("null")} // first, so that nothing is missed when the flight ends right now
	m, err := s.Flights.Get(id)
	if err != nil {
		return out, err
	}
	kept := filepath.Join(s.Flights.Dir, id)
	raw, err := os.ReadFile(filepath.Join(kept, "project.json"))
	if err != nil || m.Kind != "sim" || !out.Live && !m.Steps {
		return out, errors.New("this flight has no record of its steps")
	}
	if at == [2]int64{} {
		out.Project = raw
	}
	dir := kept
	if out.Live {
		dir = s.folder(id)
	}
	if b, err := os.ReadFile(filepath.Join(kept, flightlog.Result)); err == nil && json.Valid(b) {
		dir, out.Result = kept, b
	}
	p := parse(raw)
	var steps, curve string
	if dir != "" {
		steps, out.At[0] = part(filepath.Join(dir, flightlog.Steps), at[0])
		curve, out.At[1] = part(filepath.Join(dir, flightlog.Curve), at[1])
	}
	out.Ran, out.Curve = p.ran(steps), moments(curve)
	return out, nil
}

// folder is where the simulated flight with this recording writes right now.
func (s *Server) folder(id string) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, x := range s.spaces {
		if n := x.session; n != nil && n.rec != nil && n.rec.ID == id && n.flight != nil {
			return n.flight.Folder()
		}
	}
	return ""
}

// part reads the whole lines of a growing file from a position on.
func part(path string, from int64) (string, int64) {
	f, err := os.Open(path)
	if err != nil || from < 0 {
		return "", max(0, from)
	}
	defer f.Close()
	b, _ := io.ReadAll(io.NewSectionReader(f, from, 8<<20))
	b = b[:bytes.LastIndexByte(b, '\n')+1]
	return string(b), from + int64(len(b))
}

// Guide is what an agent needs to know to write a blueprint for this project.
func (p *Project) Guide() string {
	list, _ := parts.Load(parts.Dir())
	return wiring.Guide(wiring.Kind(p.Rocket.Airframe, p.Rocket.Engine), p.placed(list), list, p.Rocket.Outputs())
}

// Export writes the wiring of the project as a blueprint.
func (p *Project) Export() []byte {
	return wiring.NewBlueprint(p.Name, p.Payload, p.Rocket.Camera, p.Wiring).XML()
}

// Import puts a blueprint into the project.
func (p *Project) Import(data []byte, add bool) []wiring.Problem {
	b, bad := wiring.ReadBlueprint(data)
	if len(bad) > 0 {
		return bad
	}
	list, _ := parts.Load(parts.Dir())
	for _, m := range b.Modules {
		if parts.Find(list, parts.Payload, m.Module) == nil {
			bad = append(bad, wiring.Problem{Text: wiring.Missing(m.Module)})
		}
	}
	p.Payload, p.Rocket.Camera, p.Wiring = b.Fit(p.Payload, p.Rocket.Camera, p.Wiring, add, list)
	return bad
}

// Check compiles the wiring and returns what is wrong with it.
func (p *Project) Check() []rocket.Issue {
	_, prog := p.plan(true)
	return prog.Issues
}

var unsafeName = regexp.MustCompile(`[^\p{L}\p{N} _-]+`)

func (s *Server) blueprintRoutes(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/blueprint/export", func(w http.ResponseWriter, r *http.Request) {
		var p Project
		if read(w, r, &p) {
			reply(w, map[string]string{"xml": string(p.Export()), "file": strings.TrimSpace(unsafeName.ReplaceAllString(p.Name, "")) + ".blueprint.xml"})
		}
	})
	mux.HandleFunc("POST /api/blueprint/import", func(w http.ResponseWriter, r *http.Request) {
		var q struct {
			Project Project `json:"project"`
			XML     string  `json:"xml"`
			Add     bool    `json:"add"`
		}
		if !read(w, r, &q) {
			return
		}
		out := map[string]any{"problems": []any{}}
		if bad := q.Project.Import([]byte(q.XML), q.Add); len(bad) > 0 {
			list := []map[string]any{}
			for _, b := range bad[:min(len(bad), 20)] {
				list = append(list, map[string]any{"line": b.Line, "text": b.Text})
			}
			out["problems"] = list
		} else {
			out["payload"], out["camera"], out["wiring"] = append([]wiring.Placed{}, q.Project.Payload...), q.Project.Rocket.Camera, q.Project.Wiring
		}
		reply(w, out)
	})
	mux.HandleFunc("POST /api/blueprint/arrange", func(w http.ResponseWriter, r *http.Request) {
		var g struct {
			wiring.Graph
			Order []string `json:"order"` // one step of every flow, optional
		}
		if read(w, r, &g) {
			reply(w, wiring.Arrange(g.Graph, g.Order...))
		}
	})
	mux.HandleFunc("POST /api/blueprint/guide", func(w http.ResponseWriter, r *http.Request) {
		var p Project
		if read(w, r, &p) {
			reply(w, map[string]string{"guide": p.Guide()})
		}
	})
	mux.HandleFunc("POST /api/blueprint/try", func(w http.ResponseWriter, r *http.Request) {
		var q struct {
			Project Project `json:"project"`
			Fault   string  `json:"fault"`
		}
		if !read(w, r, &q) {
			return
		}
		select {
		case s.checking <- struct{}{}:
			defer func() { <-s.checking }()
		default:
			problem(w, 409, errors.New("test flights are running, try again when they are done"))
			return
		}
		ctx, stop := context.WithTimeout(r.Context(), 3*time.Minute)
		defer stop()
		t, err := q.Project.Try(ctx, q.Fault)
		if err != nil {
			problem(w, 409, err)
			return
		}
		reply(w, t)
	})
}

// ReadProject reads a project file as the page saves it.
func ReadProject(data []byte) (Project, error) {
	var p Project
	err := json.Unmarshal(data, &p)
	if err == nil && p.Rocket.Motor == "" && p.Rocket.Engine == "" {
		err = errors.New("this is not a HopLab project")
	}
	return p, err
}
