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
