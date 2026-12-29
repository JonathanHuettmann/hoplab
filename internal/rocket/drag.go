// SPDX-License-Identifier: GPL-3.0-or-later

package rocket

import "math"

// What sticks out of the small rocket brakes more than the tube itself, so every strut, arm and motor counts by itself, at
// its own place. Coefficients of plain rods across the wind from textbooks. Nobody has measured the rocket yet.

// Rod is a round or square rod. Positions in m: right, front, height above ground on the standard legs.
type Rod struct {
	From, To [3]float64
	Drag     float64 // m² per metre: thickness times drag coefficient
}

// Blunt is something compact that brakes equally from all sides.
type Blunt struct {
	At   [3]float64
	Area float64 // m², times drag coefficient
}

// TubeDrag is the drag area of nose, tube, small fins and rings along the axis, in m².
const TubeDrag = .0032

// Outside lists legs, propeller arms and motors. arm is the distance of the motors from the centre line in m.
func Outside(l Legs, arm float64) (rods []Rod, blunts []Blunt) {
	const round, square, strut, inner = 1.1, 2., .006, .0435
	foot, lift := l.Radius/1000, l.Lift()
	for i := range 4 {
		at := func(angle, r, h float64) [3]float64 {
			s, c := math.Sincos(angle)
			return [3]float64{r * c, r * s, h}
		}
		q := (float64(i) + .5) * math.Pi / 2
		down, upper := at(q, foot, .010-lift), at(q, inner, .325)
		rods = append(rods, Rod{at(q, inner, .170), down, strut * round}, Rod{upper, down, strut * round})
		if l.Damping > 10 { // the cylinder of the damper is thicker than the strut
			on := func(t float64) (p [3]float64) {
				for k := range p {
					p[k] = upper[k] + t*(down[k]-upper[k])
				}
				return
			}
			rods = append(rods, Rod{on(.42), on(.42 + .088/math.Hypot(foot-inner, .315+lift)), (.0148 - strut) * round})
		}
		a := float64(i) * math.Pi / 2
		rods = append(rods, Rod{at(a, .036, .331), at(a, arm, .331), .010 * square})
		blunts = append(blunts, Blunt{down, math.Pi * .015 * .015 * round}, Blunt{at(a, arm, .345), .0007})
	}
	return
}

// OutsideDrag is the drag area of all that along the axis, in m².
func OutsideDrag(l Legs, arm float64) (area float64) {
	rods, blunts := Outside(l, arm)
	for _, r := range rods {
		x := math.Hypot(r.To[0]-r.From[0], r.To[1]-r.From[1])
		if n := math.Hypot(x, r.To[2]-r.From[2]); n > 0 {
			area += r.Drag * x * x * x / (n * n) // only the wind across the rod counts
		}
	}
	for _, b := range blunts {
		area += b.Area
	}
	return
}
