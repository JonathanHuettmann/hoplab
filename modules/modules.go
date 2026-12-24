// SPDX-License-Identifier: GPL-3.0-or-later

// Package modules loads payload modules: the built-in ones and those in the user's folder.
package modules

import (
	"embed"
	"encoding/json"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"sort"

	"github.com/mainlydesign/raketenbausatz/hoplab/internal/rocket"
)

//go:embed */module.json
var builtin embed.FS

type Output struct {
	ID   string      `json:"id"`
	Name rocket.Text `json:"name"`
}

// Signal is a value a module sends over the serial line as "id=value".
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

type Module struct {
	ID         string      `json:"id"`
	Version    string      `json:"version"`
	Name       rocket.Text `json:"name"`
	About      rocket.Text `json:"about"`
	Color      string      `json:"color"`
	Mass       float64     `json:"mass"`       // g
	Height     float64     `json:"height"`     // mm in the payload bay
	Connection string      `json:"connection"` // switch or serial
	Outputs    []Output    `json:"outputs"`
	Signals    []Signal    `json:"signals"`
	Own        bool        `json:"own"` // from the user's folder
}

var (
	okID    = regexp.MustCompile(`^[a-z][a-z0-9-]{0,23}$`)
	okPart  = regexp.MustCompile(`^[a-z][a-z0-9_]{0,15}$`)
	okColor = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)
)

// Parse reads and validates a module.json.
func Parse(data []byte) (Module, error) {
	m := Module{Outputs: []Output{}, Signals: []Signal{}}
	if err := json.Unmarshal(data, &m); err != nil {
		return m, err
	}
	if m.Color == "" {
		m.Color = "#5b6770"
	}
	switch {
	case !okID.MatchString(m.ID):
		return m, fmt.Errorf("id %q: use lower-case letters, digits and hyphens", m.ID)
	case m.Name.DE == "" && m.Name.EN == "":
		return m, fmt.Errorf("name is missing")
	case !okColor.MatchString(m.Color):
		return m, fmt.Errorf("color must look like #2f7f86")
	case m.Mass <= 0 || m.Mass > 1000 || m.Height <= 0 || m.Height > 500:
		return m, fmt.Errorf("mass (g) and height (mm) must be positive and plausible")
	case len(m.Outputs) > 4 || len(m.Signals) > 8:
		return m, fmt.Errorf("at most 4 outputs and 8 signals")
	}
	for _, t := range []*rocket.Text{&m.Name, &m.About} {
		fill(t)
	}
	seen := map[string]bool{}
	check := func(id string, t *rocket.Text) error {
		fill(t)
		if !okPart.MatchString(id) || seen[id] {
			return fmt.Errorf("output or signal id %q is invalid or used twice", id)
		}
		seen[id] = true
		if t.EN == "" {
			t.DE, t.EN = id, id
		}
		return nil
	}
	for i := range m.Outputs {
		if err := check(m.Outputs[i].ID, &m.Outputs[i].Name); err != nil {
			return m, err
		}
	}
	for i := range m.Signals {
		if err := check(m.Signals[i].ID, &m.Signals[i].Name); err != nil {
			return m, err
		}
	}
	return m, nil
}

func fill(t *rocket.Text) {
	if t.DE == "" {
		t.DE = t.EN
	}
	if t.EN == "" {
		t.EN = t.DE
	}
}

// Dir is the user's module folder.
func Dir() string {
	d, err := os.UserConfigDir()
	if err != nil {
		return ""
	}
	return filepath.Join(d, "hoplab", "modules")
}

// Load returns all modules and the problems found in the user's folder.
func Load(dir string) ([]Module, []string) {
	list, problems := []Module{}, []string{}
	ids := map[string]bool{}
	read := func(f fs.FS, own bool, prefix string) {
		files, _ := fs.Glob(f, "*/module.json")
		for _, n := range files {
			data, err := fs.ReadFile(f, n)
			var m Module
			if err == nil {
				m, err = Parse(data)
			}
			if err == nil && ids[m.ID] {
				err = fmt.Errorf("id %q is already in use", m.ID)
			}
			if err != nil {
				problems = append(problems, prefix+n+": "+err.Error())
				continue
			}
			m.Own, ids[m.ID] = own, true
			list = append(list, m)
		}
	}
	read(builtin, false, "")
	sort.Slice(list, func(i, j int) bool { return list[i].Name.EN < list[j].Name.EN })
	if dir != "" {
		read(os.DirFS(dir), true, dir+string(filepath.Separator))
	}
	return list, problems
}
