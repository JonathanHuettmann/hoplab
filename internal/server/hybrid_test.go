// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"encoding/json"
	"testing"
)

func TestEngine(t *testing.T) {
	w := do(t, "GET", "/api/engine", "", nil)
	var d struct {
		Engine struct {
			Measured bool `json:"measured"`
		} `json:"engine"`
		Curve [][3]float64 `json:"curve"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &d); err != nil || w.Code != 200 || len(d.Curve) != 21 || d.Engine.Measured {
		t.Errorf("%d %v %+v", w.Code, err, d)
	}
}

// A project can choose the engine instead of solid motor and propellers. Everything else follows.
func TestEngineProject(t *testing.T) {
	w := do(t, "POST", "/api/plan", `{"name":"x","rocket":{"motor":"d9","count":1,"fins":true,"assist":1.3,"engine":"hybrid-80n","legs":"legs-folding","hop":40},"payload":[{"uid":"m1","module":"camera"}],"wiring":{"nodes":[],"edges":[]}}`, map[string]string{"X-HopLab": "1"})
	var d struct {
		Report struct {
			Mass   float64 `json:"mass"`
			Apogee float64 `json:"apogee"`
			Engine *struct {
				Folding bool `json:"folding"`
			} `json:"engine"`
			Issues []struct {
				Level string `json:"level"`
			} `json:"issues"`
		} `json:"report"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &d); err != nil || w.Code != 200 || d.Report.Engine == nil || !d.Report.Engine.Folding || d.Report.Apogee != 40 || d.Report.Mass < 4800 {
		t.Fatalf("%d %v %s", w.Code, err, w.Body)
	}
	for _, i := range d.Report.Issues {
		if i.Level == "error" {
			t.Error(w.Body)
		}
	}
}
