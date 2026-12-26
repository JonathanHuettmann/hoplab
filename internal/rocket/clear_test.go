// SPDX-License-Identifier: GPL-3.0-or-later

package rocket_test

import (
	"math"
	"testing"

	. "github.com/JonathanHuettmann/hoplab/internal/rocket"
)

func TestClearBay(t *testing.T) {
	for _, tall := range []bool{false, true} {
		c := Config{Motor: "d9", Count: 1, Fins: true, Tall: tall, Assist: 1.6}
		closed := compute(c, nil)
		c.Clear = true
		if clear := compute(c, nil); math.Abs(closed.Mass-clear.Mass-ClearSaves) > .01 {
			t.Errorf("tall %v: %.1f g closed, %.1f g clear", tall, closed.Mass, clear.Mass)
		}
	}
}
