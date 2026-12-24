package wiring

import (
	"os"
	"os/exec"
	"strings"
	"testing"

	"github.com/mainlydesign/raketenbausatz/hoplab/modules"
)

var bay = []Placed{{"m1", "camera"}, {"m2", "air"}}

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
	mods, bad := modules.Load("")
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

func TestReject(t *testing.T) {
	mods, _ := modules.Load("")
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

func TestModuleValidation(t *testing.T) {
	for _, s := range []string{`{}`, `{"id":"../x","name":{"de":"a"},"mass":1,"height":1}`, `{"id":"a","name":{"de":"a"},"mass":1,"height":1,"color":"red;}"}`,
		`{"id":"a","name":{"de":"a"},"mass":1,"height":1,"signals":[{"id":"x\"]"}]}`, `{"id":"a","name":{"de":"a"},"mass":-1,"height":1}`} {
		if _, err := modules.Parse([]byte(s)); err == nil {
			t.Errorf("accepted: %s", s)
		}
	}
}
