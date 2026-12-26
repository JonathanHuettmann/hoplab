// SPDX-License-Identifier: GPL-3.0-or-later

// Package parts reads parts in the open HopLab part format: the built-in ones and those in the user's folder.
// The format is described in docs/part-format.md.
package parts

import (
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"

	"github.com/JonathanHuettmann/hoplab/internal/rocket"
)

//go:embed */part.json */*.eng library/*/part.json library/*/*.eng
var builtin embed.FS

const (
	Format     = "hoplab-part/0.1"
	Payload    = "payload"
	SolidMotor = "solid-motor"
	Battery    = "battery"
	Drive      = "propeller-drive"
	Legs       = "legs"
)

var kinds = []string{Payload, SolidMotor, Battery, Drive, Legs}

// Price is what a part cost at its source on a day.
type Price struct {
	Amount   float64 `json:"amount"`
	Currency string  `json:"currency"`
	Date     string  `json:"date"`
}

type Output struct {
	ID   string      `json:"id"`
	Name rocket.Text `json:"name"`
}

// Signal is a value a part sends over the serial line as "id=value".
type Signal struct {
	ID   string      `json:"id"`
	Name rocket.Text `json:"name"`
	Unit string      `json:"unit"`
	Sim  struct {
		Base     float64 `json:"base"`
		PerMetre float64 `json:"perMetre"`
		Noise    float64 `json:"noise"`
	} `json:"sim"` // stands in for the sensor in simulated flights
}

// Setting is something a team can choose for a part. HopLab sends it over the serial line as "id=value".
type Setting struct {
	ID      string      `json:"id"`
	Name    rocket.Text `json:"name"`
	Type    string      `json:"type"` // number, switch or choice
	Unit    string      `json:"unit,omitempty"`
	Min     float64     `json:"min"`
	Max     float64     `json:"max"`
	Step    float64     `json:"step,omitempty"`
	Options []Option    `json:"options,omitempty"`
	Default any         `json:"default"`
}

type Option struct {
	Value string      `json:"value"`
	Name  rocket.Text `json:"name"`
}

// Text returns a value as it is sent, and whether the setting allows it.
func (s *Setting) Text(v any) (string, bool) {
	switch x := v.(type) {
	case float64:
		return strconv.FormatFloat(x, 'f', -1, 64), s.Type == "number" && x >= s.Min && x <= s.Max
	case bool:
		if x {
			return "1", s.Type == "switch"
		}
		return "0", s.Type == "switch"
	case string:
		return x, s.Type == "choice" && slices.ContainsFunc(s.Options, func(o Option) bool { return o.Value == x })
	}
	return "", false
}

// Categories sort the payload in Build.
var categories = []string{"", "air", "motion", "light", "position", "measure", "camera", "signal", "experiment", "satellite"}

// Part is the content of a part.json.
type Part struct {
	Format  string      `json:"format"`
	Kind    string      `json:"kind"`
	ID      string      `json:"id"`
	Version string      `json:"version"`
	Name    rocket.Text `json:"name"`
	About   rocket.Text `json:"about"`
	Author  string      `json:"author,omitempty"`
	License string      `json:"license,omitempty"`
	Source  string      `json:"source,omitempty"`
	Color   string      `json:"color"`
	Mass    float64     `json:"mass"`   // g
	Height  float64     `json:"height"` // mm
	Model   string      `json:"model,omitempty"`
	Price   *Price      `json:"price,omitempty"`

	// payload
	Connection string         `json:"connection,omitempty"` // none, switch or serial
	Category   string         `json:"category,omitempty"`   // see categories
	Outputs    []Output       `json:"outputs"`
	Signals    []Signal       `json:"signals"`
	Settings   []Setting      `json:"settings"`
	Camera     *rocket.Camera `json:"camera,omitempty"` // dimensions, lets it go into the camera ring
	Driver     string         `json:"driver,omitempty"` // read by the sensor board that comes with HopLab, see Drivers

	// solid-motor
	Curve string        `json:"curve,omitempty"`
	Motor *rocket.Motor `json:"motor,omitempty"` // read from the curve file

	// battery, propeller-drive, legs
	Battery *rocket.Battery `json:"battery,omitempty"`
	Drive   *rocket.Drive   `json:"drive,omitempty"`
	Legs    *rocket.Legs    `json:"legs,omitempty"`

	Own     bool `json:"own"`     // from the user's folder
	Library bool `json:"library"` // bought part from the library that comes with HopLab
}

var (
	okID       = regexp.MustCompile(`^[a-z][a-z0-9-]{0,39}$`)
	okPort     = regexp.MustCompile(`^[a-z][a-z0-9_]{0,15}$`)
	okColor    = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)
	okValue    = regexp.MustCompile(`^[A-Za-z0-9_.-]{1,16}$`)
	okCurrency = regexp.MustCompile(`^[A-Z]{3}$`)
	okFile     = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9 ._-]{0,79}$`)
)

// Read reads and validates the part in folder dir of f.
func Read(f fs.FS, dir string) (Part, error) {
	p := Part{Outputs: []Output{}, Signals: []Signal{}, Settings: []Setting{}}
	data, err := fs.ReadFile(f, join(dir, "part.json"))
	if err != nil {
		return p, err
	}
	if err := json.Unmarshal(data, &p); err != nil {
		return p, err
	}
	p.Own, p.Library, p.Motor = false, false, nil
	if p.Color == "" {
		p.Color = "#5b6770"
	}
	switch {
	case p.Format != Format:
		return p, fmt.Errorf("format %q: this version reads %q", p.Format, Format)
	case !okID.MatchString(p.ID):
		return p, fmt.Errorf("id %q: use lower-case letters, digits and hyphens", p.ID)
	case p.Name.EN == "":
		return p, errors.New("name is missing")
	case !okColor.MatchString(p.Color):
		return p, errors.New("color must look like #2f7f86")
	case p.Price != nil && (p.Price.Amount <= 0 || !okCurrency.MatchString(p.Price.Currency)):
		return p, errors.New("price needs an amount and a currency such as EUR")
	case p.Source != "" && !strings.HasPrefix(p.Source, "https://"):
		return p, errors.New("source must start with https://")
	}
	if p.Model != "" {
		if !okFile.MatchString(p.Model) || !strings.EqualFold(filepath.Ext(p.Model), ".stl") {
			return p, errors.New("model must be the name of an .stl file in the same folder")
		}
		if i, err := fs.Stat(f, join(dir, p.Model)); err != nil || i.IsDir() {
			return p, fmt.Errorf("the file %s is missing", p.Model)
		}
	}
	for kind, there := range map[string]bool{Battery: p.Battery != nil, Drive: p.Drive != nil, Legs: p.Legs != nil} {
		if there != (p.Kind == kind) {
			return p, fmt.Errorf("a part of kind %s needs its own section, and only that one", p.Kind)
		}
	}
	switch p.Kind {
	case Battery:
		return p, p.checkBattery()
	case Drive:
		return p, p.checkDrive()
	case Legs:
		return p, p.checkLegs()
	case Payload:
		return p, p.checkPayload()
	case SolidMotor:
		if !okFile.MatchString(p.Curve) || !strings.EqualFold(filepath.Ext(p.Curve), ".eng") {
			return p, errors.New("curve must be the name of an .eng file in the same folder")
		}
		data, err := fs.ReadFile(f, join(dir, p.Curve))
		if err != nil {
			return p, fmt.Errorf("the file %s is missing", p.Curve)
		}
		list, err := ParseEng(data)
		if err != nil {
			return p, fmt.Errorf("%s: %w", p.Curve, err)
		}
		m := list[0]
		m.ID, m.Name = p.ID, p.Name.EN
		p.Motor, p.Mass, p.Height = &m, m.Mass, m.Length
		return p, nil
	}
	return p, fmt.Errorf("kind %q: this version knows %s", p.Kind, strings.Join(kinds, ", "))
}

// within reports the first value outside its range.
func within(list ...limit) error {
	for _, x := range list {
		if !(x.v >= x.low && x.v <= x.high) {
			return fmt.Errorf("%s must be between %g and %g", x.name, x.low, x.high)
		}
	}
	return nil
}

type limit = struct {
	name         string
	v, low, high float64
}

func (p *Part) checkBattery() error {
	b := p.Battery
	b.Name, b.Mass, b.Height = p.Name, p.Mass, p.Height
	return within(limit{"mass (g)", p.Mass, 10, 2000}, limit{"height (mm)", p.Height, 10, 300}, limit{"cells", float64(b.Cells), 1, 14}, limit{"capacity (mAh)", b.Capacity, 100, 30000},
		limit{"maxCurrent (A)", b.MaxCurrent, 1, 1000}, limit{"width (mm)", b.Width, 5, 200}, limit{"depth (mm)", b.Depth, 5, 200})
}

func (p *Part) checkDrive() error {
	d := p.Drive
	d.Name, d.Mass = p.Name, p.Mass
	if err := within(limit{"mass (g)", p.Mass, 2, 200}, limit{"diameter (mm)", d.Diameter, 50, 180}, limit{"pitch (mm)", d.Pitch, 10, 250}, limit{"kv", d.KV, 100, 10000}); err != nil {
		return err
	}
	if len(d.Tests) == 0 || len(d.Tests) > 12 {
		return errors.New("tests: 1 to 12 thrust tests are needed")
	}
	for i, t := range d.Tests {
		if t.Cells < 1 || t.Cells > 14 || slices.ContainsFunc(d.Tests[:i], func(o rocket.Test) bool { return o.Cells == t.Cells }) {
			return errors.New("tests: cells must be between 1 and 14, one test for each number")
		}
		if len(t.Rows) == 0 || len(t.Rows) > 50 || t.Rows[len(t.Rows)-1][0] != 100 {
			return errors.New("tests: rows must end with 100 % throttle")
		}
		last := [4]float64{}
		for _, r := range t.Rows {
			if err := within(limit{"thrust (g)", r[1], 1, 20000}, limit{"voltage (V)", r[2], 1, 70}, limit{"current (A)", r[3], .01, 500}); err != nil {
				return fmt.Errorf("tests: %w", err)
			}
			if r[0] <= last[0] || r[1] <= last[1] {
				return errors.New("tests: throttle and thrust must rise from row to row")
			}
			last = r
		}
	}
	return nil
}

func (p *Part) checkLegs() error {
	l := p.Legs
	l.Name, l.Mass = p.Name, p.Mass
	return within(limit{"mass (g)", p.Mass, 5, 1000}, limit{"radius (mm)", l.Radius, 80, 600}, limit{"clearance (mm)", l.Clearance, 110, 400},
		limit{"stiffness (N/m)", l.Stiffness, 100, 10000}, limit{"damping (N s/m)", l.Damping, 0, 200}, limit{"folds (s)", l.Folds, 0, 3})
}

func (p *Part) checkPayload() error {
	switch {
	case p.Mass <= 0 || p.Mass > 1000 || p.Height <= 0 || p.Height > 500:
		return errors.New("mass (g) and height (mm) must be positive and plausible")
	case !slices.Contains(categories, p.Category):
		return fmt.Errorf("category has to be one of%s", strings.Join(categories, " "))
	case !slices.Contains([]string{"", "none", "switch", "serial"}, p.Connection):
		return errors.New("connection must be none, switch or serial")
	case len(p.Outputs) > 4 || len(p.Signals) > 8:
		return errors.New("at most 4 outputs and 8 signals")
	case len(p.Settings) > 8:
		return errors.New("at most 8 settings")
	case len(p.Settings) > 0 && p.Connection != "serial":
		return errors.New("settings need the connection serial")
	}
	if c := p.Camera; c != nil {
		if p.Category != "camera" || c.Width <= 0 || c.Height <= 0 || c.Depth <= 0 || c.Width > 200 || c.Height > 200 || c.Depth > 200 {
			return errors.New("camera needs width, height and depth in mm, and the category camera")
		}
		c.Name, c.Mass = p.Name, p.Mass
	}
	if _, known := Drivers[p.Driver]; p.Driver != "" && (!known || p.Connection != "serial") {
		return fmt.Errorf("driver %q: the sensor board does not know it, or connection is not serial", p.Driver)
	}
	seen := map[string]bool{}
	check := func(id string, t *rocket.Text) error {
		if !okPort.MatchString(id) || seen[id] {
			return fmt.Errorf("id %q is invalid or used twice", id)
		}
		seen[id] = true
		if t.EN == "" {
			t.DE, t.EN = id, id
		}
		return nil
	}
	for i := range p.Outputs {
		if err := check(p.Outputs[i].ID, &p.Outputs[i].Name); err != nil {
			return err
		}
	}
	for i := range p.Signals {
		if err := check(p.Signals[i].ID, &p.Signals[i].Name); err != nil {
			return err
		}
	}
	for i := range p.Settings {
		s := &p.Settings[i]
		if err := check(s.ID, &s.Name); err != nil {
			return err
		}
		if s.Type == "number" && s.Min >= s.Max || s.Type == "choice" && len(s.Options) > 20 {
			return fmt.Errorf("setting %q: min must be below max, and there are at most 20 options", s.ID)
		}
		for k := range s.Options {
			o := &s.Options[k]
			if !okValue.MatchString(o.Value) {
				return fmt.Errorf("setting %q: option %q is invalid", s.ID, o.Value)
			}
			if o.Name.EN == "" {
				o.Name.DE, o.Name.EN = o.Value, o.Value
			}
		}
		if _, ok := s.Text(s.Default); !ok {
			return fmt.Errorf("setting %q: type must be number, switch or choice, with a default it allows", s.ID)
		}
	}
	return nil
}

func join(dir, name string) string {
	if dir == "." || dir == "" {
		return name
	}
	return dir + "/" + name
}

// Dir is the user's part folder.
func Dir() string {
	d, err := os.UserConfigDir()
	if err != nil {
		return ""
	}
	return filepath.Join(d, "hoplab", "parts")
}

// shipped returns the parts in the program. A broken one is a mistake that the tests find.
var shipped = sync.OnceValue(func() (list []Part) {
	for _, pattern := range []string{"*/part.json", "library/*/part.json"} {
		files, _ := fs.Glob(builtin, pattern)
		for _, n := range files {
			p, err := Read(builtin, path.Dir(n))
			if err != nil {
				panic(n + ": " + err.Error())
			}
			p.Library = strings.HasPrefix(n, "library/")
			list = append(list, p)
		}
	}
	return list
})

// Load returns all parts and the problems found in the user's folder.
func Load(dir string) ([]Part, []string) {
	list, problems := []Part{}, []string{}
	ids := map[string]bool{}
	for _, p := range shipped() {
		ids[p.ID] = true
		list = append(list, p)
	}
	read := func(f fs.FS) {
		files, _ := fs.Glob(f, "*/part.json")
		for _, n := range files {
			folder := strings.TrimSuffix(n, "/part.json")
			if strings.HasPrefix(folder, ".") {
				continue // import in progress
			}
			p, err := Read(f, folder)
			if err == nil && ids[p.ID] {
				err = fmt.Errorf("id %q is already in use", p.ID)
			}
			if err == nil && folder != p.ID {
				err = fmt.Errorf("rename the folder to %q, the id of the part", p.ID)
			}
			if err != nil {
				problems = append(problems, folder+": "+err.Error())
				continue
			}
			p.Own, ids[p.ID] = true, true
			list = append(list, p)
		}
	}
	if dir != "" {
		read(os.DirFS(dir))
	}
	sort.SliceStable(list, func(i, j int) bool {
		if list[i].Own != list[j].Own {
			return list[j].Own
		}
		if list[i].Library != list[j].Library {
			return list[j].Library
		}
		return list[i].Name.EN < list[j].Name.EN
	})
	return list, problems
}

// Find returns the part with an id and kind, or nil.
func Find(list []Part, kind, id string) *Part {
	for i := range list {
		if list[i].Kind == kind && list[i].ID == id {
			return &list[i]
		}
	}
	return nil
}

// Kit looks up the parts of a rocket. Those left open are the standard ones.
func Kit(list []Part, c rocket.Config) (k rocket.Kit) {
	or := func(id, standard string) string {
		if id == "" {
			return standard
		}
		return id
	}
	if p := Find(list, SolidMotor, c.Motor); p != nil {
		k.Motor = p.Motor
	}
	if p := Find(list, Battery, or(c.Battery, rocket.StandardBattery)); p != nil {
		k.Battery = p.Battery
	}
	if p := Find(list, Drive, or(c.Drive, rocket.StandardDrive)); p != nil {
		k.Drive = p.Drive
	}
	if p := Find(list, Payload, c.Camera); c.Camera != "" && p != nil {
		k.Camera = p.Camera
	}
	if p := Find(list, Legs, or(c.Legs, rocket.StandardLegs)); p != nil {
		k.Legs = p.Legs
	}
	return k
}

// Motor returns the solid motor with an id.
func Motor(list []Part, id string) (rocket.Motor, bool) {
	if p := Find(list, SolidMotor, id); p != nil {
		return *p.Motor, true
	}
	return rocket.Motor{}, false
}
