// SPDX-License-Identifier: GPL-3.0-or-later

package flightlog

import (
	"math"

	"github.com/bluenviron/gomavlib/v4/pkg/frame"
)

// reception judges the radio link second by second. The flight controller numbers its messages from 0 to 255 and starts again,
// so a jump in the numbers shows how many got lost.
type reception struct {
	begun      bool
	seq        uint8
	second     float64 // the one being counted
	last       float64 // time of the last message
	got, lost  int
	gap        float64 // longest pause in this second
	incomplete bool    // the first second begins somewhere in the middle
}

// Link is the table with the quality of the link. HopLab works it out, the rocket does not send it.
const Link = "LINK"

var linkFields = []string{"arrived", "rate", "pause"} // %, messages per second, longest pause in s

// longestPause limits the rows that a long silence adds.
const longestPause = 6 * 3600

// Heard counts a message of the rocket at time t. A silence shows up as seconds with 0 % as soon as the next message arrives.
func (l *Log) Heard(t float64, f frame.Frame) {
	if f.GetComponentID() != 1 { // a radio or a camera numbers its own messages
		return
	}
	r, seq := &l.reception, f.GetSequenceNumber()
	// Values that Put adds have no number of the rocket
	if f.GetMessage().GetID() == 251 && seq == 0 && r.seq != 255 {
		return
	}
	if !r.begun {
		*r = reception{begun: true, seq: seq, second: math.Floor(t), last: t, got: 1, incomplete: true}
		return
	}
	if t < r.last { // the clock went back
		t = r.last
	}
	pause := t - r.last
	for n := 0; math.Floor(t) > r.second && n < longestPause; n++ {
		all := r.got + r.lost
		if !r.incomplete || all > 0 {
			share := 0.
			if all > 0 {
				share = 100 * float64(r.got) / float64(all)
			}
			l.Add(Link, r.second+1, linkFields, []float64{share, float64(r.got), max(r.gap, min(1, r.second+1-max(r.second, r.last)))})
		}
		r.second, r.got, r.lost, r.gap, r.incomplete = r.second+1, 0, 0, 0, false
	}
	r.second = math.Floor(t)
	if pause <= 1 { // what a longer silence swallowed is already in its seconds with 0 %
		r.lost += int(seq - r.seq - 1)
	}
	r.got, r.seq, r.last, r.gap = r.got+1, seq, t, max(r.gap, min(pause, 1))
}
