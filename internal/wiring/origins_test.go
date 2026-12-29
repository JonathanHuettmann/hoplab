// SPDX-License-Identifier: GPL-3.0-or-later

package wiring

import (
	"os"
	"slices"
	"strings"
	"testing"
)

// The page explains where each flight event comes from. This compares the explanations with the flight programs.
func TestOrigins(t *testing.T) {
	type rule struct{ code, words string }
	for rocket, c := range map[string]struct {
		file  string
		rules map[string]rule
	}{
		"": {"flight", map[string]rule{
			"BOOST": {`if t > 2.5 then enter("BOOST")`, "2.5 s"}, "BOOST2": {"tilt < 20 and spin < 2 and h > 8 and sink < -5", "8 m"}, "COAST": {"calm > 10 or t > 4", "4 s"}, "FALL": {`if sink > 0 then enter("FALL")`, "below 0"},
			"BRAKE": {"sink * sink / (2 * (can or BRAKE:get()))", "just enough"}, "LAND": {"if h < 1.2 and sink < 1.2 and (seen or not hs.wrong) or still > 150 then", "stands still"}, "DONE": {`if not arming:is_armed() then enter("DONE")`, "aborted"}, "EMERGENCY": {"tilt > 50 or spin > 5", "50°"}}},
		"high": {"high", map[string]rule{
			"BOOST": {`if t > 1 then enter("BOOST")`, "1 s"}, "COAST": {"calm > 5 and force < 0.3", "0.3 g"}, "RELEASE": {`"OPEN", 14)`, "14 m/s"}, "UNFOLD": {`if t > 0.5 then share = WEIGHT:get(); enter("UNFOLD")`, "0.5 s"},
			"FALL": {"tilt < 25 and side < 6", "steadily"}, "FLIP": {`"FLIP", 130)`, "130 m"}, "BRAKE": {"if legs_at and open(8) then", "legs"}, "LAND": {"if h < 1.2 and sink < 1.2 and (seen or not hs.wrong) or still > 2 then", "stands still"},
			"DONE": {`if not arming:is_armed() then enter("DONE")`, "aborted"}, "EMERGENCY": {`"an arm stays shut"`, "arm or leg"}}},
		"engine": {"hybrid", map[string]rule{
			"BOOST": {`if t > 1.5 then calm = 0; enter("BOOST")`, "1.5 s"}, "COAST": {"h > 0.05 or push_now > 1.02 * mass * G", "5 cm"}, "FALL": {"if rest < 0.6 or t > 30 or abort", "0.6 m"}, "BRAKE": {`goal < SINK:get() then enter("BRAKE")`, "just enough"},
			"LAND": {`if h < 1.5 and phase ~= "LAND" and not blind then`, "1.5 m"}, "DONE": {`valve(0); enter("DONE")`, "valve"}, "EMERGENCY": {"tilt > 45 or", "45°"}}},
	} {
		lua, err := os.ReadFile("../onboard/" + c.file + ".lua")
		if err != nil {
			t.Fatal(err)
		}
		for _, e := range Events(rocket) {
			r, ok := c.rules[e]
			o := Origins[rocket][e]
			if !ok || !slices.Contains(phases, e) || !strings.Contains(o.Rule.EN, r.words) || o.Rule.DE == "" || len(o.From) == 0 {
				t.Errorf("%q %s is not explained: %+v", rocket, e, o)
			}
			if !strings.Contains(string(lua), r.code) {
				t.Errorf("%s.lua has changed for %s: check the text in origins.go, then this test", c.file, e)
			}
			for _, f := range o.From {
				if !slices.ContainsFunc(Sensors, func(s Sensor) bool { return s.ID == f }) {
					t.Errorf("%s: unknown sensor %s", e, f)
				}
			}
		}
		if len(c.rules) != len(Events(rocket)) {
			t.Errorf("%q: %v", rocket, Events(rocket))
		}
	}
}

func TestCatalog(t *testing.T) {
	seen := map[string]bool{}
	for _, f := range Steps {
		if seen[f.Type] || f.Name.DE == "" || f.Name.EN == "" || f.About.DE == "" || f.About.EN == "" {
			t.Errorf("%+v", f)
		}
		seen[f.Type] = true
		if f.Module != "" && !slices.ContainsFunc(Modules, func(m Module) bool { return m.ID == f.Module }) {
			t.Error("unknown module", f.Module)
		}
	}
	for _, v := range Values {
		if !slices.ContainsFunc(Modules, func(m Module) bool { return m.ID == v.Module }) || v.Origin.Rule.DE == "" || len(v.Origin.From) == 0 {
			t.Errorf("%+v", v)
		}
	}
}
