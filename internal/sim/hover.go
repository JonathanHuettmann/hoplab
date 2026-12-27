// SPDX-License-Identifier: GPL-3.0-or-later

package sim

import (
	"math"

	"github.com/JonathanHuettmann/hoplab/internal/rocket"
)

// Slack is how much longer the tether is than the height to hover at, m.
const Slack = .6

// Limits of a hover on the tether.
const MinHover, MaxHover, MaxHoverTime = .5, 3., 60.

// Tethered turns a flight into a hover on a tether: no solid motors on board, and a cord from the ground to the lower end.
// Call it before Vary.
func (c Case) Tethered(r rocket.Report, height, seconds float64) Case {
	for _, p := range r.Parts {
		if p.Place == "motor" {
			m, h := p.Mass/1000, p.Height/1000
			cg := (c.Mass*c.CG - m*h) / (c.Mass - m)
			c.Pitch -= m*(h-c.CG)*(h-c.CG) + (c.Mass-m)*(cg-c.CG)*(cg-c.CG)
			c.Mass, c.CG = c.Mass-m, cg
		}
	}
	c.Count, c.Firings, c.Fast = 0, 0, 0
	c.Hover, c.HoverTime = math.Min(MaxHover, math.Max(MinHover, height)), math.Min(MaxHoverTime, math.Max(5, seconds))
	c.Cord = c.Hover + Slack
	return c
}

// CanHover tells whether a rocket can hover with its propellers from the ground.
func CanHover(r rocket.Report) bool { return r.Engine == nil && r.High == nil }
