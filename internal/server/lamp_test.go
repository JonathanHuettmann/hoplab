// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"encoding/json"
	"strings"
	"testing"
)

// Without its own simulated flight controller the lamp test does nothing.
func TestLampNeedsItsSimulator(t *testing.T) {
	for _, p := range []string{"press", "cut", "test", "set"} {
		if w := do(t, "POST", "/api/lamp/"+p, `{}`, map[string]string{"X-HopLab": "1"}); w.Code != 409 || !strings.Contains(w.Body.String(), "simulated") {
			t.Error(p, w.Code, w.Body)
		}
	}
	var v struct {
		On     bool
		Faults []string
	}
	if w := do(t, "GET", "/api/lamp", "", nil); json.Unmarshal(w.Body.Bytes(), &v) != nil || v.On || len(v.Faults) != 4 {
		t.Error(w.Body)
	}
}
