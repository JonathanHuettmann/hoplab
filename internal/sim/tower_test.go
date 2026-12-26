// SPDX-License-Identifier: GPL-3.0-or-later

package sim

import (
	"fmt"
	"math"
	"os"
	"slices"
	"strconv"
	"testing"

	"github.com/JonathanHuettmann/hoplab/internal/rocket"
	"github.com/JonathanHuettmann/hoplab/parts"
)

// On the tower the rocket moves along the rail only, whatever the wind does.
func TestTowerGuides(t *testing.T) {
	c := fly(rocket.Config{Motor: rocket.HighMotor, Airframe: rocket.High, Count: 1, Fins: true, Assist: 1.3, Toward: 90})
	if math.Abs(c.Land[0]) > 1e-9 || math.Abs(c.Land[1]-rocket.LandAway) > 1e-9 {
		t.Errorf("lands at %v", c.Land)
	}
	c.Wind, c.Lean = [2]float64{8, 0}, [2]float64{.0087, 0}
	b := newBody(c)
	b.v[2] = -8
	var pwm [16]uint16
	for b.guided && b.t < 2 {
		b.step(&pwm, 1./1200)
	}
	if off := math.Hypot(b.p[0], b.p[1]); b.height() < rocket.HighRail || off > .03 || math.Abs(b.tilt()-.5) > .01 {
		t.Errorf("leaves at %.2f m, %.3f m beside the axis, tilt %.2f", b.height(), off, b.tilt())
	}
	b.step(&pwm, .01)
	if b.acc[0] == 0 && b.acc[1] == 0 {
		t.Error("no side force after the tower")
	}
}

// Compares guided lengths and what else makes a launch crooked, for docs/launch-tower.md. The propellers are folded while climbing, so
// this needs no flight controller: HOPLAB_TOWER=300 go test -run TowerStudy -v ./internal/sim
func TestTowerStudy(t *testing.T) {
	n, _ := strconv.Atoi(os.Getenv("HOPLAB_TOWER"))
	if n == 0 {
		t.Skip("set HOPLAB_TOWER to the number of climbs per row")
	}
	list, _ := parts.Load("")
	can := []rocket.Load{{Mass: 330, Height: 118, Satellite: true}}
	row := func(name string, rail, wind float64, change func(*Case)) {
		c := rocket.Config{Motor: rocket.HighMotor, Airframe: rocket.High, Count: 1, Fins: true, Assist: 1.3, Rail: rail,
			Battery: rocket.HighBattery, Drive: rocket.HighDrive, Legs: rocket.HighLegs, Camera: "camera-xiao-sense"}
		ideal := NewCase(c, rocket.Compute(c, parts.Kit(list, c), can))
		var speed, tilt, top, side []float64
		for i := range n {
			k := ideal.Vary(uint64(i+1), wind)
			change(&k)
			b, left, most := newBody(k), 0., 0.
			pwm := [16]uint16{8: 2000}
			for b.t < 3 || b.v[2] < 0 && b.t < 30 {
				if b.step(&pwm, 1./600); left == 0 && !b.guided {
					left = -b.v[2]
				}
				if b.t < 2.5 {
					most = math.Max(most, b.tilt())
				}
			}
			speed, tilt, top, side = append(speed, left), append(tilt, most), append(top, b.height()), append(side, math.Hypot(b.v[0], b.v[1]))
		}
		q := func(v []float64) string {
			slices.Sort(v)
			return fmt.Sprintf("%.1f (%.1f-%.1f)", v[n/2], v[n/10], v[n*9/10])
		}
		t.Logf("%-22s rail %.1f m | leaves at m/s %s | tilt in the first 2.5 s %s | top m %s | m/s sideways at the top %s", name, rail, q(speed), q(tilt), q(top), q(side))
	}
	same := func(*Case) {}
	for _, rail := range []float64{1, 2.2, 3, 4, 6} {
		row("wind up to 4 m/s", rail, 4, same)
	}
	row("no wind", 2.2, 0, same)
	row("wind up to 8 m/s", 2.2, 8, same)
	row("tower plumb", 2.2, 4, func(c *Case) { c.Lean = [2]float64{} })
	row("motor twice as crooked", 2.2, 4, func(c *Case) { c.Tilt[0], c.Tilt[1] = 2*c.Tilt[0], 2*c.Tilt[1] })
	row("motor straight", 2.2, 4, func(c *Case) { c.Tilt, c.Offset = [2]float64{}, [2]float64{} })
}
