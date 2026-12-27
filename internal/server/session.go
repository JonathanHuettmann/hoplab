// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"sync"
	"sync/atomic"
	"time"

	"github.com/bluenviron/gomavlib/v4/pkg/frame"

	"github.com/JonathanHuettmann/hoplab/internal/flightlog"
	"github.com/JonathanHuettmann/hoplab/internal/link"
	"github.com/JonathanHuettmann/hoplab/internal/sim"
	"github.com/JonathanHuettmann/hoplab/internal/wind"
	"github.com/JonathanHuettmann/hoplab/internal/wiring"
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
	Wind   *float64           `json:"wind,omitempty"`   // m/s at the ground, real flights only
	Engine *sim.Point         `json:"engine,omitempty"` // simulated flights with a throttled engine
}

// session is one connection to a rocket, simulated or real.
type session struct {
	kind     string // sim or real
	link     *link.Link
	flight   *sim.Flight
	cancel   context.CancelFunc
	channels []wiring.Channel
	wind     func() wind.State // of the launch site, real rockets only
	project  json.RawMessage   // as it was when the rocket went to the pad
	with     Conditions        // simulated flights only

	list []Point // checklist, does not change

	mu       sync.Mutex
	ticks    map[string]Tick
	stage    string    // starting, ready, flying, finished, failed
	zero     time.Time // end of the countdown, if one is running
	launched time.Time
	windAt   time.Time
	windNow  *float64
	bootT    float64
	track    []Sample
	first    int // how many old samples have been dropped, real rockets can stay connected for hours
	pace     pace
	rec      *flightlog.Recorder
	verbose  func(link.Event)
	frames   atomic.Int64 // messages of the rocket so far
	noted    float64      // when the values of the simulated engine were recorded last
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
	Count    float64          `json:"count"`    // s until launch, 0 without a countdown
	Wind     float64          `json:"wind"`     // m/s, chosen for a simulated flight
	Fault    string           `json:"fault"`    // failure being practised
	Hover    float64          `json:"hover"`    // m, on the tether, 0: a real flight
	Flight   string           `json:"flight"`   // recording of this connection
	Recorded string           `json:"recorded"` // why the recording does not go on, empty if it does
	Ticks    map[string]Tick  `json:"ticks"`    // points of the checklist that are done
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
		t = s.end()
	} else if !s.launched.IsZero() {
		t = st.Time - s.bootT
		if s.stage == "finished" && len(s.track) > 0 {
			t = s.track[len(s.track)-1].T
		}
	}
	count := 0.
	if !s.zero.IsZero() && s.stage == "ready" {
		count = max(.01, time.Until(s.zero).Seconds())
	}
	flight, recorded := "", ""
	if s.rec != nil {
		flight = s.rec.ID
		if err := s.rec.Problem(); err != nil {
			recorded = err.Error()
		}
	}
	return Status{s.kind, s.stage, st, t, len(s.events), s.first + len(s.track), s.channels, s.result, s.err, count, s.with.Wind, s.with.Fault, s.with.Hover, flight, recorded, s.ticks}
}

// maxTrack is one hour of samples.
const maxTrack = 90000

// end is the time of the last sample. The caller holds the lock.
func (s *session) end() float64 {
	if len(s.track) == 0 {
		return 0
	}
	return s.track[len(s.track)-1].T
}

// pace gives samples their time. The spacing follows the clock of the rocket, because Wi-Fi delivers the data in
// uneven bursts. That clock starts again when the rocket restarts, then the time of arrival counts.
type pace struct {
	clock, end       float64
	arrived, started time.Time
}

func (p *pace) next(clock float64, now time.Time) float64 {
	if p.arrived.IsZero() {
		p.arrived, p.started, p.clock = now, now, clock
		return 0
	}
	step, waited := clock-p.clock, now.Sub(p.arrived).Seconds()
	if step < 0 || step > waited+1 {
		step = max(waited, .001)
	}
	t := p.end + step
	if most := now.Sub(p.started).Seconds() + .5; t > most { // no data from the future
		t = max(p.end+.001, most-.5)
	}
	p.clock, p.arrived, p.end = clock, now, t
	return t
}

// hooks connects a link with this session.
func (s *session) hooks() link.Hooks {
	return link.Hooks{Event: s.onEvent, Sample: s.onSample, Frame: func(f frame.Frame, ours bool) {
		if ours {
			s.frames.Add(1)
		}
		if s.rec != nil {
			s.rec.Frame(f, ours)
		}
	}}
}

// onSample adds a line to the flight log.
func (s *session) onSample(st link.State) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.kind == "sim" && s.stage == "starting" && st.Phase == "READY" { // announced before we were connected
		s.ready()
	}
	t := st.Time - s.bootT
	if s.kind == "real" {
		t = s.pace.next(st.Time, time.Now())
	} else if s.stage != "flying" {
		return
	}
	if len(s.track) > 0 && t <= s.end() {
		return
	}
	if len(s.track) >= maxTrack {
		s.track = append([]Sample{}, s.track[maxTrack/10:]...)
		s.first += maxTrack / 10
	}
	p := sampleOf(t, st)
	if s.rec != nil {
		s.rec.Height(st.Height)
	}
	if s.flight != nil {
		if p.Engine = s.flight.Now.Load(); p.Engine != nil && s.rec != nil && t-s.noted >= .1 {
			s.noted = t
			for name, v := range engineValues(p.Engine) {
				s.rec.Put(1, name, *v)
			}
		}
	}
	if s.wind != nil {
		if now := time.Now(); now.Sub(s.windAt) > 500*time.Millisecond {
			s.windAt, s.windNow = now, nil
			if v := s.wind(); v.Connected {
				s.windNow = &v.Now
			}
		}
		p.Wind = s.windNow
	}
	s.track = append(s.track, p)
}

func (s *session) onEvent(e link.Event) {
	if s.verbose != nil {
		s.verbose(e)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.rec != nil {
		e.At = s.rec.Now()
	}
	if s.kind == "real" { // display only: no stages, time since connecting
		if e.Time = s.end(); len(s.events) < 20000 {
			s.events = append(s.events, e)
		}
		return
	}
	if e.Kind == "phase" && e.Text == "READY" {
		s.ready()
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

// ready means: the rocket waits for the launch command. From now on the simulation follows the wall clock.
func (s *session) ready() {
	if s.flight != nil {
		s.flight.Realtime.Store(true)
	}
	if s.stage == "starting" {
		s.stage = "ready"
	}
}

// countdown launches after a few seconds. Everybody sees it and everybody can hold it.
const countdown = 5 * time.Second

func (s *session) count() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.kind != "sim" {
		return errors.New("launching real rockets is disabled in this version")
	}
	if s.stage != "ready" {
		return errors.New("the rocket is not ready")
	}
	if !s.zero.IsZero() {
		return nil
	}
	zero := time.Now().Add(countdown)
	s.zero = zero
	time.AfterFunc(countdown, func() {
		s.mu.Lock()
		on := s.zero.Equal(zero)
		s.mu.Unlock()
		if on {
			s.launch()
		}
	})
	return nil
}

func (s *session) hold() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.zero = time.Time{}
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

// Conditions of an interactive flight.
type Conditions struct {
	Wind  float64  `json:"wind"`
	From  *float64 `json:"from"` // degrees, any direction if nil
	Seed  uint64   `json:"seed"`
	Fault string   `json:"fault"`
	Hover float64  `json:"hover"` // m, hover on a tether instead of a flight
	Time  float64  `json:"time"`  // s to hover
}

func (s *session) runSim(ctx context.Context) {
	done := make(chan sim.Result, 1)
	go func() { done <- s.flight.Run(ctx) }()
	// The simulator opens its telemetry port a moment after starting; the link keeps trying.
	l, err := link.TCP(fmt.Sprintf("127.0.0.1:%d", s.flight.TelemetryPort()), s.hooks())
	if err == nil {
		s.mu.Lock()
		s.link = l
		s.mu.Unlock()
	}
	r := <-done
	if s.rec != nil && r.Curve != "" { // before the recording is closed: then everything is there
		result, _ := json.Marshal(r)
		s.rec.Keep(map[string][]byte{flightlog.Steps: []byte(r.Steps), flightlog.Curve: []byte(r.Curve), flightlog.Result: result})
	}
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
	if s.rec != nil {
		s.rec.Close()
	}
}

// running tells whether a simulated rocket still needs the processor.
func (s *session) running() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.stage != "finished" && s.stage != "failed"
}

func (s *session) close() {
	s.hold()
	s.cancel()
	if s.kind == "real" && s.link != nil {
		s.link.Close()
		if s.rec != nil {
			s.rec.Close()
		}
	}
}

func conditions(c sim.Case, k Conditions) sim.Case {
	if k.Seed == 0 {
		k.Seed = 1
	}
	c = c.Vary(k.Seed, 1)
	w := math.Min(12, math.Max(0, k.Wind))
	a := math.Atan2(c.Wind[1], c.Wind[0])
	if k.From != nil {
		a = (*k.From + 180) * math.Pi / 180 // the vector points where the wind blows to
	}
	c.Wind, c.Gust = [2]float64{w * math.Cos(a), w * math.Sin(a)}, .2*w
	return c
}
