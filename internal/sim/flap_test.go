// SPDX-License-Identifier: GPL-3.0-or-later

package sim

import (
	"math"
	"os"
	"testing"

	"github.com/JonathanHuettmann/hoplab/internal/rocket"
)

func flapCase() Case {
	return fly(rocket.Config{Motor: "e20", Count: 2, Fins: true, Large: true, Flaps: true, Assist: 1.3})
}

// The same turn of the front and back flap leans the rocket, opposite turns spin it. Opposite servos are mounted the other way round.
func TestFlapsTurnTheRocket(t *testing.T) {
	turn := func(climb float64, pwm ...uint16) vec {
		b := newBody(flapCase())
		b.p[2], b.v[2] = -100, -climb
		var out [16]uint16
		copy(out[4:], pwm)
		for range 60 { // 50 ms
			b.step(&out, 1./1200)
		}
		return b.w
	}
	if w := turn(30, 1770, 1230, 1500, 1500); w[0] > -.1 || math.Abs(w[1]) > .02 || math.Abs(w[2]) > .02 {
		t.Errorf("front and back flap to the right: %v", w)
	}
	if w := turn(30, 1500, 1500, 1770, 1230); w[1] < .1 || math.Abs(w[0]) > .02 || math.Abs(w[2]) > .02 {
		t.Errorf("right and left flap to the front: %v", w)
	}
	if w := turn(30, 1770, 1770, 1500, 1500); math.Abs(w[2]) < .1 || math.Abs(w[0]) > .05 || math.Abs(w[1]) > .05 {
		t.Errorf("front and back flap against each other: %v", w)
	}
	for name, w := range map[string]vec{"standing in the air": turn(0, 1770, 1230, 1500, 1500), "falling": turn(-20, 1770, 1230, 1500, 1500), "no signal": turn(30)} {
		if math.Abs(w[0])+math.Abs(w[1])+math.Abs(w[2]) > .01 {
			t.Errorf("%s: %v", name, w)
		}
	}
}

func TestFlapsStop(t *testing.T) {
	b, out := newBody(flapCase()), [16]uint16{4: 2000, 5: 2000, 6: 1000, 7: 1000}
	b.c.FlapTrim = [4]float64{}
	for range 1200 {
		b.moveFlaps(&out, 1./1200)
	}
	for i, d := range b.flap {
		if got := math.Abs(d) * 180 / math.Pi; math.Abs(got-rocket.FlapTurn) > .01 {
			t.Errorf("flap %d turns %.1f degrees", i, got)
		}
	}
}

// Flies too fast for fixed fins. Needs the simulator, so only with HOPLAB_FLY=1.
func TestFlapsFly(t *testing.T) {
	if os.Getenv("HOPLAB_FLY") == "" {
		t.Skip("set HOPLAB_FLY=1 to fly in the simulator")
	}
	c := fly(rocket.Config{Motor: "motor-cesaroni-e31", Count: 3, Fins: true, Large: true, Flaps: true, Assist: 1.3})
	for _, seed := range []uint64{3, 15, 25} { // all three tip over without flaps
		f := Flight{Case: c.Vary(seed, 6), Auto: true, Values: map[string]float64{"ASSIST": 1.3}}
		if r := f.Run(t.Context()); r.Outcome != "landed" {
			t.Errorf("seed %d: %s, tilt %.0f", seed, r.Outcome, r.MaxTilt)
		}
	}
}
