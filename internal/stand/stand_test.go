// SPDX-License-Identifier: GPL-3.0-or-later

package stand

import (
	"context"
	"math"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"
)

// rig is a stand with a motor that pulls 11 N at full throttle.
type rig struct {
	mu       sync.Mutex
	throttle float64
	starts   int
	stopped  bool
	change   func(n *Now, throttle float64, t time.Duration)
	begin    time.Time
}

func (r *rig) set(t float64) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.throttle = t
}
func (r *rig) Start(t float64) error    { r.starts++; r.set(t); return nil }
func (r *rig) Throttle(t float64) error { r.set(t); return nil }
func (r *rig) Stop()                    { r.set(0); r.stopped = true }
func (r *rig) look() Now {
	r.mu.Lock()
	defer r.mu.Unlock()
	u, since := r.throttle/100, time.Since(r.begin)
	n := Now{Force: .7 + 11*(.35*u+.65*u*u) + .01*math.Sin(float64(since.Milliseconds())), Volts: 16.6 - 2*u, Amps: 30 * u * u}
	if r.change != nil {
		r.change(&n, r.throttle, since)
	}
	return n
}

func run(t *testing.T, hold time.Duration, change func(n *Now, throttle float64, t time.Duration)) (Run, *rig, time.Duration) {
	t.Helper()
	var out Run
	r := &rig{change: change}
	var took time.Duration
	synctest.Test(t, func(t *testing.T) {
		r.begin = time.Now()
		x := &Test{Cells: 4, Look: r.look}
		ctx, stop := context.WithCancel(t.Context())
		defer stop()
		go func() {
			for ctx.Err() == nil && time.Since(r.begin) < hold {
				x.Hold()
				select {
				case <-ctx.Done():
				case <-time.After(100 * time.Millisecond):
				}
			}
		}()
		out = x.Run(ctx, r)
		took = time.Since(r.begin)
	})
	if !r.stopped || r.throttle != 0 {
		t.Error("the motor was not stopped")
	}
	return out, r, took
}

func TestRun(t *testing.T) {
	out, r, took := run(t, time.Minute, nil)
	if !out.Complete() || r.starts != 1 || math.Abs(out.Drift) > 3 || (took-Duration()).Abs() > time.Second {
		t.Fatalf("%+v in %s, %d starts", out.Rows, took, r.starts)
	}
	if last := out.Rows[len(out.Rows)-1]; math.Abs(last.Grams-1121.7) > 3 || math.Abs(last.Volts-14.6) > .01 || math.Abs(last.Amps-30) > .1 || last.Count < 20 {
		t.Errorf("full throttle: %+v", last)
	}
	table, err := Table([]Run{out, out})
	if err != nil || table[6][0] != 100 || table[6][2] != 14.6 {
		t.Error(table, err)
	}
}

// Everything that has to stop the motor, and how soon.
func TestStops(t *testing.T) {
	at := 9 * time.Second // in the second step
	for name, c := range map[string]struct {
		hold   time.Duration
		change func(n *Now, throttle float64, t time.Duration)
		want   string
		most   time.Duration
	}{
		"released":        {at, nil, "released", at + Released + 200*time.Millisecond},
		"never held":      {0, nil, "released", Released + 200*time.Millisecond},
		"load cell quiet": {time.Minute, func(n *Now, _ float64, t time.Duration) { n.ForceAge = max(0, (t - at).Seconds()) }, "load cell", at + 1200*time.Millisecond},
		"link lost":       {time.Minute, func(n *Now, _ float64, t time.Duration) { n.LinkAge = max(0, (t - at).Seconds()) }, "does not answer", at + 1200*time.Millisecond},
		"battery empty": {time.Minute, func(n *Now, _ float64, t time.Duration) {
			if t > at {
				n.Volts = 11
			}
		}, "battery", at + 200*time.Millisecond},
		"too strong": {time.Minute, func(n *Now, _ float64, t time.Duration) {
			if t > at {
				n.Force = 45
			}
		}, "too much", at + 200*time.Millisecond},
		"wrong way": {time.Minute, func(n *Now, u float64, _ time.Duration) { n.Force = .7 - u/20 }, "wrong way", 4 * time.Second},
	} {
		out, _, took := run(t, c.hold, c.change)
		if !strings.Contains(out.Ended, c.want) || took > c.most || out.Complete() {
			t.Errorf("%s: %q after %s", name, out.Ended, took)
		}
	}
	out, _, _ := run(t, time.Minute, func(n *Now, u float64, t time.Duration) {
		if u == 0 && t > 10*time.Second {
			n.Force += 1
		}
	})
	if !strings.Contains(out.Ended, "zero") {
		t.Error("moved zero:", out.Ended, out.Drift)
	}
	if _, err := Table([]Run{out}); err == nil {
		t.Error("an incomplete run was accepted")
	}
}

func TestCheck(t *testing.T) {
	good := Now{Force: 1, Volts: 16}
	if err := Check(good, 4); err != nil {
		t.Error(err)
	}
	for _, change := range []func(*Now){func(n *Now) { n.ForceAge = 2 }, func(n *Now) { n.LinkAge = 2 }, func(n *Now) { n.LinkAge = -1 }, func(n *Now) { n.Volts = 0 }, func(n *Now) { n.Volts = 13 }, func(n *Now) { n.Volts = 25 }} {
		n := good
		if change(&n); Check(n, 4) == nil {
			t.Errorf("%+v was accepted", n)
		}
	}
}
