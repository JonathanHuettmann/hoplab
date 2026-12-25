// SPDX-License-Identifier: GPL-3.0-or-later

package parts

import (
	"errors"
	"fmt"
	"math"
	"strconv"
	"strings"

	"github.com/JonathanHuettmann/hoplab/internal/rocket"
)

// ParseEng reads solid motors from a RASP .eng file, the common format for thrust curves:
// comments start with ";", then "name diameter length delays propellant-kg total-kg maker" and lines with "seconds newtons".
func ParseEng(data []byte) ([]rocket.Motor, error) {
	var list []rocket.Motor
	var m *rocket.Motor
	for n, line := range strings.Split(strings.TrimPrefix(string(data), "\ufeff"), "\n") {
		if i := strings.IndexByte(line, ';'); i >= 0 {
			line = line[:i]
		}
		w := strings.Fields(line)
		if len(w) == 0 {
			continue
		}
		bad := func(what string) error { return fmt.Errorf("line %d: %s", n+1, what) }
		if m == nil {
			if len(w) < 6 {
				return nil, bad("expected name, diameter, length, delays, propellant, total mass and maker")
			}
			var v [4]float64
			for i, k := range []int{1, 2, 4, 5} {
				f, err := number(w[k])
				if err != nil || f <= 0 {
					return nil, bad("not a positive number: " + w[k])
				}
				v[i] = f
			}
			if v[2] > v[3] || v[3] > 5 || v[0] > 100 || v[1] > 1000 {
				return nil, bad("diameter and length are in mm, propellant and total mass in kg")
			}
			name := w[0]
			if len(w) > 6 {
				name = strings.Join(w[6:], " ") + " " + w[0]
			}
			list = append(list, rocket.Motor{Name: name, Diameter: v[0], Length: v[1], Propellant: round(v[2] * 1000), Mass: round(v[3] * 1000), Curve: [][2]float64{{0, 0}}})
			m = &list[len(list)-1]
			continue
		}
		if len(w) != 2 {
			return nil, bad("expected time and thrust")
		}
		t, e1 := number(w[0])
		f, e2 := number(w[1])
		last := m.Curve[len(m.Curve)-1][0]
		switch {
		case e1 != nil || e2 != nil || f < 0 || t < 0 || t > 60 || f > 5000:
			return nil, bad("time or thrust is not plausible")
		case t == 0 && len(m.Curve) == 1:
			m.Curve[0][1] = f // some files state the thrust at ignition
			continue
		case t <= last:
			return nil, bad("time must increase")
		case len(m.Curve) > 1000:
			return nil, bad("too many points")
		}
		m.Curve = append(m.Curve, [2]float64{t, f})
		if f == 0 {
			if m.Impulse() <= 0 {
				return nil, bad("the motor has no thrust")
			}
			m = nil
		}
	}
	if m != nil {
		return nil, errors.New("the thrust curve does not end with zero thrust")
	}
	if len(list) == 0 {
		return nil, errors.New("no motor found")
	}
	return list, nil
}

func number(s string) (float64, error) {
	f, err := strconv.ParseFloat(s, 64)
	if err == nil && (math.IsNaN(f) || math.IsInf(f, 0)) {
		err = errors.New("not a number")
	}
	return f, err
}

func round(v float64) float64 { return math.Round(v*100) / 100 }
