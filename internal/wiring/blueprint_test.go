// SPDX-License-Identifier: GPL-3.0-or-later

package wiring

import (
	"os"
	"reflect"
	"strings"
	"testing"

	"github.com/JonathanHuettmann/hoplab/parts"
)

const example = `<?xml version="1.0"?>
<!-- Counts the seconds above 20 m -->
<blueprint format="hoplab-blueprint/0.1" name="High &amp; warm">
  <module id="air" part="air" name="Outside"><setting id="interval" value="0.5"/></module>
  <module id="cam" part="camera-xiao-sense"/>
  <step id="top" use="phase" event="FALL"/>
  <step id="warm" use="value" signal="air.temp" op="above" value="25"/>
  <step id="way" use="router" mode="first"/>
  <step id="say" use="message" text="{{round(height)}} m, {{air.temp}} C"/>
  <step id="film" use="switch" output="cam.video" mode="on"/>
  <route from="top" to="way"/>
  <route from="warm" to="way"/>
  <route from="way" to="say" filter="height &gt; 20 and air.temp &lt; 40"/>
  <route from="way" to="film" else="true"/>
</blueprint>`

func TestBlueprint(t *testing.T) {
	b, bad := ReadBlueprint([]byte(example))
	if len(bad) > 0 {
		t.Fatal(bad)
	}
	if b.Name != "High & warm" || len(b.Modules) != 2 || len(b.Graph.Nodes) != 5 || b.Graph.Nodes[1].Op != ">" || b.Graph.Edges[2].Filter != "height > 20 and air.temp < 40" || !b.Graph.Edges[3].Else {
		t.Errorf("%+v", b)
	}
	// Written and read again it is the same
	again, bad := ReadBlueprint(b.XML())
	if len(bad) > 0 || !reflect.DeepEqual(b, again) {
		t.Errorf("%v\n%s", bad, b.XML())
	}
	list, _ := parts.Load("")
	// Into a bay that has the sensor under another name, below what is there
	old := Graph{Nodes: []Node{{ID: "n1", Type: "phase", Phase: "DONE", Y: 300}}}
	pay, cam, g := b.Fit([]Placed{{UID: "m1", Module: "camera"}, {UID: "m2", Module: "air"}}, "", old, true, list)
	if len(pay) != 2 || cam != "camera-xiao-sense" || len(g.Nodes) != 6 || g.Nodes[1].ID != "n2" || g.Nodes[1].Y < 400 || g.Nodes[2].Signal != "m2.temp" || g.Edges[2].Filter != "height > 20 and m2.temp < 40" || g.Nodes[4].Text != "{{round(height)}} m, {{m2.temp}} C" || g.Edges[0].From != "n2" {
		t.Errorf("%+v %s %+v", pay, cam, g)
	}
	if p := Compile(g, append(pay, Placed{UID: Cameras, Module: cam}), list, 4, true); !p.OK() {
		t.Errorf("%+v", p.Issues)
	}
	// Into an empty one: the sensor comes along with its setting
	pay, _, g = b.Fit(nil, "", Graph{}, false, list)
	if len(pay) != 1 || pay[0].UID != "air" || pay[0].Settings["interval"] != .5 || len(g.Nodes) != 5 {
		t.Errorf("%+v", pay)
	}
	if n := NewBlueprint("x", pay, "camera-xiao-sense", g); len(n.Modules) != 2 {
		t.Errorf("%+v", n.Modules)
	}
	if n := NewBlueprint("x", pay, "camera-xiao-sense", Graph{Nodes: []Node{{ID: "a", Type: "once"}}}); len(n.Modules) != 0 {
		t.Errorf("modules nobody uses: %+v", n.Modules)
	}
}

func TestBlueprintProblems(t *testing.T) {
	wrap := func(s string) string { return "<blueprint format=\"hoplab-blueprint/0.1\">\n" + s + "\n</blueprint>" }
	for in, want := range map[string]string{
		"":                                  "no steps",
		"<html></html>":                     "Unexpected element <html>",
		"<blueprint format=\"x\"/>":         "Cannot read format",
		wrap("<step id='a' use='ignite'/>"): "line 2: Unknown step use=\"ignite\". Possible are: phase",
		wrap("<step id='a' use='phase' evnt='FALL'/>"):                   "phase has no attribute \"evnt\". Possible are: id, use, label",
		wrap("<step id='a' use='timer' value='x'/>"):                     "value is not a number",
		wrap("<step id='a' use='value' value='1'/>"):                     "Missing: signal",
		wrap("<step id='a' use='router' mode='best'/>"):                  "Possible are: all, first",
		wrap("<step id='a' use='once'/><step id='a' use='once'/>"):       "id of its own",
		wrap("<step id='a' use='once'/><route from='a' to='b'/>"):        "names the step \"b\"",
		wrap("<step id='a' use='once'>"):                                 "Not valid XML",
		wrap("<module id='1x' part='air'/><step id='a' use='once'/>"):    "The module needs an id",
		wrap("<step id='a' use='once'><step id='b' use='once'/></step>"): "Unexpected element <step>",
	} {
		_, bad := ReadBlueprint([]byte(in))
		found := false
		for _, p := range bad {
			found = found || strings.Contains(p.Error(), want)
		}
		if !found {
			t.Errorf("%s\n got %v, want %q", in, bad, want)
		}
	}
}

// The files in docs are made by the program: go run . blueprint guide > docs/blueprint-reference.md, and the same with schema
func TestDocs(t *testing.T) {
	for name, want := range map[string]string{"blueprint.xsd": string(Schema())} {
		if b, err := os.ReadFile("../../docs/" + name); err != nil || string(b) != want {
			t.Errorf("docs/%s is out of date: go run . blueprint schema > docs/%s", name, name)
		}
	}
}

func TestArrange(t *testing.T) {
	g := Graph{Nodes: []Node{{ID: "a"}, {ID: "b"}, {ID: "c"}, {ID: "d"}, {ID: "e"}, {ID: "f"}}, Edges: line("a b d", "a c d", "e f", "f e")}
	g = Arrange(g)
	at := map[[2]float64]bool{}
	for _, n := range g.Nodes {
		if at[[2]float64{n.X, n.Y}] {
			t.Errorf("two steps at one place: %+v", g.Nodes)
		}
		at[[2]float64{n.X, n.Y}] = true
	}
	if g.Nodes[3].X != 40+2*StepX {
		t.Errorf("%+v", g.Nodes)
	}
}

func FuzzBlueprint(f *testing.F) {
	f.Add(example)
	f.Fuzz(func(t *testing.T, s string) {
		b, bad := ReadBlueprint([]byte(s))
		if len(bad) == 0 {
			if _, bad = ReadBlueprint(b.XML()); len(bad) > 0 {
				t.Errorf("%v\n%s", bad, b.XML())
			}
		}
	})
}
