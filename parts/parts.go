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
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"

	"github.com/mainlydesign/hoplab/internal/rocket"
)

//go:embed */part.json */*.eng
var builtin embed.FS

const (
	Format     = "hoplab-part/0.1"
	Payload    = "payload"
	SolidMotor = "solid-motor"
)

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

	// payload
	Connection string    `json:"connection,omitempty"` // none, switch or serial
	Outputs    []Output  `json:"outputs"`
	Signals    []Signal  `json:"signals"`
	Settings   []Setting `json:"settings"`

	// solid-motor
	Curve string        `json:"curve,omitempty"`
	Motor *rocket.Motor `json:"motor,omitempty"` // read from the curve file

	Own bool `json:"own"` // from the user's folder
}

var (
	okID    = regexp.MustCompile(`^[a-z][a-z0-9-]{0,39}$`)
	okPort  = regexp.MustCompile(`^[a-z][a-z0-9_]{0,15}$`)
	okColor = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)
	okValue = regexp.MustCompile(`^[A-Za-z0-9_.-]{1,16}$`)
	okFile  = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9 ._-]{0,79}$`)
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
	p.Own, p.Motor = false, nil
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
	switch p.Kind {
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
	return p, fmt.Errorf("kind %q: this version knows %s and %s", p.Kind, Payload, SolidMotor)
}

func (p *Part) checkPayload() error {
	switch {
	case p.Mass <= 0 || p.Mass > 1000 || p.Height <= 0 || p.Height > 500:
		return errors.New("mass (g) and height (mm) must be positive and plausible")
	case !slices.Contains([]string{"", "none", "switch", "serial"}, p.Connection):
		return errors.New("connection must be none, switch or serial")
	case len(p.Outputs) > 4 || len(p.Signals) > 8:
		return errors.New("at most 4 outputs and 8 signals")
	case len(p.Settings) > 8:
		return errors.New("at most 8 settings")
	case len(p.Settings) > 0 && p.Connection != "serial":
		return errors.New("settings need the connection serial")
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

// Load returns all parts and the problems found in the user's folder.
func Load(dir string) ([]Part, []string) {
	list, problems := []Part{}, []string{}
	ids := map[string]bool{}
	read := func(f fs.FS, own bool) {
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
			if err == nil && own && folder != p.ID {
				err = fmt.Errorf("rename the folder to %q, the id of the part", p.ID)
			}
			if err != nil {
				problems = append(problems, folder+": "+err.Error())
				continue
			}
			p.Own, ids[p.ID] = own, true
			list = append(list, p)
		}
	}
	read(builtin, false)
	if dir != "" {
		read(os.DirFS(dir), true)
	}
	sort.SliceStable(list, func(i, j int) bool {
		if list[i].Own != list[j].Own {
			return list[j].Own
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

// Motor returns the solid motor with an id.
func Motor(list []Part, id string) (rocket.Motor, bool) {
	if p := Find(list, SolidMotor, id); p != nil {
		return *p.Motor, true
	}
	return rocket.Motor{}, false
}
