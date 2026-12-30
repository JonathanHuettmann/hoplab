// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"context"
	"errors"
	"net/http"
	"slices"
	"sync"

	"github.com/JonathanHuettmann/hoplab/internal/link"
	"github.com/JonathanHuettmann/hoplab/internal/stand"
	"github.com/JonathanHuettmann/hoplab/parts"
)

// turning is the motor check: every motor for a moment, slowly, without propellers. There is one, whatever project is open.
type turning struct {
	mu   sync.Mutex
	turn *stand.Turn
	desk *desk // whose page has to stay open
	stop context.CancelFunc
	rows []stand.Turned // of the latest check
	err  string         // why it ended early
}

// turnRoutes turns real motors, but only without propellers: 10 % throttle and 2 s at most, see package stand.
func (s *Server) turnRoutes(mux *http.ServeMux) {
	x := &s.turning
	mux.HandleFunc("GET /api/motors", func(w http.ResponseWriter, r *http.Request) {
		d := s.desk(r)
		v := struct {
			Ready   string         `json:"ready"` // why no motor may turn, empty if one may
			Volts   float64        `json:"volts"`
			Running bool           `json:"running"`
			Mine    bool           `json:"mine"`
			Motor   int            `json:"motor"` // turns now
			Rows    []stand.Turned `json:"rows"`
			Error   string         `json:"error"`
			Steps   []float64      `json:"steps"`
			Seconds float64        `json:"seconds"`
		}{Steps: stand.TurnSteps, Seconds: stand.TurnTime.Seconds()}
		x.mu.Lock()
		t := x.turn
		v.Rows, v.Error, v.Mine = append([]stand.Turned{}, x.rows...), x.err, t != nil && x.desk == d
		x.mu.Unlock()
		if t != nil {
			if v.Mine {
				t.Hold()
			}
			st := t.Status()
			v.Running, v.Motor, v.Rows = true, st.Motor, st.Rows
			reply(w, v)
			return
		}
		l, cells, err := s.mayCheck(d)
		if err == nil {
			v.Volts = l.State().Volts
			err = stand.CheckTurn(turnLook(l), cells)
		}
		if err != nil {
			v.Ready = err.Error()
		}
		reply(w, v)
	})
	mux.HandleFunc("POST /api/motors/start", func(w http.ResponseWriter, r *http.Request) {
		var q struct {
			Motor    int     `json:"motor"` // 0: all, one after the other
			Throttle float64 `json:"throttle"`
			Safe     bool    `json:"safe"` // propellers are off
		}
		if !read(w, r, &q) {
			return
		}
		if err := s.startTurn(s.desk(r), q.Motor, q.Throttle, q.Safe); err != nil {
			problem(w, 409, err)
			return
		}
		reply(w, true)
	})
	mux.HandleFunc("POST /api/motors/stop", func(w http.ResponseWriter, r *http.Request) { // for everybody
		x.mu.Lock()
		if x.stop != nil {
			x.stop()
		}
		x.mu.Unlock()
		reply(w, true)
	})
}

func turnLook(l *link.Link) stand.Now {
	st := l.State()
	return stand.Now{Volts: st.Volts, Amps: st.Amps, LinkAge: st.Age}
}

// mayCheck returns the flight controller whose motors this desk may turn, and the cells of its battery.
func (s *Server) mayCheck(d *desk) (*link.Link, int, error) {
	c, l, err := s.real(d)
	if err != nil {
		return nil, 0, err
	}
	if err := s.mayTurn(d); err != nil {
		return nil, 0, err
	}
	list, _ := parts.Load(parts.Dir())
	return l, parts.Kit(list, parse(c.project).Rocket).Battery.Cells, l.Ready()
}

func (s *Server) startTurn(d *desk, motor int, throttle float64, safe bool) error {
	switch {
	case !safe:
		return errors.New("take the propellers off first")
	case motor < 0 || motor > 4:
		return errors.New("motors have the numbers 1 to 4")
	case !slices.Contains(stand.TurnSteps, throttle):
		return errors.New("this throttle is not allowed here")
	}
	l, cells, err := s.mayCheck(d)
	if err != nil {
		return err
	}
	if err := stand.CheckTurn(turnLook(l), cells); err != nil {
		return err
	}
	motors := []int{motor}
	if motor == 0 {
		motors = []int{1, 2, 3, 4}
	}
	x := &s.turning
	x.mu.Lock()
	defer x.mu.Unlock()
	if x.turn != nil {
		return errors.New("a test is already running")
	}
	ctx, stop := context.WithCancel(s.ctx)
	t := &stand.Turn{Cells: cells, Look: func() stand.Now { return turnLook(l) }, Motor: func(n int) (stand.Motor, error) {
		m, err := l.Motor(n)
		if err != nil {
			return nil, err
		}
		return m, nil
	}}
	t.Hold()
	x.turn, x.desk, x.stop, x.rows, x.err = t, d, stop, nil, ""
	go func() {
		defer stop()
		s.Verbose.line("MOTORS", "motors %v at %.0f %% without propellers", motors, throttle)
		why := t.Run(ctx, motors, throttle)
		s.Verbose.line("MOTORS", "motors stopped. %s", why)
		x.mu.Lock()
		x.turn, x.desk, x.stop, x.rows, x.err = nil, nil, nil, t.Status().Rows, why
		x.mu.Unlock()
	}()
	return nil
}
