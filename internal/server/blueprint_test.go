// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"context"
	"os"
	"regexp"
	"strings"
	"testing"

	"github.com/JonathanHuettmann/hoplab/internal/wiring"
	"github.com/JonathanHuettmann/hoplab/rockets"
)

func ready(t *testing.T, id string) Project {
	t.Helper()
	all, err := rockets.All()
	if err != nil {
		t.Fatal(err)
	}
	for _, r := range all {
		if r.ID == id {
			p, err := ReadProject(r.Project)
			if err != nil {
				t.Fatal(err)
			}
			return p
		}
	}
	t.Fatal("no rocket", id)
	return Project{}
}

// The wiring of every ready-made rocket survives the way through XML.
func TestExportImport(t *testing.T) {
	all, _ := rockets.All()
	for _, r := range all {
		p := ready(t, r.ID)
		xml, issues := string(p.Export()), len(p.Check())
		if len(p.Wiring.Nodes) == 0 {
			continue
		}
		if bad := p.Import([]byte(xml), false); len(bad) > 0 {
			t.Errorf("%s: %v", r.ID, bad)
		}
		if again := string(p.Export()); again != xml || len(p.Check()) != issues {
			t.Errorf("%s changed:\n%s\n%s", r.ID, xml, again)
		}
	}
}

func TestGuide(t *testing.T) {
	p := ready(t, "first-hop")
	guide := p.Guide()
	if b, err := os.ReadFile("../../docs/blueprint-reference.md"); err != nil || string(b) != guide {
		t.Error("docs/blueprint-reference.md is out of date: go run . blueprint guide > docs/blueprint-reference.md")
	}
	// Every example has to work
	n := 0
	for _, file := range []string{guide, read1(t, "../../docs/blueprint.md")} {
		for _, m := range regexp.MustCompile("(?s)```xml\n(.*?)```").FindAllStringSubmatch(file, -1) {
			n++
			q := ready(t, "first-hop")
			if bad := q.Import([]byte(m[1]), false); len(bad) > 0 {
				t.Error(bad)
			}
			if i := q.Check(); len(i) > 0 {
				t.Errorf("%+v", i)
			}
		}
	}
	if n < 2 {
		t.Error("examples:", n)
	}
	high := ready(t, "cansat-drop")
	if g := high.Guide(); !strings.Contains(g, "`RELEASE`") || strings.Contains(guide, "`RELEASE`") {
		t.Error("the reference lists the wrong events")
	}
}
func read1(t *testing.T, name string) string {
	b, err := os.ReadFile(name)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func TestImportMissingPart(t *testing.T) {
	p := ready(t, "first-hop")
	bad := p.Import([]byte(`<blueprint format="`+wiring.BlueprintFormat+`"><module id="m9" part="warp-drive"/><step id="a" use="phase"/></blueprint>`), true)
	if len(bad) != 1 || !strings.Contains(bad[0].Error(), "warp-drive") {
		t.Error(bad)
	}
}

// A blueprint with every kind of step, flown with the original ArduPilot software. It misses functions of a normal Lua, so a
// program can be right on the computer and still fail there.
func TestFlyBlueprint(t *testing.T) {
	if os.Getenv("HOPLAB_FLY") == "" {
		t.Skip("set HOPLAB_FLY=1 to fly")
	}
	p := ready(t, "first-hop")
	if bad := p.Import([]byte(read1(t, "testdata/every-step.xml")), false); len(bad) > 0 {
		t.Fatal(bad)
	}
	trial, err := p.Try(context.Background(), "")
	if err != nil || trial.Result.Outcome != "landed" {
		t.Fatalf("%v %+v", err, trial.Result)
	}
	runs := map[string]int{}
	for _, r := range trial.Ran {
		runs[r.Step]++
	}
	for _, n := range p.Wiring.Nodes {
		if (runs[n.ID] == 0) != (n.ID == "low") { // the router takes the other way
			t.Errorf("%s ran %d times", n.ID, runs[n.ID])
		}
	}
	if runs["shots"] != 3 || runs["turn"] != 1 {
		t.Error(runs)
	}
}

// The page offers the rule behind an event as a condition to change. Both have to start at the same moment of the flight.
func TestOwnRules(t *testing.T) {
	if os.Getenv("HOPLAB_FLY") == "" {
		t.Skip("set HOPLAB_FLY=1 to fly")
	}
	for id, kind := range map[string]string{"first-hop": "", "cansat-drop": "high", "engine-hop": "engine"} {
		p := ready(t, id)
		p.Wiring = wiring.Graph{}
		for _, e := range wiring.Events(kind) {
			own := wiring.Origins[kind][e].Own
			if own == "" || e == "EMERGENCY" {
				continue
			}
			p.Wiring.Nodes = append(p.Wiring.Nodes, wiring.Node{ID: e, Type: "phase", Phase: e}, wiring.Node{ID: "own" + e, Type: "when", Expr: own}, wiring.Node{ID: "say" + e, Type: "message", Text: e})
			p.Wiring.Edges = append(p.Wiring.Edges, wiring.Edge{From: e, To: "say" + e}, wiring.Edge{From: "own" + e, To: "say" + e})
		}
		trial, err := p.Try(context.Background(), "")
		if err != nil || len(trial.Curve) < 40 {
			t.Fatalf("%s: %v, %d points", id, err, len(trial.Curve))
		}
		at := map[string]float64{}
		for _, r := range trial.Ran {
			if _, ok := at[r.Step]; !ok && r.Step != "" {
				at[r.Step] = r.Time
				if r.Run == 0 {
					t.Errorf("%s belongs to no run", r.Step)
				}
			}
		}
		for e, when := range at {
			if own, ok := at["own"+e]; ok && (own < when-.4 || own > when+.4) {
				t.Errorf("%s: %s after %.2f s, the rule after %.2f s", id, e, when, own)
			} else if ok {
				t.Logf("%s: %s after %.2f s, the rule after %.2f s", id, e, when, own)
			} else if len(e) > 3 && e[:3] != "own" && e[:3] != "say" {
				t.Errorf("%s: the rule for %s did not start", id, e)
			}
		}
	}
}
