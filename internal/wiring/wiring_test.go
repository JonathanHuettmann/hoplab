package wiring

import (
	"os"
	"os/exec"
	"strings"
	"testing"

	"github.com/mainlydesign/hoplab/parts"
)

var bay = []Placed{{UID: "m1", Module: "camera"}, {UID: "m2", Module: "air"}}

func sample() Graph {
	return Graph{Nodes: []Node{
		{ID: "a", Type: "phase", Phase: "FALL"}, {ID: "b", Type: "switch", Output: "m1.shutter", Mode: "pulse", Value: .5},
		{ID: "c", Type: "phase", Phase: "BOOST"}, {ID: "d", Type: "record", Mode: "start"},
		{ID: "e", Type: "value", Signal: "height", Op: ">", Value: 15}, {ID: "f", Type: "delay", Value: 1},
		{ID: "g", Type: "message", Text: "15 m \"erreicht\"\n os.execute() ü"}, {ID: "h", Type: "timer", Value: 1}, {ID: "i", Type: "if", Signal: "m2.temp", Op: "<", Value: 50},
		{ID: "j", Type: "once"}, {ID: "k", Type: "switch", Output: "m1.video", Mode: "on"},
	}, Edges: []Edge{{"a", "b"}, {"c", "d"}, {"e", "f"}, {"f", "g"}, {"h", "i"}, {"i", "j"}, {"j", "k"}}}
}

func TestCompile(t *testing.T) {
	mods, bad := parts.Load("")
	if len(bad) > 0 || len(mods) < 5 {
		t.Fatal(bad, len(mods))
	}
	for _, simulated := range []bool{true, false} {
		p := Compile(sample(), bay, mods, simulated)
		if !p.OK() || len(p.Issues) > 0 || p.Lua == "" {
			t.Fatalf("%+v", p.Issues)
		}
		if strings.Contains(p.Lua, `"15 m "`) || !strings.Contains(p.Lua, `"15 m erreicht os.execute() ue"`) {
			t.Error("text is not escaped")
		}
		for _, no := range []string{"94", "95", "vehicle:", "arming:", "param:", "Script1"} {
			if strings.Contains(p.Lua, no) {
				t.Errorf("script reaches %s", no)
			}
		}
		if luac, err := exec.LookPath("luac"); err == nil {
			f := t.TempDir() + "/p.lua"
			os.WriteFile(f, []byte(p.Lua), 0o644)
			if o, err := exec.Command(luac, "-p", f).CombinedOutput(); err != nil {
				t.Errorf("%s", o)
			}
		}
	}
}

func TestModules(t *testing.T) {
	mods, _ := parts.Load("")
	set := func(p Placed) *Program {
		p.UID, p.Module = "m1", "air"
		r := Compile(Graph{}, []Placed{p}, mods, false)
		return &r
	}
	p := set(Placed{Name: "  Außenluft ", Settings: map[string]any{"interval": .5}, Signals: map[string]Adjust{"hum": {Off: true}, "temp": {Offset: -1.5}}})
	if !p.OK() || len(p.Channels) != 2 || p.Channels[0].Label.EN != "Außenluft: Temperature" {
		t.Errorf("%+v %+v", p.Channels, p.Issues)
	}
	for _, want := range []string{`"interval=0.5"`, "offset = -1.5"} {
		if !strings.Contains(p.Lua, want) {
			t.Errorf("%s is missing", want)
		}
	}
	if strings.Contains(p.Lua, `"hum"`) {
		t.Error("a value that is switched off is still sent")
	}
	if p := set(Placed{}); !strings.Contains(p.Lua, `"interval=1"`) {
		t.Error("the default is not sent")
	}
	for _, bad := range []any{0.0, 1e9, "0.5", true, nil, "1\nos.exit()", map[string]any{}} {
		if set(Placed{Settings: map[string]any{"interval": bad}}).OK() {
			t.Errorf("accepted %v", bad)
		}
	}
	if set(Placed{Signals: map[string]Adjust{"temp": {Offset: 1e300}}}).OK() {
		t.Error("accepted a huge correction")
	}
}

func TestReject(t *testing.T) {
	mods, _ := parts.Load("")
	for name, g := range map[string]Graph{
		"loop":    {[]Node{{ID: "a", Type: "delay", Value: 1}, {ID: "b", Type: "once"}}, []Edge{{"a", "b"}, {"b", "a"}}},
		"output":  {[]Node{{ID: "a", Type: "switch", Output: "m9.x", Mode: "on"}}, nil},
		"signal":  {[]Node{{ID: "a", Type: "value", Signal: "os.exit()", Op: ">", Value: 1}}, nil},
		"op":      {[]Node{{ID: "a", Type: "value", Signal: "height", Op: "or os.exit() >", Value: 1}}, nil},
		"phase":   {[]Node{{ID: "a", Type: "phase", Phase: "x"}}, nil},
		"type":    {[]Node{{ID: "a", Type: "ignite"}}, nil},
		"mode":    {[]Node{{ID: "a", Type: "switch", Output: "m1.shutter", Mode: "x"}}, nil},
		"edge":    {[]Node{{ID: "a", Type: "once"}}, []Edge{{"a", "z"}}},
		"timer 0": {[]Node{{ID: "a", Type: "timer"}}, nil},
	} {
		if p := Compile(g, bay, mods, true); p.OK() || p.Lua != "" {
			t.Errorf("%s: accepted", name)
		}
	}
}
