// SPDX-License-Identifier: GPL-3.0-or-later

package flightlog

import (
	"math"
	"testing"

	"github.com/bluenviron/gomavlib/v4/pkg/dialects/ardupilotmega"
	"github.com/bluenviron/gomavlib/v4/pkg/frame"
)

func TestReception(t *testing.T) {
	l := New()
	n := 0
	say := func(from, to float64, lose func(i int) bool) { // 100 messages a second
		for i := range int(math.Round((to - from) * 100)) {
			f := &frame.V2Frame{SystemID: 1, ComponentID: 1, SequenceNumber: uint8(n), Message: &ardupilotmega.MessageHeartbeat{}}
			n++
			if !lose(i) {
				l.Heard(from+float64(i)/100+.001, f)
			}
		}
	}
	never := func(int) bool { return false }
	say(0, 3, never)
	say(3, 5, func(i int) bool { return i%4 == 1 }) // every fourth
	n += 300                                        // three silent seconds, the rocket went on sending
	say(8, 10, never)
	// These must not disturb the count: a value HopLab adds itself, and the messages of a radio
	l.Heard(9.995, &frame.V2Frame{SystemID: 1, ComponentID: 1, Message: &ardupilotmega.MessageNamedValueFloat{}})
	l.Heard(9.996, &frame.V2Frame{SystemID: 1, ComponentID: 68, SequenceNumber: 9, Message: &ardupilotmega.MessageHeartbeat{}})
	say(10, 11, never)
	c := l.Columns(Link, linkFields...)
	want := []struct{ arrived, rate, pause float64 }{{100, 100, .01}, {100, 100, .01}, {100, 100, .01}, {75, 75, .02}, {75, 75, .02}, {0, 0, 1}, {0, 0, 1}, {0, 0, 1}, {100, 100, 1}, {100, 100, .01}}
	if len(c) != 4 || len(c[0]) != len(want) {
		t.Fatalf("%v", c)
	}
	for i, w := range want {
		if c[0][i] != float64(i+1) || math.Abs(c[1][i]-w.arrived) > 1.1 || math.Abs(c[2][i]-w.rate) > 1.1 || math.Abs(c[3][i]-w.pause) > .02 {
			t.Errorf("second %d: at %v %.1f %% %v/s pause %.3f, want %+v", i, c[0][i], c[1][i], c[2][i], c[3][i], w)
		}
	}
}
