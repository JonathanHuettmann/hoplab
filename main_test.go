// SPDX-License-Identifier: GPL-3.0-or-later

package main

import (
	"context"
	"testing"
)

// Without flights there is nothing to evaluate. That used to crash.
func TestSimulateNeedsFlights(t *testing.T) {
	for _, args := range [][]string{{"-n", "0"}, {"-n", "-3"}, {"-n", "0", "-faults"}} {
		if code := simulate(context.Background(), args); code != 2 {
			t.Errorf("%v: exit code %d, want 2", args, code)
		}
	}
}
