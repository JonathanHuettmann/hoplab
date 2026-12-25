// SPDX-License-Identifier: GPL-3.0-or-later

package hybrid

import (
	"encoding/json"
	"fmt"
	"os"
	"testing"
)

// The drawing shows figures of this model. The test keeps them up to date: UPDATE=1 go test ./internal/hybrid
func TestFigures(t *testing.T) {
	const file = "../../engines/hybrid-80n/drawings/figures.json"
	s := Standard()
	most, flow := s.Steady(1)
	part, _ := s.Steady(.3)
	e := New(s)
	for i := range 6000 { // 12 s at half opening
		e.Step(.002, .5, i < 500)
	}
	rows := [][2]string{
		{"Largest thrust", fmt.Sprintf("%.0f N", most)}, {"Valve 30 % open", fmt.Sprintf("%.0f N", part)}, {"Flow at full thrust", fmt.Sprintf("%.0f g/s", flow*1000)}, {"Specific impulse", fmt.Sprintf("%.0f s", most/flow/9.81)},
		{"Tank pressure at start", fmt.Sprintf("%.0f bar", New(s).Tank()/1e5)}, {"after 12 s, half open", fmt.Sprintf("%.0f bar", e.Tank()/1e5)}, {"Oxidiser to fuel", fmt.Sprintf("%.1f", e.OF)}, {"Nozzle swing", fmt.Sprintf("± %.0f°", s.Gimbal.Angle)},
	}
	want, _ := json.MarshalIndent(rows, "", " ")
	if os.Getenv("UPDATE") != "" {
		if err := os.WriteFile(file, append(want, '\n'), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	if got, _ := os.ReadFile(file); string(got) != string(want)+"\n" {
		t.Errorf("%s is not up to date, run UPDATE=1 go test ./internal/hybrid and drawings/draw.py", file)
	}
}
