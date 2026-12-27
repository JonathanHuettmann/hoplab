// SPDX-License-Identifier: GPL-3.0-or-later

package wiring

import (
	"os"
	"os/exec"
	"strings"
	"testing"

	"github.com/JonathanHuettmann/hoplab/parts"
)

var bay = []Placed{{UID: "m1", Module: "camera"}, {UID: "m2", Module: "air"}}

// line connects steps: "a b c" leads from a to b to c
func line(routes ...string) (out []Edge) {
	for _, r := range routes {
		s := strings.Fields(r)
		for i := 1; i < len(s); i++ {
			out = append(out, Edge{From: s[i-1], To: s[i]})
		}
	}
	return out
}

func sample() Graph {
	return Graph{Nodes: []Node{
		{ID: "a", Type: "phase", Phase: "FALL"}, {ID: "b", Type: "switch", Output: "m1.shutter", Mode: "pulse", Value: .5},
		{ID: "c", Type: "phase", Phase: "BOOST"}, {ID: "d", Type: "record", Mode: "start"},
		{ID: "e", Type: "value", Signal: "height", Op: ">", Value: 15}, {ID: "f", Type: "delay", Value: 1},
		{ID: "g", Type: "message", Text: "15 m \"erreicht\"\n os.execute() ü"}, {ID: "h", Type: "timer", Value: 1}, {ID: "i", Type: "if", Signal: "m2.temp", Op: "<", Value: 50},
		{ID: "j", Type: "once"}, {ID: "k", Type: "switch", Output: "m1.video", Mode: "on"},
	}, Edges: line("a b", "c d", "e f g", "h i j k")}
}

func TestCompile(t *testing.T) {
	mods, bad := parts.Load("")
	if len(bad) > 0 || len(mods) < 5 {
		t.Fatal(bad, len(mods))
	}
	for _, simulated := range []bool{true, false} {
		p := Compile(sample(), bay, mods, 4, simulated)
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
		r := Compile(Graph{}, []Placed{p}, mods, 4, false)
		return &r
	}
	p := set(Placed{Name: "  Außenluft ", Settings: map[string]any{"interval": .5}, Signals: map[string]Adjust{"humidity": {Off: true}, "temp": {Offset: -1.5}}})
	if !p.OK() || len(p.Channels) != 2 || p.Channels[0].Label.EN != "Außenluft: Temperature" {
		t.Errorf("%+v %+v", p.Channels, p.Issues)
	}
	for _, want := range []string{`"sensors=scd4x"`, `"scd4x.interval=0.5"`, `"scd4x.temp"`, "offset = -1.5"} {
		if !strings.Contains(p.Lua, want) {
			t.Errorf("%s is missing", want)
		}
	}
	if strings.Contains(p.Lua, `"scd4x.humidity"`) {
		t.Error("a value that is switched off is still sent")
	}
	if p := set(Placed{}); !strings.Contains(p.Lua, `"scd4x.interval=1"`) {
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
		"loop":    {[]Node{{ID: "a", Type: "delay", Value: 1}, {ID: "b", Type: "once"}}, line("a b a")},
		"output":  {[]Node{{ID: "a", Type: "switch", Output: "m9.x", Mode: "on"}}, nil},
		"signal":  {[]Node{{ID: "a", Type: "value", Signal: "os.exit()", Op: ">", Value: 1}}, nil},
		"op":      {[]Node{{ID: "a", Type: "value", Signal: "height", Op: "or os.exit() >", Value: 1}}, nil},
		"phase":   {[]Node{{ID: "a", Type: "phase", Phase: "x"}}, nil},
		"type":    {[]Node{{ID: "a", Type: "ignite"}}, nil},
		"mode":    {[]Node{{ID: "a", Type: "switch", Output: "m1.shutter", Mode: "x"}}, nil},
		"edge":    {[]Node{{ID: "a", Type: "once"}}, line("a z")},
		"timer 0": {[]Node{{ID: "a", Type: "timer"}}, nil},
	} {
		if p := Compile(g, bay, mods, 4, true); p.OK() || p.Lua != "" {
			t.Errorf("%s: accepted", name)
		}
	}
}

func TestSensorBoard(t *testing.T) {
	mods, _ := parts.Load("")
	issues := func(ids ...string) (warn, info int, lua string) {
		var bay []Placed
		for i, id := range ids {
			bay = append(bay, Placed{UID: "m" + string(rune('1'+i)), Module: id})
		}
		p := Compile(Graph{}, bay, mods, 4, false)
		if !p.OK() {
			t.Fatal(ids, p.Issues)
		}
		for _, i := range p.Issues {
			if i.Level == "warning" {
				warn++
			} else {
				info++
			}
		}
		return warn, info, p.Lua
	}
	for _, c := range []struct {
		ids        string
		warn, info int
	}{
		{"sensor-sht45 sensor-bmp390 sensor-bno085", 0, 0},
		{"sensor-sht45 sensor-sht40", 0, 1},                 // the second one moves
		{"sensor-ltr390 sensor-ens160", 0, 1},               // only the ENS160 can move
		{"sensor-ens160 sensor-ltr390", 0, 1},               // in any order
		{"sensor-tsl2591 sensor-vl53l0x", 1, 0},             // 0x29, no choice
		{"sensor-ms8607 sensor-bme280", 0, 0},               // 0x76 and 0x77
		{"sensor-ms8607 sensor-bme280 sensor-bmp390", 1, 0}, // nothing left for the third
		{"sensor-max31855 sensor-sph0645", 1, 0},            // same pin
		{"sensor-max31855 sensor-max31865 sensor-hx711", 0, 0},
		{"sensor-sht45 own-board", 1, 0}, // two boards on one line
	} {
		warn, info, _ := issues(strings.Fields(c.ids)...)
		if warn != c.warn || info != c.info {
			t.Errorf("%s: %d warnings and %d hints, want %d and %d", c.ids, warn, info, c.warn, c.info)
		}
	}
	if _, jumper := parts.Clash([]string{"sht4x", "sht4x"}); len(jumper) != 1 || jumper[1] != 0x45 {
		t.Errorf("the second sensor should move, not the first: %v", jumper)
	}
	_, _, lua := issues("sensor-sht45", "sensor-sht40", "sensor-hx711")
	for _, want := range []string{`"sensors=sht4x,sht4x,hx711"`, `"sht4x.temp"`, `"sht4x_2.temp"`, `"sht4x_2.interval=0.2"`, `"hx711.scale=0"`} {
		if !strings.Contains(lua, want) {
			t.Errorf("%s is missing", want)
		}
	}
}
