// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"errors"
	"net/http"
	"sync"
	"time"

	"github.com/JonathanHuettmann/hoplab/internal/sim"
)

// lamps is the lamp test of the igniter circuit. There is one for everybody, and it only knows the flight controller that it
// starts itself in the simulator. A connected real rocket has nothing to do with it.
type lamps struct {
	mu       sync.Mutex
	lamp     *sim.Lamp
	starting bool
	err      string
	seen     time.Time // when a page last asked
}

const lampIdle = time.Minute // without a page the simulator ends

func (s *Server) lampRoutes(mux *http.ServeMux) {
	x := &s.lamps
	mux.HandleFunc("GET /api/lamp", func(w http.ResponseWriter, r *http.Request) {
		x.mu.Lock()
		x.seen = time.Now()
		l := x.lamp
		v := struct {
			sim.LampStatus
			On       bool     `json:"on"`
			Starting bool     `json:"starting"`
			Problem  string   `json:"problem"`
			Faults   []string `json:"faults"`
		}{On: l != nil, Starting: x.starting, Problem: x.err, Faults: sim.LampFaults}
		x.mu.Unlock()
		if l != nil {
			v.LampStatus = l.Status()
		}
		reply(w, v)
	})
	mux.HandleFunc("POST /api/lamp/start", func(w http.ResponseWriter, r *http.Request) {
		x.mu.Lock()
		defer x.mu.Unlock()
		if x.lamp == nil && !x.starting {
			x.starting, x.err, x.seen = true, "", time.Now()
			go s.startLamp()
		}
		reply(w, true)
	})
	do := func(path string, f func(w http.ResponseWriter, r *http.Request, l *sim.Lamp) error) {
		mux.HandleFunc("POST /api/lamp/"+path, func(w http.ResponseWriter, r *http.Request) {
			x.mu.Lock()
			l := x.lamp
			x.mu.Unlock()
			err := errors.New("start the simulated flight controller first")
			if l != nil {
				err = f(w, r, l)
			}
			if err != nil {
				problem(w, 409, err)
				return
			}
			reply(w, true)
		})
	}
	do("set", func(w http.ResponseWriter, r *http.Request, l *sim.Lamp) error {
		var q struct {
			Contacts sim.Contacts `json:"contacts"`
			Fault    string       `json:"fault"`
		}
		if !read(w, r, &q) {
			return nil
		}
		return l.Set(q.Contacts, q.Fault)
	})
	do("press", func(_ http.ResponseWriter, _ *http.Request, l *sim.Lamp) error { return l.Press() })
	do("cut", func(_ http.ResponseWriter, _ *http.Request, l *sim.Lamp) error { return l.Cut() })
	do("test", func(_ http.ResponseWriter, _ *http.Request, l *sim.Lamp) error {
		if l.Status().Busy {
			return errors.New("the test is running")
		}
		go func() {
			s.Verbose.line("LAMP", "lamp test begins, simulated")
			l.Test(s.ctx)
			s.Verbose.line("LAMP", "lamp test %s", l.Status().Verdict)
		}()
		return nil
	})
	mux.HandleFunc("POST /api/lamp/end", func(w http.ResponseWriter, r *http.Request) {
		s.endLamp()
		reply(w, true)
	})
}

func (s *Server) startLamp() {
	x := &s.lamps
	l, err := sim.NewLamp(s.ctx)
	x.mu.Lock()
	x.lamp, x.starting = l, false
	if err != nil {
		x.err = err.Error()
	}
	x.mu.Unlock()
	if err != nil {
		return
	}
	t := time.NewTicker(5 * time.Second)
	defer t.Stop()
	for {
		select {
		case <-s.ctx.Done():
		case <-t.C:
		}
		x.mu.Lock()
		mine, idle := x.lamp == l, time.Since(x.seen) > lampIdle
		x.mu.Unlock()
		if !mine {
			return
		}
		if s.ctx.Err() != nil || idle && !l.Status().Busy {
			s.endLamp()
			return
		}
	}
}

func (s *Server) endLamp() {
	x := &s.lamps
	x.mu.Lock()
	l := x.lamp
	x.lamp = nil
	x.mu.Unlock()
	if l != nil {
		l.Close()
	}
}
