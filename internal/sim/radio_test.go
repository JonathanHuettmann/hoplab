// SPDX-License-Identifier: GPL-3.0-or-later

package sim

import (
	"context"
	"fmt"
	"os"
	"sync"
	"testing"
	"time"

	"github.com/JonathanHuettmann/hoplab/internal/link"
	"github.com/JonathanHuettmann/hoplab/internal/rocket"
)

// The radio starts the flight and is gone right after the ignition. The rocket has to land by itself.
func TestRadioLoss(t *testing.T) {
	if os.Getenv("HOPLAB_FLY") == "" {
		t.Skip("set HOPLAB_FLY=1 to fly in the simulator")
	}
	hop := hybridCase(HybridSetup{Hop: 30, Speed: 8, Lag: .06, Temperature: 20})
	for name, c := range map[string]Case{"standard": fly(rocket.Config{Motor: "d9", Count: 1, Fins: true, Assist: 1.3}), "engine": hop, "kilometre": highFlight(t)} {
		t.Run(name, func(t *testing.T) {
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
			defer cancel()
			f := &Flight{Case: c.Vary(3, 3)}
			if err := f.Reserve(); err != nil {
				t.Fatal(err)
			}
			var l *link.Link
			var mu sync.Mutex
			ready, cut := make(chan bool, 1), make(chan bool, 1)
			hooks := link.Hooks{Event: func(e link.Event) {
				if e.Kind != "phase" {
					return
				}
				switch e.Text {
				case "READY":
					select {
					case ready <- true:
					default:
					}
				case "BOOST":
					select {
					case cut <- true:
					default:
					}
				}
			}}
			done := make(chan Result, 1)
			go func() { done <- f.Run(ctx) }()
			l, err := link.TCP(fmt.Sprintf("127.0.0.1:%d", f.TelemetryPort()), hooks)
			if err != nil {
				t.Fatal(err)
			}
			closed := false
			drop := func() {
				mu.Lock()
				defer mu.Unlock()
				if !closed {
					closed = true
					l.Close()
				}
			}
			defer drop()
			select {
			case <-ready:
			case <-ctx.Done():
				t.Fatal("never ready")
			}
			for range 20 { // the rocket may still be busy with its self-test
				l.Launch()
				select {
				case <-cut:
					drop()
				case <-time.After(300 * time.Millisecond):
					continue
				}
				break
			}
			if !closed {
				t.Fatal("no launch")
			}
			r := <-done
			if !r.OK {
				t.Errorf("%s %s %v", r.Outcome, r.Error, r.Phases)
			}
			t.Logf("%s, touchdown %.2f m/s, %.0f s after the ignition", r.Outcome, r.Touchdown, r.Time)
		})
	}
}
