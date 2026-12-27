// SPDX-License-Identifier: GPL-3.0-or-later

package sim

import (
	"os"
	"runtime"
	"testing"
	"time"

	"github.com/JonathanHuettmann/hoplab/internal/rocket"
)

func TestPulseWaits(t *testing.T) {
	var p pulse
	now := 0.
	for i := range 20 {
		now += .01
		p.wait(uint16(1000+100*(i%10)), now)
	}
	start := time.Now()
	for range 96 { // 80 ms of simulated time without a beat
		now += 1. / 1200
		p.wait(p.last, now)
	}
	if d := time.Since(start); d < 15*time.Millisecond {
		t.Errorf("did not wait: %v", d)
	}
	p.waited = pulseWait
	start = time.Now()
	for range 100 {
		now += 1. / 1200
		p.wait(p.last, now)
	}
	if d := time.Since(start); d > 20*time.Millisecond {
		t.Errorf("waits for ever: %v", d)
	}
}

// Every rocket shows a pulse, and does so in a regular rhythm. Needs the simulator, so only with HOPLAB_FLY=1.
func TestPulseFly(t *testing.T) {
	if os.Getenv("HOPLAB_FLY") == "" {
		t.Skip("set HOPLAB_FLY=1 to fly in the simulator")
	}
	f := Flight{Case: fly(rocket.Config{Motor: "d9", Count: 1, Fins: true, Assist: 1.3}), Auto: true}
	var p pulse
	f.watch = func(b pulse) { p = b }
	if r := f.Run(t.Context()); r.Outcome != "landed" {
		t.Error(r.Outcome, r.Error)
	}
	if p.beats < 1000 {
		t.Errorf("only %d beats on %s", p.beats, runtime.GOOS)
	}
	t.Logf("%d beats", p.beats)
}
