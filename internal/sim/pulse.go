// SPDX-License-Identifier: GPL-3.0-or-later

package sim

import (
	"fmt"
	"time"
)

// The onboard scripts run in a thread of their own. On a busy computer that thread can stand still while the simulated rocket
// flies on, for seconds in the worst case. Nobody steers then, and a good rocket crashes. A real flight controller has no such
// gap. So a small script shows that the thread is alive, and the simulation waits for it.
const pulseScript = `-- Shows the simulator that the scripts are running. Not on a real rocket.
local n = 0
local function tick()
  n = (n + 1) % 10
  SRV_Channels:set_output_pwm(105, 1000 + 100 * n)
  return tick, 10
end
return tick, 10
`

// The output that carries the pulse. The large rockets use the last one for themselves, but not the ones for tail flaps.
func (c Case) pulseOutput() int {
	if c.High != nil || c.Hybrid != nil {
		return 8
	}
	return 16
}

func (c Case) pulseParams() string {
	n := c.pulseOutput()
	return fmt.Sprintf("SERVO%d_FUNCTION 105\nSERVO%[1]d_MIN 1000\nSERVO%[1]d_TRIM 1000\nSERVO%[1]d_MAX 2000\n", n)
}

type pulse struct {
	last   uint16
	beats  int
	at     float64       // simulated time of the last beat
	waited time.Duration // since then
	strict bool          // the lamp test measures the length of a signal, there a tenth of a second counts
}

const (
	pulseGap  = .06              // s of simulated time without a beat until the simulation slows down
	pulseWait = 10 * time.Second // then the scripts have really stopped, and the flight shows what happens
)

// wait slows the simulation down while the scripts are behind. Simulated time has to go on a little, they wait for it.
func (p *pulse) wait(pwm uint16, t float64) {
	if pwm != p.last {
		p.last, p.at, p.waited = pwm, t, 0
		p.beats++
		return
	}
	gap, nap := pulseGap, time.Millisecond
	if p.strict {
		gap, nap = .025, 10*time.Millisecond
	}
	if p.beats > 10 && t-p.at > gap && p.waited < pulseWait {
		time.Sleep(nap)
		p.waited += nap
	}
}
