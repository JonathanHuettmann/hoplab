// SPDX-License-Identifier: GPL-3.0-or-later

package onboard

import (
	"fmt"
	"math"
	"strings"
)

// Tuning returns the settings of the turn-rate control for one axis (RLL, PIT or YAW), scaled for a rocket that reacts
// more (gain below 1) or less (above 1) strongly than the standard rocket.
func Tuning(axis string, gain float64) string {
	gain = math.Max(.25, math.Min(4, gain))
	b := strings.Builder{}
	for _, l := range strings.Split(Params, "\n") {
		var name string
		var v float64
		if n, _ := fmt.Sscan(l, &name, &v); n == 2 && strings.HasPrefix(name, "ATC_RAT_"+axis+"_") {
			fmt.Fprintf(&b, "%s %.5f\n", name, v*gain)
		}
	}
	return b.String()
}
