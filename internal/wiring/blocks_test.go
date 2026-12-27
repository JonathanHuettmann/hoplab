// SPDX-License-Identifier: GPL-3.0-or-later

package wiring

import (
	"os"
	"os/exec"
	"slices"
	"strings"
	"testing"

	"github.com/JonathanHuettmann/hoplab/parts"
)

// stage lets a program run without a flight controller. The rocket climbs to 40 m and comes down again.
const stage = `
select, unpack = nil, nil -- ArduPilot does not have them
local T, H, V = 0, 0, 0
local function none() end
function millis() return { tofloat = function() return T * 1000 end } end
function Parameter() return { init = function() return true end, get = function()
  if T < 2 then return 1 elseif T < 3 then return 3 elseif T < 6 then return 4 elseif T < 10 then return 5 elseif T < 11 then return 7 end return 8 end } end
local function vec(x, y, z) return { x = function() return x end, y = function() return y end, z = function() return z end, length = function() return 9.81 end } end
ahrs = { get_relative_position_D_home = function() return -H end, get_velocity_NED = function() return vec(0, 0, -V) end, get_accel = function() return vec(0, 0, -9.81) end,
  get_relative_position_NED_home = function() return vec(3, 4, -H) end, get_roll_rad = function() return 0.1 end, get_pitch_rad = function() return 0 end, get_gyro = function() return vec(0, 0, 1) end }
battery = { voltage = function() return 15.8 end, current_amps = function() return 12 end, consumed_mah = function() return 80 end }
baro = { get_pressure = function() return 100000 - 12 * H end, get_altitude = function() return H + 0.4 end }
gps = { num_sats = function() return 14 end, status = function() return 4 end, velocity = function() return { z = function() return -2 end } end, ground_speed = function() return 1.5 end }
rangefinder = { status_orient = function() return H < 8 and 4 or 3 end, distance_orient = function() return H + 0.1 end }
SRV_Channels = { set_output_pwm = function(_, c, v) print("pwm", c, v) end }
gcs = { send_text = function(_, _, t) print("text", t) end, send_named_float = none }
serial = { find_serial = none }
local chunk = assert(loadfile(arg[1]))
local f, wait = chunk()
while f and T < 16 do
  H = math.max(0, T < 6 and (T - 2) * 10 or 40 - (T - 6) * 10); V = (T < 2 or T > 10) and 0 or T < 6 and 10 or -10
  local g, w = f(); f, wait = g or f, w or wait
  T = T + (wait or 50) / 1000
end
`

// play compiles the steps and returns what the program does.
func play(t *testing.T, g Graph) string {
	t.Helper()
	exe := lua(t)
	mods, _ := parts.Load("")
	p := Compile(g, bay, mods, 4, false)
	if !p.OK() {
		t.Fatalf("%+v", p.Issues)
	}
	dir := t.TempDir()
	os.WriteFile(dir+"/stage.lua", []byte(stage), 0o644)
	os.WriteFile(dir+"/p.lua", []byte(p.Lua), 0o644)
	c := exec.Command(exe, "stage.lua", "p.lua")
	c.Dir = dir
	out, err := c.CombinedOutput()
	if err != nil {
		t.Fatalf("%v\n%s\n%s", err, out, p.Lua)
	}
	return string(out)
}

func texts(out string) string {
	var l []string
	for _, x := range strings.Split(out, "\n") {
		if s, ok := strings.CutPrefix(x, "text\tPL> "); ok {
			l = append(l, s)
		}
	}
	return strings.Join(l, " | ")
}

func TestSteps(t *testing.T) {
	say := func(id, text string) Node { return Node{ID: id, Type: "message", Text: text} }
	boost, fall := Node{ID: "a", Type: "phase", Phase: "BOOST"}, Node{ID: "a", Type: "phase", Phase: "FALL"}
	for name, c := range map[string]struct {
		g    Graph
		want string
	}{
		"values in a message": {Graph{[]Node{fall, say("b", "{{round(height)}} m, {{tilt}} deg, {{satellites}}, {{pressure/2}}, {{range}} {{m2.temp}}")}, line("a b")}, "40 m, 5.73 deg, 14, 497.63, - -"},
		"filter":              {Graph{[]Node{fall, say("b", "high"), say("c", "low"), say("d", "rest")}, []Edge{{From: "a", To: "b", Filter: "height > 30"}, {From: "a", To: "c", Filter: "height < 30"}, {From: "a", To: "d", Else: true}}}, "high"},
		"rest":                {Graph{[]Node{fall, say("b", "high"), say("d", "rest")}, []Edge{{From: "a", To: "b", Filter: "height > 300"}, {From: "a", To: "d", Else: true}}}, "rest"},
		"router all":          {Graph{[]Node{fall, {ID: "r", Type: "router"}, say("b", "1"), say("c", "2")}, []Edge{{From: "a", To: "r"}, {From: "r", To: "b", Filter: "height > 1"}, {From: "r", To: "c"}}}, "2 | 1"},
		"router first":        {Graph{[]Node{fall, {ID: "r", Type: "router", Mode: "first"}, say("b", "1"), say("c", "2")}, []Edge{{From: "a", To: "r"}, {From: "r", To: "b", Filter: "height > 1"}, {From: "r", To: "c"}}}, "1"},
		"variable":            {Graph{[]Node{{ID: "t", Type: "timer", Value: .2}, {ID: "s", Type: "set", Name: "end", Expr: "max(var.end; height)"}, {ID: "x", Type: "phase", Phase: "DONE"}, say("b", "top {{round(var.end)}} m")}, line("t s", "x b")}, "top 39 m"},
		"counter":             {Graph{[]Node{{ID: "t", Type: "timer", Value: 1}, {ID: "s", Type: "count", Name: "n"}, {ID: "x", Type: "phase", Phase: "LAND"}, say("b", "{{var.n}}")}, line("t s", "x b")}, "8"},
		"repeater":            {Graph{[]Node{boost, {ID: "r", Type: "repeat", Count: 3, Value: .5, Name: "i"}, say("b", "{{var.i}}")}, line("a r b")}, "1 | 2 | 3"},
		"limit":               {Graph{[]Node{{ID: "t", Type: "timer", Value: .2}, {ID: "l", Type: "limit", Value: 3}, say("b", "x")}, line("t l b")}, "x | x | x"},
		"when":                {Graph{[]Node{{ID: "w", Type: "when", Expr: "height > 20 and speed < 0", Value: 1}, say("b", "{{round(height)}}")}, line("w b")}, "29"},
		"average":             {Graph{[]Node{fall, {ID: "g", Type: "aggregate", Expr: "height", Mode: "average", Value: 2, Name: "m"}, say("b", "{{round(var.m)}}")}, line("a g b")}, "30"},
		"slope":               {Graph{[]Node{fall, {ID: "g", Type: "aggregate", Expr: "height", Mode: "slope", Value: 2, Name: "m"}, say("b", "{{round(var.m)}}")}, line("a g b")}, "10"},
		"time":                {Graph{[]Node{fall, say("b", "{{round(time)}} s")}, line("a b")}, "4 s"},
		"after an action":     {Graph{[]Node{fall, say("b", "1"), say("c", "2")}, line("a b c")}, "1 | 2"},
	} {
		if got := texts(play(t, c.g)); got != c.want {
			t.Errorf("%s: %q, want %q", name, got, c.want)
		}
	}
	out := play(t, Graph{[]Node{{ID: "t", Type: "timer", Value: .2}, {ID: "s", Type: "switch", Output: "m1.video", Mode: "level", Expr: "height * 2.5"}}, line("t s")})
	if !strings.Contains(out, "\t1987\n") || !strings.Contains(out, "text\tPL m1.video 92") || strings.Count(out, "text\tPL m1.video") > 11 {
		t.Error("level:", out)
	}
}

func TestStepErrors(t *testing.T) {
	mods, _ := parts.Load("")
	a := Node{ID: "a", Type: "phase", Phase: "FALL"}
	for want, g := range map[string]Graph{
		"Unknown value: var.x":  {[]Node{a, {ID: "b", Type: "set", Name: "y", Expr: "var.x"}}, line("a b")},
		"small letters":         {[]Node{a, {ID: "b", Type: "count", Name: "x\"]"}}, line("a b")},
		"1 to 1000":             {[]Node{a, {ID: "b", Type: "repeat", Name: "i", Count: 1.5, Value: 1}}, line("a b")},
		"function is not":       {[]Node{a, {ID: "b", Type: "aggregate", Name: "i", Expr: "height", Value: 1, Mode: "x"}}, line("a b")},
		"a condition is needed": {[]Node{a, {ID: "b", Type: "once"}}, []Edge{{From: "a", To: "b", Filter: "height"}}},
		"Unknown function":      {[]Node{a, {ID: "b", Type: "message", Text: "{{os.exit()}}"}}, line("a b")},
		"trigger comes first":   {[]Node{a, {ID: "b", Type: "phase", Phase: "DONE"}}, line("a b")},
		"which routes":          {[]Node{a, {ID: "b", Type: "router", Mode: "x"}}, line("a b")},
	} {
		p := Compile(g, bay, mods, 4, true)
		if p.OK() || p.Lua != "" || !strings.Contains(p.Issues[0].Text.EN, want) || p.Issues[0].Node == "" {
			t.Errorf("%s: %+v", want, p.Issues)
		}
	}
}

// Flows stand below each other in the order of the flight, or in the order they really started. The page has the same rule in
// web/src/wire/replay.ts.
func TestFlowOrder(t *testing.T) {
	g := Graph{Nodes: []Node{{ID: "e", Type: "phase", Phase: "EMERGENCY"}, {ID: "d", Type: "phase", Phase: "DONE"}, {ID: "x", Type: "message"}, {ID: "h", Type: "value", Signal: "height", Op: ">"}, {ID: "t", Type: "timer"}, {ID: "b", Type: "phase", Phase: "BOOST"}, {ID: "o", Type: "message"}},
		Edges: []Edge{{From: "b", To: "x"}}}
	got := ""
	for _, f := range Flows(g) {
		got += f[0]
	}
	if got != "xthdeo" {
		t.Error(got)
	}
	y := func(g Graph, id string) float64 {
		return g.Nodes[slices.IndexFunc(g.Nodes, func(n Node) bool { return n.ID == id })].Y
	}
	if a, b := Arrange(g), Arrange(g, "h", "x"); y(a, "b") >= y(a, "h") || y(b, "b") <= y(b, "h") || y(b, "b") != y(b, "x") || y(b, "t") <= y(b, "b") {
		t.Error(a, b)
	}
}
