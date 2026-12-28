// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"slices"
	"testing"

	"github.com/JonathanHuettmann/hoplab/internal/rocket"
	"github.com/JonathanHuettmann/hoplab/parts"
)

func listOf(c rocket.Config, hover bool, wind float64, loads ...rocket.Load) (*session, []string) {
	all, _ := parts.Load("")
	kit := parts.Kit(all, c)
	s := &session{list: checklist(c, kit, rocket.Compute(c, kit, loads), hover, wind), ticks: map[string]Tick{}}
	ids := []string{}
	for _, p := range s.list {
		ids = append(ids, p.ID)
	}
	return s, ids
}

func TestChecklistFitsTheRocket(t *testing.T) {
	std := rocket.Config{Motor: "d9", Count: 1, Fins: true, Assist: 1.3}
	high := rocket.Config{Airframe: rocket.High, Motor: rocket.HighMotor, Battery: rocket.HighBattery, Drive: rocket.HighDrive, Legs: rocket.HighLegs, Count: 1}
	for _, c := range []struct {
		name     string
		cfg      rocket.Config
		hover    bool
		has, not []string
	}{
		{"standard", std, false, []string{"permit", "igniter", "chute", "level", "plug", "radio", "record"}, []string{"tether", "tower", "folded", "tracker"}},
		{"flaps", rocket.Config{Motor: "e20", Count: 2, Fins: true, Large: true, Flaps: true, Assist: 1.3}, false, []string{"flaps"}, nil},
		{"hover", std, true, []string{"tether", "battery", "away"}, []string{"igniter", "chute", "plug", "wait", "permit"}},
		{"kilometre", high, false, []string{"tower", "folded", "igniter", "tracker"}, []string{"tether", "level"}},
		{"engine", rocket.Config{Engine: "hybrid-80n"}, false, []string{"igniter", "chute"}, []string{"tether", "tower"}},
	} {
		s, ids := listOf(c.cfg, c.hover, 4)
		for _, id := range c.has {
			if !slices.Contains(ids, id) {
				t.Errorf("%s: %q is missing", c.name, id)
			}
		}
		for _, id := range c.not {
			if slices.Contains(ids, id) {
				t.Errorf("%s: %q does not belong there", c.name, id)
			}
		}
		slices.Sort(ids)
		if len(slices.Compact(slices.Clone(ids))) != len(ids) {
			t.Errorf("%s: a point twice", c.name)
		}
		for _, p := range s.list {
			if p.Name.DE == "" || p.Name.EN == "" || p.Why.DE == "" || p.Why.EN == "" {
				t.Errorf("%s: %q without text", c.name, p.ID)
			}
		}
	}
	if _, ids := listOf(high, false, 0, rocket.Load{Mass: 330, Height: 115, Satellite: true}); !slices.Contains(ids, "satellite") {
		t.Error("the satellite is missing")
	}
}

// The igniter is connected last: these points stay locked until everything else is done, and lock again when something is undone.
func TestChecklistOrder(t *testing.T) {
	s, _ := listOf(rocket.Config{Motor: "d9", Count: 1, Fins: true, Assist: 1.3}, false, 4)
	s.kind = "real"
	if s.tick("igniter", true, "A") == nil || s.tick("nope", true, "A") == nil {
		t.Error("accepted too early, or unknown")
	}
	for _, p := range s.list {
		if p.Part == partSite || p.Part == partRocket {
			if err := s.tick(p.ID, true, "A"); err != nil {
				t.Fatal(err)
			}
		}
	}
	if s.complete(false) || !s.complete(true) {
		t.Error("completeness is wrong")
	}
	for _, id := range []string{"igniter", "away", "go"} {
		if err := s.tick(id, true, "B"); err != nil {
			t.Fatal(err)
		}
	}
	if !s.complete(false) || s.ticks["go"].By != "B" {
		t.Error("everything is ticked")
	}
	s.tick("battery", false, "A")
	if _, ok := s.ticks["igniter"]; ok || s.complete(true) {
		t.Error("the last points have to open again")
	}
	s.stage = "flying"
	if s.tick("battery", true, "A") == nil || s.tick("off", true, "A") != nil {
		t.Error("in flight only the points for afterwards may change")
	}
}

// In a simulation the list is for practice: any order, and taking back a tick leaves the others alone.
func TestChecklistPractice(t *testing.T) {
	s, _ := listOf(rocket.Config{Motor: "d9", Count: 1, Fins: true, Assist: 1.3}, false, 4)
	s.kind = "sim"
	if s.tick("igniter", true, "A") != nil || s.tick("battery", true, "A") != nil || s.tick("battery", false, "A") != nil {
		t.Error("a point is locked")
	}
	if _, ok := s.ticks["igniter"]; !ok {
		t.Error("the last points must stay ticked")
	}
}
