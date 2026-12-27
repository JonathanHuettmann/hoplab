// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"fmt"
	"math"

	"github.com/JonathanHuettmann/hoplab/internal/rocket"
	"github.com/JonathanHuettmann/hoplab/parts"
)

// slower looks for ways out when the solid motors make the rocket too fast to steer: larger fins, faster propellers, fewer
// motors or another motor that climbs about as high. Every proposal is calculated and has no errors left. fits reports whether the
// payload program still finds its switched outputs.
func slower(c rocket.Config, list []parts.Part, loads []rocket.Load, now rocket.Report, fits func(rocket.Config) bool) (out []rocket.Fix) {
	try := func(c rocket.Config) (rocket.Report, bool) {
		r := rocket.Compute(c, parts.Kit(list, c), loads)
		return r, !blocked(r.Issues) && fits(c)
	}
	add := func(c rocket.Config, r rocket.Report, de, en string) {
		what := fmt.Sprintf(" (%.0f m, %.0f m/s)", r.Apogee, r.TopSpeed)
		out = append(out, rocket.Fix{Text: rocket.Text{DE: de + what, EN: en + what}, Rocket: c})
	}
	large := c
	large.Fins, large.Large = true, true
	if r, ok := try(large); ok && !(c.Fins && c.Large) {
		add(large, r, "Große Heckflossen", "Large tail fins")
	}
	flaps := large
	flaps.Flaps = true
	if len(out) == 0 && !c.HasFlaps() {
		if r, ok := try(flaps); ok {
			add(flaps, r, "Heckflossen mit Klappen", "Tail fins with flaps")
		}
	}
	// Faster propellers on the same battery: the slowest ones that are fast enough waste the least energy
	quick, found, limit := c, rocket.Report{}, math.Inf(1)
	for _, p := range list {
		if p.Kind != parts.Drive || p.ID == c.Drive {
			continue
		}
		x := c
		x.Drive = p.ID
		if r, ok := try(x); ok && r.PropSpeed < limit {
			quick, found, limit = x, r, r.PropSpeed
		}
	}
	if quick.Drive != c.Drive {
		name := parts.Find(list, parts.Drive, quick.Drive).Name
		add(quick, found, "Schnellere Propeller: "+name.DE, "Faster propellers: "+name.EN)
	}
	// The fins stay as they are where that is enough
	either := func(x rocket.Config) (rocket.Config, rocket.Report, bool) {
		if r, ok := try(x); ok {
			return x, r, true
		}
		x.Fins, x.Large = true, true
		r, ok := try(x)
		return x, r, ok
	}
	label := func(x rocket.Config, de, en string) (string, string) {
		if x.Large && !c.Large {
			return de + " und große Heckflossen", en + " and large tail fins"
		}
		return de, en
	}
	for n := c.Count*c.Firings() - 1; n > 0; n-- {
		x := c
		if x.Count, x.Stages = n, 0; n > 2 && c.Firings() > 1 {
			continue // two pairs become one pair
		}
		if x, r, ok := either(x); ok {
			de, en := fmt.Sprintf("Nur %d Motoren", n), fmt.Sprintf("Only %d motors", n)
			if n == 1 {
				de, en = "Nur 1 Motor", "Only 1 motor"
			}
			de, en = label(x, de, en)
			add(x, r, de, en)
			break
		}
	}
	// Another motor, as close as possible to the height the current ones would reach
	best, gap := rocket.Config{}, math.Inf(1)
	var report rocket.Report
	for _, p := range list {
		if p.Motor == nil || p.ID == c.Motor {
			continue
		}
		x := c
		x.Motor = p.ID
		if x, r, ok := either(x); ok && math.Abs(r.Apogee-now.Apogee) < gap {
			best, gap, report = x, math.Abs(r.Apogee-now.Apogee), r
		}
	}
	if best.Motor != "" {
		name := fmt.Sprintf("%d x %s", best.Count*best.Firings(), report.Motor.Name)
		de, en := label(best, name, name)
		add(best, report, de, en)
	}
	return
}
