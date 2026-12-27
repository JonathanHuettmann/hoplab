// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/JonathanHuettmann/hoplab/internal/rocket"
)

// Whoever chooses motors that are too strong gets ways out, and each of them works.
func TestWaysOut(t *testing.T) {
	head := map[string]string{"X-HopLab": "1"}
	plan := func(c rocket.Config) (a struct {
		Report rocket.Report `json:"report"`
	}) {
		b, _ := json.Marshal(map[string]any{"rocket": c, "payload": []any{}, "wiring": map[string]any{"nodes": []any{}, "edges": []any{}}})
		w := do(t, "POST", "/api/plan", string(b), head)
		if err := json.Unmarshal(w.Body.Bytes(), &a); err != nil {
			t.Fatal(err, w.Body.String())
		}
		return
	}
	for name, c := range map[string]struct {
		rocket rocket.Config
		want   string
	}{
		"three D9":         {rocket.Config{Motor: "d9", Count: 3, Fins: true, Assist: 1.3}, "Faster propellers"},
		"two E20":          {rocket.Config{Motor: "e20", Count: 2, Fins: true, Assist: 1.3}, "Large tail fins"},
		"two pairs of E20": {rocket.Config{Motor: "e20", Count: 2, Stages: 2, Fins: true, Assist: 1.3}, "Large tail fins"},
		"three E31":        {rocket.Config{Motor: "motor-cesaroni-e31", Count: 3, Fins: true, Large: true, Assist: 1.3}, "Tail fins with flaps"},
		"two F44":          {rocket.Config{Motor: "motor-aerotech-f44", Count: 2, Fins: true, Large: true, Assist: 1.3}, "Only 1 motor"},
	} {
		var fixes []rocket.Fix
		for _, i := range plan(c.rocket).Report.Issues {
			fixes = append(fixes, i.Fixes...)
		}
		seen := false
		for _, f := range fixes {
			seen = seen || strings.HasPrefix(f.Text.EN, c.want)
			if after := plan(f.Rocket).Report; blocked(after.Issues) {
				t.Errorf("%s: %q leaves %v", name, f.Text.EN, after.Issues)
			}
			t.Log(name, "->", f.Text.EN, "|", f.Text.DE)
		}
		if !seen {
			t.Errorf("%s: no proposal %q", name, c.want)
		}
	}
}
