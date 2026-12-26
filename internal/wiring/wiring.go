// SPDX-License-Identifier: GPL-3.0-or-later

// Package wiring turns a wiring diagram into an onboard Lua script.
//
// Safety boundary: only the blocks below exist. They read values, switch payload outputs, record and report.
// Propulsion, ignition and parachute cannot be reached. User input ends up in the script only as checked numbers,
// known names or escaped text.
package wiring

import (
	"fmt"
	"math"
	"slices"
	"strings"

	"github.com/JonathanHuettmann/hoplab/internal/onboard"
	"github.com/JonathanHuettmann/hoplab/internal/rocket"
	"github.com/JonathanHuettmann/hoplab/parts"
)

// Cameras is the uid of the two cameras in the camera ring. They share their outputs.
const Cameras = "cam"

// Placed is a module in the payload bay. UID tells two modules of the same kind apart.
type Placed struct {
	UID      string            `json:"uid"`
	Module   string            `json:"module"`
	Name     string            `json:"name,omitempty"`     // chosen by the team
	Mass     float64           `json:"mass,omitempty"`     // g, weighed, 0 for the value of the part
	Settings map[string]any    `json:"settings,omitempty"` // what differs from the defaults of the part
	Signals  map[string]Adjust `json:"signals,omitempty"`
}

// Adjust changes how a value of a module is used.
type Adjust struct {
	Off    bool    `json:"off,omitempty"`
	Offset float64 `json:"offset,omitempty"` // added to every measurement
}

// Title is the name of a module in all displays.
func (p Placed) Title(m *parts.Part) rocket.Text {
	if n := strings.TrimSpace(p.Name); n != "" {
		r := []rune(n)
		n = string(r[:min(len(r), 30)])
		return rocket.Text{DE: n, EN: n}
	}
	return m.Name
}

type Node struct {
	ID     string  `json:"id"`
	Type   string  `json:"type"`
	Phase  string  `json:"phase,omitempty"`
	Signal string  `json:"signal,omitempty"` // "height" or "uid.signal"
	Op     string  `json:"op,omitempty"`     // > or <
	Value  float64 `json:"value"`
	Output string  `json:"output,omitempty"` // "uid.output"
	Mode   string  `json:"mode,omitempty"`   // on, off, pulse / start, stop
	Text   string  `json:"text,omitempty"`
}

type Edge struct {
	From string `json:"from"`
	To   string `json:"to"`
}

type Graph struct {
	Nodes []Node `json:"nodes"`
	Edges []Edge `json:"edges"`
}

// Channel tells the control centre which name belongs to a reported value.
type Channel struct {
	Name   string      `json:"name"` // as sent by the rocket, S1, S2 ...
	Signal string      `json:"signal"`
	Label  rocket.Text `json:"label"`
	Unit   string      `json:"unit"`
}

type Program struct {
	Lua      string         `json:"lua"`
	Issues   []rocket.Issue `json:"issues"`
	Channels []Channel      `json:"channels"`
}

func (p *Program) OK() bool {
	return !slices.ContainsFunc(p.Issues, func(i rocket.Issue) bool { return i.Level == "error" })
}

// base signals every rocket has
var base = []struct {
	id, lua, unit string
	name          rocket.Text
}{
	{"height", "height", "m", rocket.Text{DE: "Höhe", EN: "Height"}},
	{"speed", "speed", "m/s", rocket.Text{DE: "Steiggeschwindigkeit", EN: "Climb speed"}},
	{"load", "load", "g", rocket.Text{DE: "Beschleunigung", EN: "Acceleration"}},
	{"battery", "volts", "V", rocket.Text{DE: "Akkuspannung", EN: "Battery voltage"}},
}

var phases = []string{"BOOST", "BOOST2", "COAST", "FALL", "BRAKE", "LAND", "DONE", "EMERGENCY", "RELEASE", "UNFOLD", "FLIP"}

const (
	maxOutputs = 4 // servo functions Script3 to Script6
	maxNodes   = 60
)

func quote(s string) string {
	var b strings.Builder
	b.WriteByte('"')
	n := 0
	for _, r := range s {
		if n >= 40 {
			break
		}
		switch {
		case r == '"' || r == '\\' || r < 32 || r == 127:
			continue
		case r > 126: // MAVLink texts are ASCII
			t, ok := map[rune]string{'ä': "ae", 'ö': "oe", 'ü': "ue", 'Ä': "Ae", 'Ö': "Oe", 'Ü': "Ue", 'ß': "ss", '°': "deg"}[r]
			if !ok {
				t = "?"
			}
			b.WriteString(t)
			n += len(t)
		default:
			b.WriteRune(r)
			n++
		}
	}
	b.WriteByte('"')
	return b.String()
}

// Compile checks the diagram and generates the script. In simulated flights module values are generated instead of read.
func Compile(g Graph, placed []Placed, mods []parts.Part, simulated bool) Program {
	p := Program{Issues: []rocket.Issue{}, Channels: []Channel{}}
	add := func(level, de, en string) {
		p.Issues = append(p.Issues, rocket.Issue{Level: level, Text: rocket.Text{DE: de, EN: en}, Area: "wire"})
	}
	if len(g.Nodes) > maxNodes {
		add("error", "Zu viele Bausteine, höchstens 60.", "Too many blocks, 60 at most.")
		return p
	}

	signals, outputs := map[string]string{}, map[string]int{}
	var defs, tell strings.Builder
	for _, s := range base {
		signals[s.id] = s.lua
	}
	counts := map[string]int{}
	n := 0
	var board []string // drivers on the sensor board
	var onBoard, talkers []rocket.Text
	times := map[string]int{}
	for _, pl := range placed {
		m := parts.Find(mods, parts.Payload, pl.Module)
		if m == nil {
			t := Missing(pl.Module)
			add("error", t.DE, t.EN)
			continue
		}
		title, suffix := pl.Title(m), ""
		if counts[title.EN]++; counts[title.EN] > 1 {
			suffix = fmt.Sprintf(" %d", counts[title.EN])
		}
		// The sensor board reads several sensors, so it puts the driver in front of each name
		prefix, age := "", 20.
		if m.Driver != "" {
			board = append(board, m.Driver)
			onBoard = append(onBoard, rocket.Text{DE: title.DE + suffix, EN: title.EN + suffix})
			prefix = m.Driver
			if times[m.Driver]++; times[m.Driver] > 1 {
				prefix += fmt.Sprintf("_%d", times[m.Driver])
			}
			prefix += "."
		} else if m.Connection == "serial" {
			talkers = append(talkers, rocket.Text{DE: title.DE + suffix, EN: title.EN + suffix})
		}
		if v, ok := pl.Settings["interval"].(float64); ok && v > 0 {
			age = math.Max(age, 3*v)
		}
		for _, o := range m.Outputs {
			outputs[pl.UID+"."+o.ID] = len(outputs)
		}
		for _, s := range m.Signals {
			a := pl.Signals[s.ID]
			if a.Off {
				continue
			}
			if math.IsNaN(a.Offset) || math.Abs(a.Offset) > 1e6 {
				add("error", "Der Abgleich eines Messwerts ist ungültig.", "The correction of a value is not valid.")
				continue
			}
			n++
			name := fmt.Sprintf("S%d", n)
			signals[pl.UID+"."+s.ID] = fmt.Sprintf("value[%d]", n)
			p.Channels = append(p.Channels, Channel{name, pl.UID + "." + s.ID, rocket.Text{DE: title.DE + suffix + ": " + s.Name.DE, EN: title.EN + suffix + ": " + s.Name.EN}, s.Unit})
			fmt.Fprintf(&defs, "  { name = %q, key = %q, from = %s, age = %g, base = %g, slope = %g, noise = %g, offset = %g },\n", name, prefix+s.ID, quote(title.EN+suffix), age, s.Sim.Base, s.Sim.PerMetre, s.Sim.Noise, a.Offset)
		}
		for _, s := range m.Settings {
			v, set := pl.Settings[s.ID]
			if !set {
				v = s.Default
			}
			text, ok := s.Text(v)
			if !ok {
				t := pl.Title(m)
				add("error", t.DE+": "+s.Name.DE+" hat keinen gültigen Wert.", t.EN+": "+s.Name.EN+" has no valid value.")
				continue
			}
			fmt.Fprintf(&tell, "%q, ", prefix+s.ID+"="+text)
		}
	}
	sensors := ""
	if len(board) > 0 {
		talkers = append(talkers, rocket.Text{DE: "die Sensorplatine", EN: "the sensor board"})
		sensors = fmt.Sprintf("%q, ", "sensors="+strings.Join(board, ","))
	}
	if len(talkers) > 1 {
		add("warning", "Die Rakete hat eine serielle Leitung für die Nutzlast, darauf kann nur eine Platine senden. Hier sind es mehrere: "+join(talkers, true)+".",
			"The rocket has one serial line for the payload, and only one board can send on it. Here are several: "+join(talkers, false)+".")
	}
	pairs, jumper := parts.Clash(board)
	for _, p := range pairs {
		a, b := onBoard[p[0]], onBoard[p[1]]
		if len(parts.Drivers[board[p[1]]].Addresses) > 0 {
			add("warning", a.DE+" und "+b.DE+" haben dieselbe Adresse und funktionieren nicht zusammen an einer Sensorplatine.", a.EN+" and "+b.EN+" have the same address and do not work together on one sensor board.")
		} else {
			add("warning", a.DE+" und "+b.DE+" brauchen dieselben Anschlüsse des QT Py. Mit einem Raspberry Pi Pico als Sensorplatine geht es, außer beide sind vom selben Typ.", a.EN+" and "+b.EN+" need the same pins of the QT Py. A Raspberry Pi Pico as sensor board solves it, unless both are of the same type.")
		}
	}
	for i := range onBoard {
		if a, ok := jumper[i]; ok {
			add("info", fmt.Sprintf("%s braucht die Adresse 0x%X, weil ein anderer Sensor seine nutzt. Sie wird mit einer Lötbrücke auf der Platine eingestellt.", onBoard[i].DE, a),
				fmt.Sprintf("%s needs the address 0x%X, because another sensor uses its own. A solder jumper on its board sets it.", onBoard[i].EN, a))
		}
	}

	index, incoming, out := map[string]int{}, map[string]int{}, map[string][]string{}
	for i, nd := range g.Nodes {
		if _, dup := index[nd.ID]; dup {
			add("error", "Ein Baustein ist doppelt.", "A block exists twice.")
			return p
		}
		index[nd.ID] = i
	}
	for _, e := range g.Edges {
		_, a := index[e.From]
		_, b := index[e.To]
		if !a || !b {
			add("error", "Eine Linie endet im Leeren.", "A line leads nowhere.")
			return p
		}
		if slices.Contains(out[e.From], e.To) {
			continue
		}
		out[e.From] = append(out[e.From], e.To)
		incoming[e.To]++
	}
	// Order from causes to effects. What is left over forms a loop.
	left := map[string]int{}
	var queue, order []string
	for _, nd := range g.Nodes {
		if left[nd.ID] = incoming[nd.ID]; left[nd.ID] == 0 {
			queue = append(queue, nd.ID)
		}
	}
	for len(queue) > 0 {
		id := queue[0]
		queue = queue[1:]
		order = append(order, id)
		for _, t := range out[id] {
			if left[t]--; left[t] == 0 {
				queue = append(queue, t)
			}
		}
	}
	if len(order) < len(g.Nodes) {
		add("error", "Die Verschaltung bildet einen Kreis.", "The wiring forms a loop.")
		return p
	}

	next := func(id string) string {
		var s strings.Builder
		for _, t := range out[id] {
			fmt.Fprintf(&s, " fire[%d]()", index[t]+1)
		}
		return s.String()
	}
	number := func(v, lo, hi float64) (string, bool) {
		return fmt.Sprintf("%g", v), !math.IsNaN(v) && v >= lo && v <= hi
	}
	used := map[int]bool{}
	var fires, watch strings.Builder
	for _, id := range order {
		nd := g.Nodes[index[id]]
		k := index[id] + 1
		trigger := slices.Contains([]string{"phase", "value", "timer"}, nd.Type)
		switch {
		case trigger && len(out[id]) == 0:
			add("warning", "Ein Auslöser ist mit nichts verbunden.", "A trigger is not connected to anything.")
		case !trigger && incoming[id] == 0:
			add("warning", "Ein Baustein wird nie ausgelöst, weil kein Auslöser davor hängt.", "A block never runs because no trigger leads to it.")
		}
		compare := func() (string, bool) {
			src, ok := signals[nd.Signal]
			v, fine := number(nd.Value, -100000, 100000)
			if !ok {
				add("error", "Ein Messwert ist ausgeschaltet oder sein Modul ist nicht mehr im Nutzlastfach.", "A value is switched off or its module is no longer in the payload bay.")
				return "", false
			}
			if !fine || (nd.Op != ">" && nd.Op != "<") {
				add("error", "Ein Vergleich hat keinen gültigen Wert.", "A comparison has no valid value.")
				return "", false
			}
			return fmt.Sprintf("(%s or 0/0) %s %s", src, nd.Op, v), true
		}
		switch nd.Type {
		case "phase":
			if !slices.Contains(phases, nd.Phase) {
				add("error", "Ein Flugereignis ist nicht ausgewählt.", "A flight event is not selected.")
				continue
			}
			fmt.Fprintf(&watch, "  if phase == %d and before ~= %d then%s end\n", slices.Index(onboard.Phases, nd.Phase), slices.Index(onboard.Phases, nd.Phase), next(id))
		case "value":
			c, ok := compare()
			if !ok {
				continue
			}
			fmt.Fprintf(&watch, "  do local is = flying and %s; if is and not was[%d] then%s end; was[%d] = is end\n", c, k, next(id), k)
		case "timer":
			v, ok := number(nd.Value, .2, 600)
			if !ok {
				add("error", "Der Zeitgeber braucht 0,2 bis 600 Sekunden.", "The timer needs 0.2 to 600 seconds.")
				continue
			}
			fmt.Fprintf(&watch, "  if flying and now - (last[%d] or -1e9) >= %s then last[%d] = now;%s end\n", k, v, k, next(id))
		case "if":
			c, ok := compare()
			if !ok {
				continue
			}
			fmt.Fprintf(&fires, "fire[%d] = function() if %s then%s end end\n", k, c, next(id))
		case "delay":
			v, ok := number(nd.Value, 0, 600)
			if !ok {
				add("error", "Die Wartezeit muss zwischen 0 und 600 Sekunden liegen.", "The delay must be between 0 and 600 seconds.")
				continue
			}
			fmt.Fprintf(&fires, "fire[%d] = function() if #later < 40 then later[#later + 1] = { now + %s, function()%s end } end end\n", k, v, next(id))
		case "once":
			fmt.Fprintf(&fires, "fire[%d] = function() if not was[%d] then was[%d] = true;%s end end\n", k, k, k, next(id))
		case "switch":
			o, ok := outputs[nd.Output]
			if !ok {
				add("error", "Ein Schaltausgang gehört zu einem Modul, das nicht mehr im Nutzlastfach ist.", "An output belongs to a module that is no longer in the payload bay.")
				continue
			}
			if o >= maxOutputs {
				add("error", "Die Rakete hat nur 4 Schaltausgänge.", "The rocket has only 4 switched outputs.")
				continue
			}
			if used[o] = true; nd.Mode == "pulse" {
				v, ok := number(nd.Value, .05, 60)
				if !ok {
					add("error", "Ein Impuls muss zwischen 0,05 und 60 Sekunden dauern.", "A pulse must last 0.05 to 60 seconds.")
					continue
				}
				fmt.Fprintf(&fires, "fire[%d] = function() put(%d, true, %s) if #later < 40 then later[#later + 1] = { now + %s, function() put(%d, false) end } end end\n", k, o, quote(nd.Output), v, o)
			} else if nd.Mode == "on" || nd.Mode == "off" {
				fmt.Fprintf(&fires, "fire[%d] = function() put(%d, %t, %s) end\n", k, o, nd.Mode == "on", quote(nd.Output))
			} else {
				add("error", "Ein Schaltausgang weiß nicht, was er tun soll.", "An output does not know what to do.")
			}
		case "record":
			fmt.Fprintf(&fires, "fire[%d] = function() record(%t) end\n", k, nd.Mode != "stop")
		case "message":
			if strings.TrimSpace(nd.Text) == "" {
				add("warning", "Eine Meldung ist leer.", "A message is empty.")
			}
			fmt.Fprintf(&fires, "fire[%d] = function() gcs:send_text(6, \"PL> \" .. %s) end\n", k, quote(nd.Text))
		default:
			add("error", "Unbekannter Baustein.", "Unknown block.")
		}
	}
	if !p.OK() {
		return p
	}
	source := `  -- values arrive on the serial line as "name=value"
  if port then
    for _ = 1, math.min(200, port:available():toint()) do
      local c = port:read()
      if c == 10 then
        local key, v = string.match(line, "^%s*([%w_.]+)%s*=%s*(-?[%d.]+)")
        if key then for i, s in ipairs(signals) do if s.key == key then value[i], heard[i] = (tonumber(v) or 0/0) + s.offset, now end end end
        line = ""
      elseif c >= 32 and #line < 40 then line = line .. string.char(c) end
    end
    for i, s in ipairs(signals) do if heard[i] and now - heard[i] > s.age then value[i] = nil end end
    if not asked and phase < 2 and now > 60 then
      asked = true
      local ok = {}
      for i, s in ipairs(signals) do ok[s.from] = ok[s.from] or heard[i] ~= nil end
      for from, there in pairs(ok) do
        if not there then gcs:send_text(4, "PL no values yet: " .. from) end
      end
    end
    -- settings of the modules, repeated until the flight in case one restarts
    if phase < 2 and now - told > 5 then
      told = now
      for _, t in ipairs(settings) do
        for i = 1, #t do port:write(t:byte(i)) end
        port:write(10)
      end
    end
  end
`
	setup := "local port, line = serial:find_serial(0), \"\"\nif port then port:begin(115200) end\n" +
		"local settings, told, heard, asked = { " + strings.TrimSuffix(sensors+tell.String(), ", ") + " }, -10, {}, false\n"
	loop := "local function loop() step() return loop, 50 end\n"
	if simulated {
		setup = ""
		// Batch flights have no telemetry, so leave traces in files
		loop = `local function note(name, text) local f = io.open(name, "w"); if f then f:write(text); f:close() end end
note("payload.ok", "1")
local function loop()
  local ok, err = pcall(step)
  if not ok then note("payload.err", tostring(err)); gcs:send_text(3, "Lua: " .. tostring(err)) return end
  return loop, 50
end
`
		source = "  for i, s in ipairs(signals) do value[i] = s.base + s.slope * height + s.noise * (math.random() + math.random() - 1) + s.offset end\n"
	}
	p.Lua = fmt.Sprintf(`-- Payload program, generated by HopLab. Changes made here are lost.
local signals = {
%s}
local value, fire, was, last, later = {}, {}, {}, {}, {}
local now, phase, before, flying, sent = 0, 0, 0, false, 0
local height, speed, load, volts = 0, 0, 1, 0
local PHASE = Parameter()
local file, row = nil, 0
%s
local function put(channel, on, name)
  SRV_Channels:set_output_pwm(96 + channel, on and 2000 or 1000)
  if name then gcs:send_text(6, "PL " .. name .. (on and " on" or " off")) end
end
local function record(on)
  if on and not file then
    file = io.open("payload.csv", "w")
    if file then
      file:write("time,phase,height,speed,load,battery")
      for _, s in ipairs(signals) do file:write("," .. s.key .. "_" .. s.name) end
      file:write("\n"); gcs:send_text(6, "PL recording on")
    end
  elseif not on and file then file:close(); file = nil; gcs:send_text(6, "PL recording off") end
end

%s
local function step()
  now = millis():tofloat() * 0.001
  before, phase = phase, math.floor(PHASE:get() + 0.5)
  flying = (phase >= 3 and phase <= 7) or phase >= 10
  local d, v = -ahrs:get_relative_position_D_home(), ahrs:get_velocity_NED()
  height = d
  if v then speed = -v:z() end
  load = ahrs:get_accel():length() / 9.81
  volts = battery:voltage(0) or 0
%s
%s
  for i = #later, 1, -1 do
    if now >= later[i][1] then local f = later[i][2]; table.remove(later, i); f() end
  end
  if file and now - row >= 0.1 then
    row = now
    local cells = { string.format("%%.2f,%%d,%%.2f,%%.2f,%%.2f,%%.2f", now, phase, height, speed, load, volts) }
    for i in ipairs(signals) do cells[#cells + 1] = value[i] and string.format("%%.3f", value[i]) or "" end
    file:write(table.concat(cells, ",") .. "\n")
  end
  if now - sent > 0.25 then
    sent = now
    for i, s in ipairs(signals) do if value[i] then gcs:send_named_float(s.name, value[i]) end end
  end
  if phase == 8 and before ~= 8 then later[#later + 1] = { now + 3, function() record(false) end } end
end

%slocal function start()
  if not PHASE:init("HOP_PHASE") then return start, 200 end
  phase = math.floor(PHASE:get() + 0.5)
  return loop()
end
return start, 500
`, defs.String(), setup, fires.String(), source, watch.String(), loop)
	return p
}

func join(list []rocket.Text, german bool) string {
	var s []string
	for _, t := range list {
		if german {
			s = append(s, t.DE)
		} else {
			s = append(s, t.EN)
		}
	}
	return strings.Join(s, ", ")
}

// Missing is the message for a part that is not on this computer.
func Missing(id string) rocket.Text {
	return rocket.Text{EN: "A part of this project is missing: " + id + ". Import it or take it out of the payload bay.",
		DE: "Ein Teil dieses Projekts fehlt: " + id + ". Importiere es oder nimm es aus dem Nutzlastfach."}
}
