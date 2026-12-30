// SPDX-License-Identifier: GPL-3.0-or-later

package stand

import (
	"context"
	"errors"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"
)

// spins notes which motor turned when.
type spins struct {
	mu    sync.Mutex
	on    int
	most  float64
	order []int
	took  time.Duration
	since time.Time
	busy  time.Time // the flight controller is not ready before
}

type spin struct {
	s *spins
	n int
}

func (m spin) Start(t float64) error {
	m.s.mu.Lock()
	defer m.s.mu.Unlock()
	if m.s.on != 0 {
		return errors.New("two motors at once")
	}
	m.s.on, m.s.most, m.s.since = m.n, max(m.s.most, t), time.Now()
	m.s.order = append(m.s.order, m.n)
	return nil
}
func (m spin) Throttle(float64) error { return nil }
func (m spin) Stop() {
	m.s.mu.Lock()
	defer m.s.mu.Unlock()
	if m.s.on == m.n {
		m.s.on, m.s.busy = 0, time.Now().Add(2*time.Second)
		m.s.took = max(m.s.took, time.Since(m.s.since))
	}
}

func turn(t *testing.T, motors []int, throttle float64, look func(n *Now, on int), watch time.Duration) (why string, s *spins, st TurnStatus) {
	synctest.Test(t, func(t *testing.T) {
		s = &spins{}
		x := &Turn{Cells: 4, Motor: func(n int) (Motor, error) {
			if time.Now().Before(s.busy) {
				return nil, errors.New("not while the motors are armed")
			}
			return spin{s, n}, nil
		}, Look: func() Now {
			s.mu.Lock()
			defer s.mu.Unlock()
			n := Now{ForceAge: 99, Volts: 16.5, Amps: .5}
			if s.on != 0 {
				n.Amps = .8
			}
			if look != nil {
				look(&n, s.on)
			}
			return n
		}}
		ctx, stop := context.WithCancel(t.Context())
		go func() {
			for end := time.Now().Add(watch); time.Now().Before(end) && ctx.Err() == nil; time.Sleep(200 * time.Millisecond) {
				x.Hold()
			}
		}()
		why = x.Run(ctx, motors, throttle)
		stop()
		time.Sleep(time.Second) // the page notices
		st = x.Status()
	})
	return
}

func TestTurn(t *testing.T) {
	why, s, st := turn(t, []int{1, 2, 3, 4}, 5, nil, time.Minute)
	if why != "" || len(st.Rows) != 4 || s.on != 0 || s.most != 5 || s.took > TurnTime+200*time.Millisecond {
		t.Fatal(why, st, s.on, s.most, s.took)
	}
	for i, r := range st.Rows {
		if r.Motor != i+1 || s.order[i] != i+1 || !r.Done || r.Rest != .5 || r.Amps != .8 {
			t.Errorf("%+v", r)
		}
	}
	if why, s, _ := turn(t, []int{3}, 10, nil, time.Minute); why != "" || len(s.order) != 1 || s.order[0] != 3 {
		t.Error(why, s.order)
	}
}

// Every fault stops the motor, and the ones after it do not begin.
func TestTurnStops(t *testing.T) {
	for want, c := range map[string]struct {
		throttle float64
		watch    time.Duration
		look     func(n *Now, on int)
		turned   int
	}{
		"at most":         {11, time.Minute, nil, 0},
		"page was closed": {5, 300 * time.Millisecond, nil, 1},
		"does not answer": {5, time.Minute, func(n *Now, on int) {
			if on == 2 {
				n.LinkAge = 2
			}
		}, 2},
		"far too much": {5, time.Minute, func(n *Now, on int) {
			if on == 1 {
				n.Amps = 4
			}
		}, 1},
		"measure the battery": {5, time.Minute, func(n *Now, _ int) { n.Volts = 0 }, 0},
		"battery is empty": {5, time.Minute, func(n *Now, on int) {
			if on == 1 {
				n.Volts = 13
			}
		}, 1},
	} {
		why, s, st := turn(t, []int{1, 2, 3, 4}, c.throttle, c.look, c.watch)
		if !strings.Contains(why, want) || s.on != 0 || len(s.order) != c.turned {
			t.Errorf("%s: %q, on %d, turned %v", want, why, s.on, s.order)
		}
		if n := len(st.Rows); n > 0 && st.Rows[n-1].Done {
			t.Errorf("%s: the last motor counts as done", want)
		}
	}
}
