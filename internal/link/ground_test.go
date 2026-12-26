// SPDX-License-Identifier: GPL-3.0-or-later

package link

import (
	"math"
	"testing"
)

// The height of the flight controller is 1.6 m too large, the range sensor sees the ground.
func TestGroundCorrectsHeight(t *testing.T) {
	l := &Link{st: State{Phase: "FALL"}}
	alt := func(h float64) { l.st.Height = h + 1.6 - l.drift }
	alt(5)
	if l.ground(5.1); l.st.Height != 6.6 {
		t.Error("corrected in the fall")
	}
	l.st.Phase = "LAND"
	for h := 5.; h > 0; h -= .05 {
		alt(h)
		l.ground(h + .1)
	}
	if alt(0); math.Abs(l.st.Height) > .1 {
		t.Errorf("stands at %.2f m", l.st.Height)
	}
	stuck := &Link{st: State{Phase: "LAND", Height: 3}}
	for range 50 {
		stuck.ground(.1)
	}
	if stuck.st.Height != 3 {
		t.Errorf("believed a stuck sensor: %.2f m", stuck.st.Height)
	}
}
