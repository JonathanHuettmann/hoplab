// SPDX-License-Identifier: GPL-3.0-or-later

// Package stand runs a thrust test: it takes one motor through steps of throttle while somebody holds a button, and
// notes thrust, voltage and current. The stand itself is described in docs/thrust-stand.md.
package stand

import (
	"context"
	"errors"
	"fmt"
	"math"
	"sync"
	"time"
)

const (
	Gravity  = 9.80665
	Released = 600 * time.Millisecond // without a sign of the button the motor stops
	silent   = time.Second            // without a value of the load cell, or of the flight controller
	tick     = 50 * time.Millisecond
	still    = 1500 * time.Millisecond // measuring without thrust, before and after
	settle   = 1500 * time.Millisecond // after each change of throttle
	measure  = 2500 * time.Millisecond
	calm     = 2 * time.Second // the propeller runs down
	most     = 40.             // N, the load cell takes 49
)

// Steps are the throttles in %.
var Steps = []float64{30, 40, 50, 60, 70, 85, 100}

// Motor is what turns. Stop may be called more than once.
type Motor interface {
	Start(throttle float64) error
	Throttle(throttle float64) error
	Stop()
}

// Now is one look at the instruments. Ages in s.
type Now struct {
	Force, ForceAge      float64 // N
	Volts, Amps, LinkAge float64
}

// Row is the result of one step.
type Row struct {
	Throttle float64 `json:"throttle"` // %
	Grams    float64 `json:"grams"`
	Spread   float64 `json:"spread"` // g, standard deviation of single values
	Volts    float64 `json:"volts"`
	Amps     float64 `json:"amps"`
	Count    int     `json:"count"` // values of the load cell
}

// Point is one line of the raw data.
type Point struct {
	T        float64 `json:"t"` // s
	Throttle float64 `json:"throttle"`
	Force    float64 `json:"force"` // N, zero already taken off
	Volts    float64 `json:"volts"`
	Amps     float64 `json:"amps"`
}

// Run is one test.
type Run struct {
	Rows  []Row   `json:"rows"`
	Drift float64 `json:"drift"` // g, how far zero has moved
	Ended string  `json:"ended"` // why it ended early, empty for a complete test
	Raw   []Point `json:"raw"`
}

func (r Run) Complete() bool { return r.Ended == "" && len(r.Rows) == len(Steps) }

// Status is shown while the test runs.
type Status struct {
	Phase    string  `json:"phase"`    // zero, spin, after
	Step     int     `json:"step"`     // from 0
	Throttle float64 `json:"throttle"` // %
	Force    float64 `json:"force"`    // N
	Volts    float64 `json:"volts"`
	Amps     float64 `json:"amps"`
	Rows     []Row   `json:"rows"`
	Left     float64 `json:"left"` // s
}

// Test is a run that is going on.
type Test struct {
	Cells int
	Look  func() Now

	mu   sync.Mutex
	held time.Time
	st   Status
}

// Hold says that the button is still pressed.
func (t *Test) Hold() {
	t.mu.Lock()
	t.held = time.Now()
	t.mu.Unlock()
}

func (t *Test) Status() Status {
	t.mu.Lock()
	defer t.mu.Unlock()
	s := t.st
	s.Rows = append([]Row{}, s.Rows...)
	return s
}

// Duration of a complete test.
func Duration() time.Duration {
	return 2*still + calm + time.Duration(len(Steps))*(settle+measure)
}

type sum struct{ n, v, vv float64 }

func (s *sum) add(v float64) { s.n++; s.v += v; s.vv += v * v }
func (s sum) mean() float64  { return s.v / math.Max(1, s.n) }
func (s sum) spread() float64 {
	return math.Sqrt(math.Max(0, s.vv/math.Max(1, s.n)-s.mean()*s.mean()))
}

// Check says why a test must not begin.
func Check(n Now, cells int) error {
	switch {
	case n.ForceAge > silent.Seconds():
		return errors.New("the load cell sends no values")
	case n.LinkAge < 0 || n.LinkAge > silent.Seconds():
		return errors.New("the flight controller does not answer")
	case n.Volts < 1:
		return errors.New("the flight controller does not measure the battery")
	case n.Volts < 3.5*float64(cells):
		return fmt.Errorf("the battery has only %.1f V, charge it first", n.Volts)
	case n.Volts > 4.4*float64(cells):
		return fmt.Errorf("%.1f V do not fit a battery with %d cells", n.Volts, cells)
	}
	return nil
}

// Run does the test. Whatever happens, the motor is stopped at the end.
func (t *Test) Run(ctx context.Context, m Motor) Run {
	defer m.Stop()
	t.Hold()
	var out Run
	begin, zero, lastForce := time.Now(), 0., math.NaN()
	total := Duration().Seconds()
	now := Now{}
	// during looks at the instruments for a while. It returns why the test has to end.
	during := func(d time.Duration, turning bool, each func(n Now, fresh bool)) string {
		clock := time.NewTicker(tick)
		defer clock.Stop()
		for end := time.Now().Add(d); time.Now().Before(end); {
			select {
			case <-ctx.Done():
				return "stopped"
			case <-clock.C:
			}
			now = t.Look()
			t.mu.Lock()
			held := time.Since(t.held)
			t.st.Force, t.st.Volts, t.st.Amps, t.st.Left = now.Force-zero, now.Volts, now.Amps, math.Max(0, total-time.Since(begin).Seconds())
			throttle := t.st.Throttle
			t.mu.Unlock()
			pull := now.Force - zero
			switch {
			case turning && held > Released:
				return "the button was released"
			case now.ForceAge > silent.Seconds():
				return "the load cell sends no values"
			case now.LinkAge < 0 || now.LinkAge > silent.Seconds():
				return "the flight controller does not answer"
			case turning && now.Volts < 3*float64(t.Cells):
				return "the battery is empty"
			case turning && math.Abs(pull) > most:
				return "too much force for the load cell"
			}
			out.Raw = append(out.Raw, Point{round(time.Since(begin).Seconds(), 3), throttle, round(pull, 3), now.Volts, now.Amps})
			if each != nil {
				each(now, now.Force != lastForce) // the load cell is slower than this loop
			}
			lastForce = now.Force
		}
		return ""
	}
	set := func(phase string, step int, throttle float64) {
		t.mu.Lock()
		t.st.Phase, t.st.Step, t.st.Throttle = phase, step, throttle
		t.mu.Unlock()
	}

	set("zero", 0, 0)
	var before, after sum
	if out.Ended = during(still, true, func(n Now, fresh bool) { before.add(n.Force) }); out.Ended != "" {
		return out
	}
	zero = before.mean()
	for i, throttle := range Steps {
		set("spin", i, throttle)
		var err error
		if i == 0 {
			err = m.Start(throttle)
		} else {
			err = m.Throttle(throttle)
		}
		if err != nil {
			out.Ended = err.Error()
			break
		}
		if out.Ended = during(settle, true, nil); out.Ended != "" {
			break
		}
		if pull := now.Force - zero; pull < -.5 {
			out.Ended = "the force points the wrong way: check propeller, direction of rotation and calibration"
			break
		}
		var force, volts, amps sum
		if out.Ended = during(measure, true, func(n Now, fresh bool) {
			if fresh {
				force.add(n.Force - zero)
			}
			volts.add(n.Volts)
			amps.add(n.Amps)
		}); out.Ended != "" {
			break
		}
		out.Rows = append(out.Rows, Row{throttle, round(force.mean()/Gravity*1000, 1), round(force.spread()/Gravity*1000, 1), round(volts.mean(), 2), round(amps.mean(), 2), int(force.n)})
		t.mu.Lock()
		t.st.Rows = append([]Row{}, out.Rows...)
		t.mu.Unlock()
	}
	m.Stop()
	set("after", len(out.Rows), 0)
	if out.Ended != "" {
		return out
	}
	if out.Ended = during(calm, false, nil); out.Ended == "" {
		out.Ended = during(still, false, func(n Now, fresh bool) { after.add(n.Force) })
	}
	out.Drift = round((after.mean()-zero)/Gravity*1000, 1)
	if out.Ended == "" && math.Abs(out.Drift) > 30 {
		out.Ended = "zero has moved: something is loose or a cable pulls"
	}
	return out
}

func round(v float64, digits int) float64 {
	p := math.Pow(10, float64(digits))
	return math.Round(v*p) / p
}

// Table averages complete runs into the thrust test of a drive: throttle in %, thrust in g, voltage in V, current in A.
func Table(runs []Run) ([][4]float64, error) {
	if len(runs) == 0 {
		return nil, errors.New("choose at least one complete run")
	}
	out := make([][4]float64, len(Steps))
	for _, r := range runs {
		if !r.Complete() {
			return nil, errors.New("one of the runs is not complete")
		}
		for i, x := range r.Rows {
			for k, v := range []float64{x.Throttle, x.Grams, x.Volts, x.Amps} {
				out[i][k] += v / float64(len(runs))
			}
		}
	}
	for i := range out {
		for k, digits := range []int{0, 0, 2, 2} {
			out[i][k] = round(out[i][k], digits)
		}
	}
	return out, nil
}
