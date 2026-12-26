// SPDX-License-Identifier: GPL-3.0-or-later

// Package rockets holds ready-made rockets to start from. Each file is a project with a few words about it.
// The figures under "tested" are written by a test, see docs/ready-made-rockets.md.
package rockets

import (
	"embed"
	"encoding/json"

	"github.com/JonathanHuettmann/hoplab/internal/rocket"
)

//go:embed *.json
var files embed.FS

// Purposes a rocket can have, in the order they are shown.
var Purposes = []string{"learn", "film", "measure", "satellite", "research"}

// Tested is what came out of simulated flights with random wind, weight and thrust.
type Tested struct {
	Flights int        `json:"flights"`
	Landed  int        `json:"landed"`
	Wind    float64    `json:"wind"`   // m/s, the most
	Height  [3]float64 `json:"height"` // m: lowest, median, highest
}

type Rocket struct {
	Format  string          `json:"format"`
	ID      string          `json:"id"`
	License string          `json:"license"`
	Name    rocket.Text     `json:"name"`
	About   rocket.Text     `json:"about"`
	Purpose []string        `json:"purpose"`
	Tested  *Tested         `json:"tested"`
	Project json.RawMessage `json:"project"`
}

// All returns the ready-made rockets.
func All() ([]Rocket, error) {
	list, err := files.ReadDir(".")
	if err != nil {
		return nil, err
	}
	var out []Rocket
	for _, f := range list {
		b, err := files.ReadFile(f.Name())
		if err != nil {
			return nil, err
		}
		var r Rocket
		if err := json.Unmarshal(b, &r); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, nil
}
