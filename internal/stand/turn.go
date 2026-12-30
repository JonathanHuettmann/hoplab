// SPDX-License-Identifier: GPL-3.0-or-later

package stand

import (
	"context"
	"fmt"
	"math"
	"sync"
	"time"
)

// This file turns the motors one after the other without propellers, slowly and for a moment, to see whether the right one
// turns and in the right direction.

const (
	TurnTime = 2 * time.Second
	TurnMost = 10.                     // %, never faster
	watched  = 1500 * time.Millisecond // without a sign of the page the motor stops
	between  = time.Second             // so that one can tell the motors apart
	again    = 6 * time.Second         // the flight controller needs a moment to disarm after each motor
	jam      = 3.                      // A more than at rest: a propeller, or something is stuck
)

// TurnSteps are the throttles in % to choose from.
var TurnSteps = []float64{5, 7, 10}

// Turned is one motor that has turned.
type Turned struct {
	Motor    int     `json:"motor"`
	Throttle float64 `json:"throttle"` // %
	Rest     float64 `json:"rest"`     // A before
	Amps     float64 `json:"amps"`     // A at most
	Done     bool    `json:"done"`     // for the whole time
}

// TurnStatus is shown while motors turn. Motor is 0 between two of them.
type TurnStatus struct {
	Motor int      `json:"motor"`
	Rows  []Turned `json:"rows"`
}

// Turn is a motor check that is going on.
type Turn struct {
	Cells int
	Look  func() Now
	Motor func(n int) (Motor, error)

	mu   sync.Mutex
	held time.Time
	st   TurnStatus
}

// Hold says that somebody is still looking at the page.
func (t *Turn) Hold() {
	t.mu.Lock()
	t.held = time.Now()
	t.mu.Unlock()
}

func (t *Turn) Status() TurnStatus {
	t.mu.Lock()
	defer t.mu.Unlock()
	return TurnStatus{t.st.Motor, append([]Turned{}, t.st.Rows...)}
}

// CheckTurn says why no motor must turn.
func CheckTurn(n Now, cells int) error {
	n.ForceAge = 0 // there is no load cell
	return Check(n, cells)
}

// Run turns the motors one after the other. It returns why it ended early, empty if it did not.
func (t *Turn) Run(ctx context.Context, motors []int, throttle float64) string {
	if !(throttle > 0 && throttle <= TurnMost) {
		return fmt.Sprintf("without propellers the motors turn at %.0f %% at most", TurnMost)
	}
	t.Hold()
	for i, n := range motors {
		if i > 0 {
			if why := t.wait(ctx, between); why != "" {
				return why
			}
		}
		if why := t.one(ctx, n, throttle); why != "" {
			return why
		}
	}
	return ""
}

// over says why the check has to end.
func (t *Turn) over(ctx context.Context) string {
	t.mu.Lock()
	held := t.held
	t.mu.Unlock()
	switch {
	case ctx.Err() != nil:
		return "stopped"
	case time.Since(held) > watched:
		return "the page was closed"
	}
	return ""
}

func (t *Turn) wait(ctx context.Context, d time.Duration) string {
	for end := time.Now().Add(d); time.Now().Before(end); time.Sleep(tick) {
		if why := t.over(ctx); why != "" {
			return why
		}
	}
	return t.over(ctx)
}

func (t *Turn) one(ctx context.Context, n int, throttle float64) string {
	var m Motor
	for end := time.Now().Add(again); ; {
		var err error
		if m, err = t.Motor(n); err == nil {
			break
		}
		if time.Now().After(end) {
			return err.Error()
		}
		if why := t.wait(ctx, 200*time.Millisecond); why != "" {
			return why
		}
	}
	defer m.Stop()
	if why := t.over(ctx); why != "" {
		return why
	}
	now := t.Look()
	if err := CheckTurn(now, t.Cells); err != nil {
		return err.Error()
	}
	row := Turned{Motor: n, Throttle: throttle, Rest: now.Amps, Amps: now.Amps}
	if err := m.Start(throttle); err != nil {
		return err.Error()
	}
	t.mu.Lock()
	t.st.Motor = n
	t.mu.Unlock()
	why := ""
	for end := time.Now().Add(TurnTime); why == "" && time.Now().Before(end); {
		time.Sleep(tick)
		now := t.Look()
		row.Amps = math.Max(row.Amps, now.Amps)
		if why = t.over(ctx); why != "" {
			break
		}
		switch {
		case now.LinkAge < 0 || now.LinkAge > silent.Seconds():
			why = "the flight controller does not answer"
		case now.Amps > row.Rest+jam:
			why = fmt.Sprintf("motor %d draws %.1f A, far too much without a propeller", n, now.Amps)
		case now.Volts < 3.3*float64(t.Cells):
			why = "the battery is empty"
		}
	}
	m.Stop()
	row.Done = why == ""
	t.mu.Lock()
	t.st.Motor = 0
	t.st.Rows = append(t.st.Rows, row)
	t.mu.Unlock()
	return why
}
