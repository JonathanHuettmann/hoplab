// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"cmp"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"time"
)

// space is a project that is open on at least one computer. Everybody in it works on the same rocket: the same build and
// wiring, the same test flights and the same launch pad, simulated or real. Only looking back at a flight is private.
type space struct {
	id      string
	n       int // grows with every change, so that nobody overwrites a change they have not seen
	project json.RawMessage
	by      string // who made the last change
	mark    string // fingerprint of what matters for a flight

	session *session // rocket on the pad
	at      string   // address or port of a real rocket
	control *desk    // may launch and clear the pad
	check   *check
	left    time.Time // when the last page was closed
}

// person is somebody who has the project open.
type person struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	You     bool   `json:"you"`
	Control bool   `json:"control"` // has launch control
}

// spaceView is what a page gets to know about the project it has open.
type spaceView struct {
	ID     string   `json:"id"`
	People []person `json:"people"`
	Fresh  bool     `json:"fresh"` // the last check belongs to the project as it is now
	Real   *place   `json:"real"`  // the real rocket, if it is connected to another project
}

type place struct {
	At      string `json:"at"`
	Project string `json:"project"`
	Name    string `json:"name"`
}

var (
	errNoSpace  = errors.New("open a project first")
	errOutdated = errors.New("somebody was faster")
)

// awayAfter is how long launch control stays with somebody whose pages are all closed.
const awayAfter = 20 * time.Second

// fingerprint covers everything that changes how the rocket flies. The name and the places of blocks do not.
func fingerprint(p Project) string {
	p.Name = "" // Project does not know the places of blocks
	b, _ := json.Marshal(p)
	h := sha256.Sum256(b)
	return hex.EncodeToString(h[:8])
}

func (x *space) read() Project { return parse(x.project) }

func parse(raw json.RawMessage) (p Project) {
	json.Unmarshal(raw, &p)
	return p
}

// enter puts a desk into a project and loads it if nobody had it open.
func (s *Server) enter(d *desk, id string) (*space, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	x := s.spaces[id]
	if x == nil {
		l, err := s.Store.Live(id)
		if err != nil {
			return nil, err
		}
		x = &space{id: id, n: l.N, project: l.Project, by: l.By, left: time.Now()}
		x.mark = fingerprint(x.read())
		s.spaces[id] = x
	}
	if d.space != nil && d.space != x && d.space.control == d {
		d.space.control = nil
	}
	d.space = x
	return x, nil
}

// people lists who has the project open. The caller holds the lock.
func (s *Server) people(x *space, you *desk) []person {
	out := []person{}
	for _, d := range s.desks {
		if d.space == x && d.streams > 0 {
			out = append(out, person{d.id, d.name, d == you, x.control == d})
		}
	}
	slices.SortFunc(out, func(a, b person) int { return cmp.Or(cmp.Compare(a.Name, b.Name), cmp.Compare(a.ID, b.ID)) })
	return out
}

func (s *Server) view(d *desk) *spaceView {
	s.mu.Lock()
	defer s.mu.Unlock()
	x := d.space
	if x == nil {
		return nil
	}
	v := &spaceView{ID: x.id, People: s.people(x, d), Fresh: x.check != nil && x.check.mark == x.mark}
	if o := s.realAt(); o != nil && o != x {
		v.Real = &place{o.at, o.id, o.read().Name}
	}
	return v
}

// realAt is the project the real rocket is connected to. The caller holds the lock.
func (s *Server) realAt() *space {
	for _, x := range s.spaces {
		if x.session != nil && x.session.kind == "real" {
			return x
		}
	}
	return nil
}

// steer tells whether a desk may launch and clear the pad. Launch control is with whoever put the rocket there. It is free
// when nobody has it or when that computer is gone. The caller holds the lock.
func (x *space) steer(d *desk) error {
	c := x.control
	if c == nil || c == d || c.space != x || c.streams == 0 && time.Since(c.seen) > awayAfter {
		x.control = d
		return nil
	}
	return fmt.Errorf("%s has launch control", cmp.Or(c.name, "another computer"))
}

// put places a rocket on the pad of a project and closes the one that stood there.
func (s *Server) put(x *space, d *desk, n *session, at string) {
	s.mu.Lock()
	old := x.session
	x.session, x.at, x.control = n, at, d
	s.mu.Unlock()
	if old != nil {
		old.close()
	}
}

// rest clears up projects nobody has open. A real rocket stays connected, its data must not get lost.
// The caller holds the lock.
func (s *Server) rest() {
	for id, x := range s.spaces {
		open := false
		for _, d := range s.desks {
			open = open || d.space == x && (d.streams > 0 || time.Since(d.seen) < 2*time.Minute)
		}
		if open {
			x.left = time.Now()
		}
		if open || x.session != nil && x.session.kind == "real" {
			continue
		}
		if x.session != nil && x.session.running() {
			x.session.cancel()
			x.session = nil
		}
		if time.Since(x.left) > 12*time.Hour && (x.check == nil || !x.check.status().Running) {
			delete(s.spaces, id)
		}
	}
}

// spaceRoutes is how a page opens a project and changes it together with others.
func (s *Server) spaceRoutes(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/space/open", func(w http.ResponseWriter, r *http.Request) {
		var q struct {
			ID      string          `json:"id"`
			Project json.RawMessage `json:"project"` // starts a new project if there is no id
			By      string          `json:"by"`
		}
		if !read(w, r, &q) {
			return
		}
		if q.ID == "" {
			l, err := s.Store.Create(q.Project, q.By)
			if err != nil {
				problem(w, 400, err)
				return
			}
			q.ID = l.ID
		}
		d := s.desk(r)
		x, err := s.enter(d, q.ID)
		if err != nil {
			problem(w, 404, err)
			return
		}
		s.mu.Lock()
		defer s.mu.Unlock()
		d.name = clean(q.By, 40)
		reply(w, map[string]any{"id": x.id, "n": x.n, "project": x.project})
	})
	mux.HandleFunc("POST /api/space/name", func(w http.ResponseWriter, r *http.Request) {
		var q struct {
			Name string `json:"name"`
		}
		if !read(w, r, &q) {
			return
		}
		d := s.desk(r)
		s.mu.Lock()
		d.name = clean(q.Name, 40)
		s.mu.Unlock()
		reply(w, true)
	})
	// A change is only taken if it is based on the newest state. Otherwise the page gets that state, puts its own change
	// on top and tries again.
	mux.HandleFunc("POST /api/space/change", func(w http.ResponseWriter, r *http.Request) {
		var q struct {
			ID      string          `json:"id"`
			N       int             `json:"n"`
			Project json.RawMessage `json:"project"`
		}
		if !read(w, r, &q) {
			return
		}
		d := s.desk(r)
		s.mu.Lock()
		defer s.mu.Unlock()
		x := d.space
		if x == nil || x.id != q.ID {
			problem(w, 409, errNoSpace)
			return
		}
		if q.N != x.n {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(409)
			json.NewEncoder(w).Encode(map[string]any{"error": errOutdated.Error(), "n": x.n, "project": x.project})
			return
		}
		l, err := s.Store.Change(Live{ID: x.id, N: x.n + 1, Project: q.Project, By: d.name})
		if err != nil {
			problem(w, 400, err)
			return
		}
		x.n, x.project, x.by = l.N, l.Project, l.By
		x.mark = fingerprint(x.read())
		reply(w, map[string]any{"n": x.n})
	})
	mux.HandleFunc("POST /api/space/control", func(w http.ResponseWriter, r *http.Request) {
		d := s.desk(r)
		s.mu.Lock()
		defer s.mu.Unlock()
		if d.space == nil {
			problem(w, 409, errNoSpace)
			return
		}
		d.space.control = d
		reply(w, true)
	})
}
