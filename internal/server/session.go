// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"context"
	"errors"
	"fmt"
	"math"
	"sync"
	"time"

	"github.com/mainlydesign/hoplab/internal/link"
	"github.com/mainlydesign/hoplab/internal/sim"
	"github.com/mainlydesign/hoplab/internal/wiring"
)

// Sample is one line of the flight log.
type Sample struct {
	T      float64            `json:"t"` // s after launch command
	Phase  string             `json:"phase"`
	Height float64            `json:"height"`
	Climb  float64            `json:"climb"`
	North  float64            `json:"north"`
	East   float64            `json:"east"`
	Roll   float64            `json:"roll"`
	Pitch  float64            `json:"pitch"`
	Yaw    float64            `json:"yaw"`
	Volts  float64            `json:"volts"`
	Amps   float64            `json:"amps"`
	Values map[string]float64 `json:"values,omitempty"`
}

// session is one connection to a rocket, simulated or real.
type session struct {
	kind     string // sim or real
	link     *link.Link
	flight   *sim.Flight
	cancel   context.CancelFunc
	channels []wiring.Channel

	mu       sync.Mutex
	stage    string    // starting, ready, flying, finished, failed
	begun    time.Time // real rockets: when the connection was opened
	launched time.Time
	bootT    float64
	track    []Sample
	events   []link.Event
	result   *sim.Result
	err      string
}

// Status is what the browser gets several times a second.
type Status struct {
	Kind     string           `json:"kind"`
	Stage    string           `json:"stage"`
	State    link.State       `json:"state"`
	T        float64          `json:"t"`
	Events   int              `json:"events"` // how many exist
	Samples  int              `json:"samples"`
	Channels []wiring.Channel `json:"channels"`
	Result   *sim.Result      `json:"result"`
	Error    string           `json:"error"`
}

func (s *session) status() Status {
	st := link.State{Values: map[string]float64{}}
	s.mu.Lock()
	l := s.link
	s.mu.Unlock()
	if l != nil {
		st = l.State()
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	t := 0.
	if s.kind == "real" {
		t = time.Since(s.begun).Seconds()
	} else if !s.launched.IsZero() {
		t = st.Time - s.bootT
		if s.stage == "finished" && len(s.track) > 0 {
			t = s.track[len(s.track)-1].T
		}
	}
	return Status{s.kind, s.stage, st, t, len(s.events), len(s.track), s.channels, s.result, s.err}
}

func (s *session) onEvent(e link.Event) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.kind == "real" { // display only: no stages, time since connecting
		if e.Time = time.Since(s.begun).Seconds(); len(s.events) < 2000 {
			s.events = append(s.events, e)
		}
		return
	}
	if e.Kind == "phase" && e.Text == "READY" {
		if s.flight != nil {
			s.flight.Realtime.Store(true)
		}
		if s.stage == "starting" {
			s.stage = "ready"
		}
	}
	// The flight begins when the rocket confirms the launch, not when the button is pressed
	if e.Kind == "phase" && e.Text == "SPOOL" && s.stage == "ready" {
		s.stage, s.launched, s.bootT = "flying", time.Now(), e.Time
	}
	e.Time -= s.bootT
	if s.launched.IsZero() {
		e.Time = 0
	}
	if len(s.events) < 2000 {
		s.events = append(s.events, e)
	}
}

func (s *session) launch() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.kind != "sim" {
		return errors.New("launching real rockets is disabled in this version")
	}
	if s.stage != "ready" {
		return errors.New("the rocket is not ready")
	}
	return s.link.Launch()
}

// record samples the telemetry 20 times a second while flying.
func (s *session) record(ctx context.Context) {
	tick := time.NewTicker(50 * time.Millisecond)
	defer tick.Stop()
	seen := -1.
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
		s.mu.Lock()
		if s.link != nil && (s.stage == "flying" || s.kind == "real") && len(s.track) < 72000 {
			st := s.link.State()
			t := st.Time - s.bootT
			if s.kind == "real" {
				if st.Time == seen {
					s.mu.Unlock()
					continue
				}
				seen, t = st.Time, time.Since(s.begun).Seconds()
			}
			if n := len(s.track); st.Connected && (n == 0 || t > s.track[n-1].T) {
				s.track = append(s.track, Sample{t, st.Phase, st.Height, st.Climb, st.North, st.East, st.Roll, st.Pitch, st.Yaw, st.Volts, st.Amps, st.Values})
			}
		}
		s.mu.Unlock()
	}
}

// Conditions of an interactive flight.
type Conditions struct {
	Wind  float64 `json:"wind"`
	Seed  uint64  `json:"seed"`
	Fault string  `json:"fault"`
}

func (s *session) runSim(ctx context.Context) {
	done := make(chan sim.Result, 1)
	go func() { done <- s.flight.Run(ctx) }()
	go s.record(ctx)
	// The simulator opens its telemetry port a moment after starting; the link keeps trying.
	l, err := link.TCP(fmt.Sprintf("127.0.0.1:%d", s.flight.TelemetryPort()), s.onEvent)
	if err == nil {
		s.mu.Lock()
		s.link = l
		s.mu.Unlock()
	}
	r := <-done
	time.Sleep(200 * time.Millisecond) // last messages
	s.mu.Lock()
	s.result = &r
	if s.stage = "finished"; r.Outcome == "error" {
		s.stage, s.err = "failed", r.Error
	}
	if err != nil {
		s.stage, s.err = "failed", err.Error()
	}
	s.mu.Unlock()
	s.cancel()
	if l != nil {
		l.Close()
	}
}

// running tells whether a simulated rocket still needs the processor.
func (s *session) running() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.stage != "finished" && s.stage != "failed"
}

func (s *session) close() {
	s.cancel()
	if s.kind == "real" && s.link != nil {
		s.link.Close()
	}
}

func conditions(c sim.Case, k Conditions) sim.Case {
	if k.Seed == 0 {
		k.Seed = 1
	}
	c = c.Vary(k.Seed, 1)
	w := math.Min(12, math.Max(0, k.Wind))
	a := math.Atan2(c.Wind[1], c.Wind[0])
	c.Wind, c.Gust = [2]float64{w * math.Cos(a), w * math.Sin(a)}, .2*w
	return c
}
