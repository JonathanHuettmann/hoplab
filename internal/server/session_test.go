// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"math"
	"testing"
	"time"

	"github.com/JonathanHuettmann/hoplab/internal/link"
)

func TestTrack(t *testing.T) {
	s := &session{kind: "real"}
	at := func(clock float64) float64 { s.onSample(link.State{Time: clock}); return s.end() }
	near := func(what string, got, want float64) {
		t.Helper()
		if math.Abs(got-want) > .03 {
			t.Errorf("%s: %.3f s, want %.3f s", what, got, want)
		}
	}
	near("start", at(500), 0)
	for i := 1; i <= 5; i++ {
		at(500 + float64(i)*.04) // five samples of one packet
	}
	near("packet", s.end(), .2)
	if len(s.track) != 6 {
		t.Errorf("%d samples", len(s.track))
	}
	at(500.2) // twice
	near("again", s.end(), .2)
	time.Sleep(100 * time.Millisecond)
	near("restart", at(3), .3)
	near("after the restart", at(3.04), .34)
	for i := 1; i <= 1000; i++ {
		at(3.04 + float64(i)*.04) // a clock that runs too fast
	}
	if s.end() > 2 {
		t.Errorf("%.1f s after a fraction of a second", s.end())
	}
	s.track = s.track[:8]
	s.pace.end = s.end()
	near("nonsense", at(9999), .34)
	for i := range maxTrack + 10 {
		s.onSample(link.State{Time: 9999 + float64(i)*.001})
	}
	if len(s.track) > maxTrack || s.first != maxTrack/10 {
		t.Errorf("%d samples, %d dropped", len(s.track), s.first)
	}
}
