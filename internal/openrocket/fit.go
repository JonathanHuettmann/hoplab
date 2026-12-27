// SPDX-License-Identifier: GPL-3.0-or-later

package openrocket

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"fmt"
	"math"
	"regexp"
	"slices"
	"strings"

	"github.com/JonathanHuettmann/hoplab/internal/rocket"
	"github.com/JonathanHuettmann/hoplab/parts"
)

// Any is the module that stands for a payload HopLab knows nothing about.
const Any = "any-payload"

const (
	lowest = 20. // m, below there is no time to fall, brake and land
	heavy  = 50. // g that may stay on board of the kilometre rocket, see computeHigh
	camera = "camera-xiao-sense"
)

// Why an option is offered
const (
	SameMotor  = "motor"  // the motors of the design, as many as HopLab can take
	SameHeight = "height" // as close as possible to the height of the design
	First      = "first"  // nothing to go by: the standard rocket
)

// Option is a rocket of HopLab that could do the job of the design.
type Option struct {
	ID     string        `json:"id"`
	Rocket rocket.Config `json:"rocket"`
	Motors string        `json:"motors"`
	Same   bool          `json:"same"` // exactly the motors of the design
	Height float64       `json:"height"`
	Speed  float64       `json:"speed"`
	Mass   float64       `json:"mass"`

	own *candidate // motor that is not in the library yet
}

type candidate struct {
	id     string
	motor  *rocket.Motor
	count  int // in the design, 0 if it is not from there
	common bool
}

// Fit is the result for a design with some of its masses as payload.
type Fit struct {
	Options []Option `json:"options"`
	Payload []Mass   `json:"payload"`
	Dropped bool     `json:"dropped"` // the payload is too heavy or too tall for every rocket
	Unknown []string `json:"unknown"` // motors without a thrust curve
	Unfit   []string `json:"unfit"`   // motors that no rocket of HopLab can fly with
}

var code = regexp.MustCompile(`(?i)(?:^|[^a-z])([a-o]\d{1,4})`)

func classOf(name string) string {
	if m := code.FindStringSubmatch(name); m != nil {
		return strings.ToUpper(m[1])
	}
	return ""
}

// known finds a motor among the parts: same maker, same class, same diameter. Own parts come last and need no maker.
func known(list []parts.Part, m Mounted) *parts.Part {
	c := classOf(m.Name)
	if c == "" || strings.Contains(m.Name, "/") { // 1/2A6 is not an A6
		return nil
	}
	for i := range list {
		p := &list[i]
		if p.Motor == nil || math.Abs(p.Motor.Diameter-m.Diameter) > 1 {
			continue
		}
		maker, name, _ := strings.Cut(p.Name.EN, " ")
		if p.Own { // files with thrust curves shorten the maker in many ways
			maker, name = "", p.Name.EN
		}
		if classOf(name) == c && strings.Contains(strings.ToLower(m.Maker), strings.ToLower(maker)) {
			return p
		}
	}
	return nil
}

// Find looks for rockets with the payload of the design.
func Find(d *Design, payload []Mass, list []parts.Part) Fit {
	f := Fit{Payload: payload, Unknown: []string{}, Unfit: []string{}}
	motors := []candidate{}
	for _, m := range d.Motors {
		if p := known(list, m); p != nil {
			motors = append(motors, candidate{p.ID, p.Motor, m.Count, true})
		} else if m.curve != nil {
			motors = append(motors, candidate{ownID(m.curve.Name), m.curve, m.Count, false})
		} else {
			f.Unknown = append(f.Unknown, strings.TrimSpace(m.Maker+" "+m.Name))
		}
	}
	for _, p := range list {
		if p.Motor != nil && !slices.ContainsFunc(motors, func(c candidate) bool { return c.id == p.ID }) {
			motors = append(motors, candidate{p.ID, p.Motor, 0, true})
		}
	}
	if f.Options = options(d, payload, motors, list); len(f.Options) == 0 && len(payload) > 0 {
		f.Dropped, f.Payload = true, []Mass{}
		f.Options = options(d, nil, motors, list)
	}
	if !slices.ContainsFunc(f.Options, func(o Option) bool { return o.ID == SameMotor }) {
		for _, m := range motors {
			if m.count > 0 {
				f.Unfit = append(f.Unfit, m.motor.Name)
			}
		}
	}
	return f
}

func options(d *Design, payload []Mass, motors []candidate, list []parts.Part) []Option {
	target := math.Max(lowest, d.Height)
	var same, near *Option
	var sameScore, nearScore float64
	for i := range motors {
		m := &motors[i]
		for _, o := range flyable(m, payload, list) {
			n := o.Rocket.Count * o.Rocket.Firings()
			o.Same = m.count == n && len(d.Motors) == 1 && d.Stages == 1 && !d.Pods && o.Rocket.Firings() == 1
			if !m.common {
				o.own = m
			}
			score := math.Abs(o.Height-target)/target + .03*float64(n)
			if o.Rocket.HasFlaps() {
				score += .05
			}
			if m.count > 0 {
				s := score
				if d.Height == 0 {
					s = -o.Height
				}
				if !o.Same {
					s += 1e6
				}
				if same == nil || s < sameScore {
					o.ID = SameMotor
					same, sameScore = &o, s
				}
			}
			if d.Height > 0 && (near == nil || score < nearScore) {
				x := o
				x.ID = SameHeight
				near, nearScore = &x, score
			}
		}
	}
	out := []Option{}
	if same != nil {
		out = append(out, *same)
	}
	if near != nil && (same == nil || near.Rocket != same.Rocket) {
		out = append(out, *near)
	}
	if len(out) == 0 {
		if p := parts.Find(list, parts.SolidMotor, "d9"); p != nil {
			for _, o := range flyable(&candidate{p.ID, p.Motor, 0, true}, payload, list) {
				if o.ID = First; o.Rocket.Count == 1 {
					return []Option{o}
				}
			}
		}
	}
	return out
}

// flyable returns the rockets with a motor that pass all checks: for every number of motors the simplest fins that will do.
func flyable(m *candidate, payload []Mass, list []parts.Part) (out []Option) {
	var loads []rocket.Load
	total, height := 0., 0.
	for _, p := range payload {
		loads = append(loads, rocket.Load{Name: rocket.Text{DE: p.Name, EN: p.Name}, Mass: p.Mass, Height: p.Space()})
		total, height = total+p.Mass, height+p.Space()
	}
	try := func(c rocket.Config) bool {
		c.Motor, c.Fins, c.Assist, c.Camera = m.id, true, 1.3, camera
		k := parts.Kit(list, c)
		k.Motor = m.motor
		r := rocket.Compute(c, k, loads)
		if slices.ContainsFunc(r.Issues, func(i rocket.Issue) bool { return i.Level == "error" }) || r.Risky || r.Apogee < lowest {
			return false
		}
		name := m.motor.Name
		if n := c.Count * c.Firings(); n > 1 {
			name = fmt.Sprintf("%d x %s", n, name)
		}
		out = append(out, Option{Rocket: c, Motors: name, Height: math.Round(r.Apogee), Speed: math.Round(r.TopSpeed), Mass: math.Round(r.Mass)})
		return true
	}
	small := total <= rocket.BayMass && height <= rocket.BayHeight
	for _, c := range []rocket.Config{{Count: 1}, {Count: 2}, {Count: 3}, {Count: 2, Stages: 2}} {
		if m.motor.Length > rocket.MountLength || c.Count > 1 && m.motor.Diameter > 25 || total > rocket.TallBayMass || height > rocket.TallBayHeight {
			break // Compute would say so too, but takes longer
		}
		if c.Stages > 0 && total > 200 {
			continue // in simulation one flight in five ended under the parachute
		}
		c.Tall = !small
		large, flaps := c, c
		large.Large, flaps.Large, flaps.Flaps = true, true, true
		_ = try(c) || try(large) || c.Stages == 0 && try(flaps)
	}
	if total <= heavy && m.motor.Impulse() > 100 {
		try(rocket.Config{Count: 1, Airframe: rocket.High, Battery: rocket.HighBattery, Drive: rocket.HighDrive, Legs: rocket.HighLegs})
	}
	return
}

// Space is how much of the bay a payload takes. Old files and quick sketches leave the length at zero.
func (m Mass) Space() float64 { return math.Min(500, math.Max(5, m.Length)) }

var noID = regexp.MustCompile(`[^a-z0-9]+`)

// ownID keeps motors from OpenRocket apart from those the team has imported itself.
func ownID(name string) string {
	id := "or-" + strings.Trim(noID.ReplaceAllString(strings.ToLower(name), "-"), "-")
	return strings.Trim(id[:min(len(id), 40)], "-")
}

// Store puts the motor of an option into the parts of this computer if it is not in the library.
func (o Option) Store(dir string) error {
	if o.own == nil {
		return nil
	}
	m := o.own.motor
	part, err := json.MarshalIndent(map[string]any{"format": parts.Format, "kind": parts.SolidMotor, "id": o.own.id, "version": "1", "name": m.Name, "curve": "motor.eng",
		"about": rocket.Text{EN: "Came with a design from OpenRocket.", DE: "Kam mit einem Entwurf aus OpenRocket."}}, "", "  ")
	if err != nil {
		return err
	}
	var eng, z bytes.Buffer
	fmt.Fprintf(&eng, "; from a file of OpenRocket\nmotor %g %g 0 %g %g -\n", m.Diameter, m.Length, m.Propellant/1000, m.Mass/1000)
	for _, p := range m.Curve[1:] {
		fmt.Fprintf(&eng, "%g %g\n", p[0], p[1])
	}
	w := zip.NewWriter(&z)
	for name, data := range map[string][]byte{"motor/part.json": part, "motor/motor.eng": eng.Bytes()} {
		f, err := w.Create(name)
		if err != nil {
			return err
		}
		f.Write(data)
	}
	if err := w.Close(); err != nil {
		return err
	}
	_, err = parts.Import(dir, "motor.zip", z.Bytes())
	return err
}
