// SPDX-License-Identifier: GPL-3.0-or-later

package rocket_test

import (
	"math"
	"strings"
	"testing"

	. "github.com/JonathanHuettmann/hoplab/internal/rocket"
)

func TestCameraRing(t *testing.T) {
	small, large := &Camera{Mass: 12, Width: 17.8, Height: 21, Depth: 15}, &Camera{Mass: 21, Width: 54, Height: 21, Depth: 25.5}
	if !small.Fits(33) || large.Fits(33) || !large.Fits(47) {
		t.Fatal("fits")
	}
	c := Config{Motor: "d9", Count: 1, Fins: true, Assist: 1.3}
	k := kit(c)
	without := Compute(c, k, nil)
	c.Camera, k.Camera = "x", small
	with := Compute(c, k, nil)
	if d := with.Mass - without.Mass; math.Abs(d-54) > .01 {
		t.Errorf("the ring adds %.1f g", d)
	}
	if with.CG <= without.CG || with.Apogee >= without.Apogee {
		t.Errorf("balance %.0f to %.0f, height %.1f to %.1f", without.CG, with.CG, without.Apogee, with.Apogee)
	}
	broken := func(k Kit) bool {
		for _, i := range Compute(c, k, nil).Issues {
			if i.Level == "error" && strings.Contains(i.Text.EN, "camera") {
				return true
			}
		}
		return false
	}
	if broken(k) {
		t.Error("a small camera should fit")
	}
	if k.Camera = large; !broken(k) {
		t.Error("a large camera should not fit")
	}
	if k.Camera = nil; !broken(k) {
		t.Error("a missing camera should be an error")
	}
}
