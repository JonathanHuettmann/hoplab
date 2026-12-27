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
	"regexp"
	"slices"
	"strconv"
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
	Height   float64           `json:"height,omitempty"`   // mm, measured, 0 for the value of the part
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
	Mode   string  `json:"mode,omitempty"`   // on, off, pulse, level / start, stop / all, first / average, min ...
	Text   string  `json:"text,omitempty"`   // may contain {{formulas}}
	Expr   string  `json:"expr,omitempty"`   // formula
	Name   string  `json:"name,omitempty"`   // variable, used as var.name
	Count  float64 `json:"count,omitempty"`
	Label  string  `json:"label,omitempty"` // note of the team
	X      float64 `json:"x"`
	Y      float64 `json:"y"`
}

// Edge leads from one step to the next. With a filter it only does so if the condition is true.
type Edge struct {
	From   string `json:"from"`
	To     string `json:"to"`
	Filter string `json:"filter,omitempty"`
	Else   bool   `json:"else,omitempty"` // taken if no other route of the step was
	Label  string `json:"label,omitempty"`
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

var phases = []string{"BOOST", "BOOST2", "COAST", "FALL", "BRAKE", "LAND", "DONE", "EMERGENCY", "RELEASE", "UNFOLD", "FLIP"}

var okName = regexp.MustCompile(`^[a-z][a-z0-9_]{0,15}$`)

const (
	maxNodes = 60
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

// tooFew by the number of switched outputs that are free, the last one for all others
var tooFew = [3]rocket.Text{
	{DE: "Bei dieser Rakete ist kein Schaltausgang für die Nutzlast frei: Heckklappen und zweites Motorpaar brauchen alle.", EN: "This rocket has no switched output left for the payload: tail flaps and the second pair of motors need them all."},
	{DE: "Bei dieser Rakete ist nur ein Schaltausgang für die Nutzlast frei, die Heckklappen brauchen die anderen. Es ist der erste in der Nutzlast.", EN: "This rocket has only one switched output left for the payload, the tail flaps need the others. It is the first one in the payload."},
	{DE: "So viele Schaltausgänge hat diese Rakete nicht: Es sind drei, bei der Standardrakete vier.", EN: "This rocket does not have that many switched outputs: there are three, four on the standard rocket."},
}

// Compile checks the diagram and generates the script. The rocket has free switched outputs left for the payload, 4 at most
// (servo functions Script3 to Script6). In simulated flights module values are generated instead of read.
func Compile(g Graph, placed []Placed, mods []parts.Part, free int, simulated bool) Program {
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
	for _, v := range Values {
		signals[v.ID] = v.lua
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
			signals[pl.UID+"."+s.ID] = fmt.Sprintf("(value[%d] or NONE)", n)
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

	// What concerns one step carries its id
	at := func(id, level, de, en string) {
		add(level, de, en)
		p.Issues[len(p.Issues)-1].Node = id
	}
	index, incoming, out := map[string]int{}, map[string]int{}, map[string][]Edge{}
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
		if slices.ContainsFunc(out[e.From], func(o Edge) bool { return o.To == e.To }) {
			continue
		}
		out[e.From] = append(out[e.From], e)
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
		for _, e := range out[id] {
			if left[e.To]--; left[e.To] == 0 {
				queue = append(queue, e.To)
			}
		}
	}
	if len(order) < len(g.Nodes) {
		add("error", "Die Verschaltung bildet einen Kreis.", "The wiring forms a loop.")
		return p
	}

	// Variables come into being where a step sets them. A counter starts at 0, all others are empty at first.
	vars, starts := []string{}, map[string]string{}
	for _, nd := range g.Nodes {
		if !slices.Contains([]string{"set", "count", "aggregate", "repeat"}, nd.Type) {
			continue
		}
		if !okName.MatchString(nd.Name) {
			at(nd.ID, "error", "Der Name einer Variable besteht aus höchstens 16 kleinen Buchstaben, Ziffern und _.", "The name of a variable has at most 16 small letters, digits and _.")
			continue
		}
		if starts[nd.Name] == "" {
			vars, starts[nd.Name] = append(vars, nd.Name), "NONE"
			signals["var."+nd.Name] = fmt.Sprintf("var[%q]", nd.Name)
			p.Channels = append(p.Channels, Channel{fmt.Sprintf("V%d", len(vars)), "var." + nd.Name, rocket.Text{DE: "Variable " + nd.Name, EN: "Variable " + nd.Name}, ""})
		}
		if nd.Type == "count" {
			starts[nd.Name] = "0.0"
		}
	}
	if len(vars) > 20 {
		add("error", "Zu viele Variablen, höchstens 20.", "Too many variables, 20 at most.")
	}

	calculates, reads, uses := false, map[string]bool{}, map[string][]string{} // uses: values a step or connection looks at
	use := func(id, name string) {
		if !slices.Contains(uses[id], name) {
			uses[id] = append(uses[id], name)
		}
	}
	formula := func(id, text string, want kind) string {
		lua, err := Formula(text, want, func(name string) (string, bool) {
			v, ok := signals[name]
			reads[name] = true
			if ok {
				use(id, name)
			}
			return v, ok
		})
		if err != nil {
			t := err.(formulaError)
			at(id, "error", t.DE, t.EN)
		}
		calculates = true
		return lua
	}
	mark := func(what string, k int, more string, id string) string { // leaves a trace in simulated flights, with the values looked at
		if !simulated {
			return ""
		}
		var in strings.Builder
		for _, n := range uses[id] {
			fmt.Fprintf(&in, ", %q, %s", n, signals[n])
		}
		return fmt.Sprintf(" trace(%q, %d, %s%s)", what, k, more, in.String())
	}
	edgeNo := make(map[[2]string]int)
	for i, e := range g.Edges {
		edgeNo[[2]string{e.From, e.To}] = i + 1
	}
	// next continues with everything a step is connected to
	next := func(id string) string {
		var plain, checked, other strings.Builder
		first := g.Nodes[index[id]].Type == "router" && g.Nodes[index[id]].Mode == "first"
		filters := 0
		for _, e := range out[id] {
			k := edgeNo[[2]string{e.From, e.To}]
			key, c := id+">"+e.To, "true"
			if e.Filter != "" && !e.Else {
				c = formula(key, e.Filter, truth)
			}
			run := fmt.Sprintf("%s fire[%d]()", mark("route", k, "true", key), index[e.To]+1)
			switch {
			case e.Else:
				other.WriteString(run)
			case e.Filter == "" && !first:
				plain.WriteString(run)
			default:
				filters++
				guard := ""
				if first {
					guard = "not hit and "
				}
				fmt.Fprintf(&checked, " if %s%s then hit = true;%s", guard, c, run)
				if t := mark("route", k, "false", key); t != "" {
					fmt.Fprintf(&checked, " else%s", t)
				}
				checked.WriteString(" end")
			}
		}
		if other.Len() > 0 && filters == 0 {
			at(id, "warning", "Der Weg für den Rest braucht einen anderen Weg mit Filter.", "The route for the rest needs another route with a filter.")
		}
		s := plain.String()
		if checked.Len() > 0 || other.Len() > 0 {
			s += " do local hit = false;" + checked.String()
			if other.Len() > 0 {
				s += " if not hit then" + other.String() + " end"
			}
			s += " end"
		}
		return s
	}
	fine := func(id string, v, lo, hi float64, de, en string) (string, bool) {
		if math.IsNaN(v) || v < lo || v > hi {
			at(id, "error", de, en)
			return "", false
		}
		return decimal(v), true
	}
	used := map[int]bool{}
	var fires, watch, hist strings.Builder
	for _, id := range order {
		nd := g.Nodes[index[id]]
		k := index[id] + 1
		trigger := slices.Contains([]string{"phase", "value", "timer", "when"}, nd.Type)
		switch {
		case trigger && incoming[id] > 0:
			at(id, "error", "Ein Auslöser steht am Anfang, nichts kann zu ihm führen.", "A trigger comes first, nothing can lead to it.")
		case trigger && len(out[id]) == 0:
			at(id, "warning", "Ein Auslöser ist mit nichts verbunden.", "A trigger is not connected to anything.")
		case !trigger && incoming[id] == 0:
			at(id, "warning", "Ein Baustein wird nie ausgelöst, weil kein Auslöser davor hängt.", "A block never runs because no trigger leads to it.")
		}
		compare := func() (string, bool) {
			src, ok := signals[nd.Signal]
			if !ok {
				at(id, "error", fmt.Sprintf("Den Messwert %q gibt es nicht. Vielleicht ist er ausgeschaltet oder sein Modul ist nicht mehr im Nutzlastfach.", nd.Signal), fmt.Sprintf("There is no value %q. Perhaps it is switched off or its module is no longer in the payload bay.", nd.Signal))
				return "", false
			}
			reads[nd.Signal] = true
			use(id, nd.Signal)
			if nd.Op != ">" && nd.Op != "<" {
				at(id, "error", "Ein Vergleich hat keinen gültigen Wert.", "A comparison has no valid value.")
				return "", false
			}
			v, ok := fine(id, nd.Value, -100000, 100000, "Ein Vergleich hat keinen gültigen Wert.", "A comparison has no valid value.")
			return fmt.Sprintf("%s %s %s", src, nd.Op, v), ok
		}
		start := func(more string) string { // a trigger begins a run
			if simulated {
				return " begin()" + mark("step", k, more, id) + next(id)
			}
			return next(id)
		}
		do := func(format string, a ...any) {
			fmt.Fprintf(&fires, "fire[%d] = function() %s end\n", k, fmt.Sprintf(format, a...))
		}
		seen := func() string { return mark("step", k, "nil", id) }
		switch nd.Type {
		case "phase":
			if !slices.Contains(phases, nd.Phase) {
				at(id, "error", fmt.Sprintf("Das Flugereignis %q gibt es nicht. Möglich sind: %s", nd.Phase, strings.Join(phases, ", ")), fmt.Sprintf("There is no flight event %q. Possible are: %s", nd.Phase, strings.Join(phases, ", ")))
				continue
			}
			if simulated { // what the flight program looked at, to explain the event afterwards
				for _, v := range []string{"height", "speed", "along", "tilt", "spin", "range"} {
					use(id, v)
					reads[v] = true
				}
			}
			fmt.Fprintf(&watch, "  if phase == %d and before ~= %d then%s end\n", slices.Index(onboard.Phases, nd.Phase), slices.Index(onboard.Phases, nd.Phase), start("nil"))
		case "value":
			if c, ok := compare(); ok {
				fmt.Fprintf(&watch, "  do local is = flying and %s; if is and not was[%d] then%s end; was[%d] = is end\n", c, k, start(signals[nd.Signal]), k)
			}
		case "when":
			c := formula(id, nd.Expr, truth)
			if v, ok := fine(id, nd.Value, 0, 60, "Eine Bedingung kann höchstens 60 Sekunden lang geprüft werden.", "A condition can be watched for 60 seconds at most."); ok && c != "" {
				fmt.Fprintf(&watch, "  if not (flying and %s) then was[%d], last[%d] = false, nil elseif not was[%d] then last[%d] = last[%d] or now; if now - last[%d] >= %s then was[%d] = true;%s end end\n", c, k, k, k, k, k, k, v, k, start("nil"))
			}
		case "timer":
			if v, ok := fine(id, nd.Value, .2, 600, "Der Zeitgeber braucht 0,2 bis 600 Sekunden.", "The timer needs 0.2 to 600 seconds."); ok {
				fmt.Fprintf(&watch, "  if flying and now - (last[%d] or -1e9) >= %s then last[%d] = now;%s end\n", k, v, k, start("nil"))
			}
		case "if":
			if c, ok := compare(); ok {
				do("if %s then%s%s end", c, seen(), next(id))
			}
		case "router":
			if nd.Mode != "" && nd.Mode != "all" && nd.Mode != "first" {
				at(id, "error", "Der Router weiß nicht, welche Wege er nehmen soll.", "The router does not know which routes to take.")
				continue
			}
			do("%s%s", seen(), next(id))
		case "delay":
			if v, ok := fine(id, nd.Value, 0, 600, "Die Wartezeit muss zwischen 0 und 600 Sekunden liegen.", "The delay must be between 0 and 600 seconds."); ok {
				do("if #later < 40 then later[#later + 1] = { now + %s, function()%s%s end, run } end", v, seen(), next(id))
			}
		case "repeat":
			if nd.Count != math.Trunc(nd.Count) {
				nd.Count = math.NaN()
			}
			n, ok := fine(id, nd.Count, 1, 1000, "Wiederholen geht 1 bis 1000 Mal.", "A repeater runs 1 to 1000 times.")
			v, ok2 := fine(id, nd.Value, .1, 600, "Zwischen zwei Wiederholungen liegen 0,1 bis 600 Sekunden.", "There are 0.1 to 600 seconds between two repeats.")
			if ok && ok2 {
				// Started again while still running, it begins from the front
				do("last[%[1]d] = (last[%[1]d] or 0) + 1; local mine = last[%[1]d]; local function go(i) if last[%[1]d] ~= mine then return end var[%[2]q] = i;%[3]s%[4]s if i < %[5]s and #later < 40 then later[#later + 1] = { now + %[6]s, function() go(i + 1.0) end, run } end end go(1.0)",
					k, nd.Name, mark("step", k, "i", id), next(id), n, v)
			}
		case "once":
			do("if not was[%d] then was[%d] = true;%s%s end", k, k, seen(), next(id))
		case "limit":
			if v, ok := fine(id, nd.Value, .1, 600, "Der Mindestabstand muss zwischen 0,1 und 600 Sekunden liegen.", "The shortest interval must be between 0.1 and 600 seconds."); ok {
				do("if now - (last[%d] or -1e9) >= %s then last[%d] = now;%s%s end", k, v, k, seen(), next(id))
			}
		case "set":
			c := formula(id, nd.Expr, number)
			do("local x = %s;%s var[%q] = x;%s", c, mark("step", k, "x", id), nd.Name, next(id))
		case "count":
			do("var[%[1]q] = var[%[1]q] + 1;%[2]s%[3]s", nd.Name, mark("step", k, fmt.Sprintf("var[%q]", nd.Name), id), next(id))
		case "aggregate":
			c := formula(id, nd.Expr, number)
			v, ok := fine(id, nd.Value, .5, 60, "Der Zeitraum muss zwischen 0,5 und 60 Sekunden liegen.", "The period must be between 0.5 and 60 seconds.")
			if !slices.Contains([]string{"average", "min", "max", "median", "sum", "stdev", "slope", "count"}, nd.Mode) {
				at(id, "error", "Die Auswertung ist nicht ausgewählt.", "The function is not selected.")
				ok = false
			}
			if ok {
				fmt.Fprintf(&hist, "hist[%d] = { get = function() return %s end, span = %s, t = {}, v = {} }\n", k, c, v)
				do("var[%q] = gather(hist[%d], %q);%s%s", nd.Name, k, nd.Mode, mark("step", k, fmt.Sprintf("var[%q]", nd.Name), id), next(id))
			}
		case "switch":
			o, ok := outputs[nd.Output]
			if !ok {
				at(id, "error", fmt.Sprintf("Den Schaltausgang %q gibt es nicht. Vielleicht ist sein Modul nicht mehr im Nutzlastfach.", nd.Output), fmt.Sprintf("There is no output %q. Perhaps its module is no longer in the payload bay.", nd.Output))
				continue
			}
			if o >= free {
				at(id, "error", tooFew[min(free, 2)].DE, tooFew[min(free, 2)].EN)
				continue
			}
			used[o] = true
			switch nd.Mode {
			case "pulse":
				if v, ok := fine(id, nd.Value, .05, 60, "Ein Impuls muss zwischen 0,05 und 60 Sekunden dauern.", "A pulse must last 0.05 to 60 seconds."); ok {
					do("put(%d, true, %s)%s if #later < 40 then later[#later + 1] = { now + %s, function() put(%d, false) end, run } end", o, quote(nd.Output), seen(), v, o)
				}
			case "on", "off":
				do("put(%d, %t, %s)%s", o, nd.Mode == "on", quote(nd.Output), seen())
			case "level":
				c := formula(id, nd.Expr, number)
				do("local x = %s; level(%d, x, %s)%s", c, o, quote(nd.Output), mark("step", k, "x", id))
			default:
				at(id, "error", "Ein Schaltausgang weiß nicht, was er tun soll.", "An output does not know what to do.")
			}
		case "record":
			do("record(%t)%s", nd.Mode != "stop", seen())
		case "message":
			if strings.TrimSpace(nd.Text) == "" {
				at(id, "warning", "Eine Meldung ist leer.", "A message is empty.")
			}
			parts, rest := []string{}, nd.Text
			if len(rest) > maxFormula {
				at(id, "error", "Eine Meldung ist zu lang.", "A message is too long.")
				continue
			}
			for {
				i := strings.Index(rest, "{{")
				j := strings.Index(rest, "}}")
				if i < 0 || j < i {
					break
				}
				if i > 0 {
					parts = append(parts, quote(rest[:i]))
				}
				parts = append(parts, "say("+formula(id, rest[i+2:j], number)+")")
				rest = rest[j+2:]
			}
			if rest != "" || len(parts) == 0 {
				parts = append(parts, quote(rest))
			}
			do("local text = %s; gcs:send_text(6, \"PL> \" .. string.sub(text, 1, 46))%s", strings.Join(parts, " .. "), mark("step", k, "text", id))
		default:
			at(id, "error", "Unbekannter Baustein.", "Unknown block.")
		}
		if !trigger && slices.Contains([]string{"switch", "record", "message"}, nd.Type) && len(out[id]) > 0 {
			fmt.Fprintf(&fires, "do local act = fire[%d]; fire[%d] = function() act();%s end end\n", k, k, next(id)) // actions can be followed by more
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
	tools := ""
	if calculates {
		tools = helpers[strings.Index(helpers, "local F"):]
		tools += "local function say(x) if x ~= x then return \"-\" end if x == math.floor(x) and math.abs(x) < 1e9 then return string.format(\"%d\", math.floor(x)) end return (string.gsub(string.format(\"%.2f\", x), \"0$\", \"\")) end\n"
	}
	if hist.Len() > 0 {
		tools += gather + hist.String()
	}
	if len(vars) > 0 {
		for _, v := range vars {
			tools += fmt.Sprintf("var[%q] = %s\n", v, starts[v])
		}
	}
	read := ""
	for _, r := range [][2]string{
		{"distance", "do local p = ahrs:get_relative_position_NED_home(); distance = p and math.sqrt(p:x() ^ 2 + p:y() ^ 2) or NONE end"},
		{"tilt", "tilt = math.deg(math.acos(math.max(-1, math.min(1, math.cos(ahrs:get_roll_rad()) * math.cos(ahrs:get_pitch_rad())))))"},
		{"spin", "spin = math.deg(ahrs:get_gyro():z())"},
		{"along", "along = -ahrs:get_accel():z() / 9.81"},
		{"sideways", "do local a = ahrs:get_accel(); sideways = math.sqrt(a:x() ^ 2 + a:y() ^ 2) / 9.81 end"},
		{"wobble", "do local w = ahrs:get_gyro(); wobble = math.deg(math.sqrt(w:x() ^ 2 + w:y() ^ 2)) end"},
		{"heading", "heading = math.deg(ahrs:get_yaw_rad()) % 360"},
		{"baro_height", "baro_height = baro:get_altitude()"},
		{"gps_climb", "gps_climb = gps:status(0) >= 3 and -gps:velocity(0):z() or NONE"},
		{"gps_speed", "gps_speed = gps:status(0) >= 3 and gps:ground_speed(0) or NONE"},
		{"pressure", "pressure = baro:get_pressure() / 100"},
		{"satellites", "satellites = gps:num_sats(0) + 0.0"},
		{"range", "range = rangefinder:status_orient(25) == 4 and rangefinder:distance_orient(25) or NONE"},
		{"current", "current = battery:current_amps(0) or NONE"},
		{"used", "used = battery:consumed_mah(0) or NONE"},
	} {
		if reads[r[0]] {
			read += "  " + r[1] + "\n"
		}
	}
	varNames := []string{}
	for _, v := range vars {
		varNames = append(varNames, strconv.Quote(v))
	}
	sample := ""
	if hist.Len() > 0 {
		sample = `  if now - sampled >= 0.2 then
    sampled = now
    for _, h in pairs(hist) do
      local x = h.get()
      if x == x then h.t[#h.t + 1], h.v[#h.v + 1] = now, x end
      while h.t[1] and now - h.t[1] > h.span do table.remove(h.t, 1); table.remove(h.v, 1) end
    end
  end`
	}
	setup := "local port, line = serial:find_serial(0), \"\"\nif port then port:begin(115200) end\n" +
		"local settings, told, heard, asked = { " + strings.TrimSuffix(sensors+tell.String(), ", ") + " }, -10, {}, false\n"
	loop := "local function loop() step() return loop, 50 end\n"
	if simulated {
		// One line per step or connection: time, height, run, what, number, result, then name and value of everything it looked at
		setup = `local lines, runs, log = 0, 0, nil
local function begin() runs = runs + 1; run = runs end
local function trace(what, k, x, ...)
  lines = lines + 1; if lines > 20000 then return end
  log = log or io.open("trace.txt", "w")
  if not log then return end
  local out, seen = { string.format("%.2f\t%.2f\t%d\t%s\t%d\t%s", since == since and since or -1, height, run, what, k, (string.gsub(tostring(x), "%c", " "))) }, { ... }
  for i = 1, #seen, 2 do out[#out + 1] = seen[i] .. "=" .. tostring(seen[i + 1]) end
  log:write(table.concat(out, "\t") .. "\n"); log:flush()
end
local curve, drawn = nil, -1
local function draw() -- the flight itself, 5 times a second
  if since ~= since or since - drawn < 0.2 or phase == 8 and drawn > 0 and before == 8 then return end
  curve, drawn = curve or io.open("curve.txt", "w"), since
  if curve then curve:write(string.format("%.2f\t%.2f\t%.2f\t%.2f\t%d\n", since, height, speed, load, phase)); curve:flush() end
end
`
		// Batch flights have no telemetry, so leave traces in files
		loop = `local function note(name, text) local f = io.open(name, "w"); if f then f:write(text); f:close() end end
note("payload.ok", "1")
local function loop()
  local ok, err = pcall(step)
  draw()
  if not ok then note("payload.err", tostring(err)); gcs:send_text(3, "Lua: " .. tostring(err)) return end
  return loop, 50
end
`
		source = "  for i, s in ipairs(signals) do value[i] = s.base + s.slope * height + s.noise * (math.random() + math.random() - 1) + s.offset end\n"
	}
	p.Lua = fmt.Sprintf(`-- Payload program, generated by HopLab. Changes made here are lost.
local signals = {
%s}
local NONE = 0/0
local value, fire, was, last, later, var, hist = {}, {}, {}, {}, {}, {}, {}
local now, phase, before, flying, sent, run = 0, 0, 0, false, 0, 0
local height, speed, load, volts = 0.0, 0.0, 1.0, 0.0
local distance, tilt, spin, pressure, satellites, range, current, used, since = NONE, NONE, NONE, NONE, NONE, NONE, NONE, NONE, NONE
local along, sideways, wobble, heading, baro_height, gps_climb, gps_speed = NONE, NONE, NONE, NONE, NONE, NONE, NONE
local names, moved = { %s }, {}
local PHASE = Parameter()
local file, row, sampled = nil, 0, 0
%s
local function put(channel, on, name)
  SRV_Channels:set_output_pwm(96 + channel, on and 2000 or 1000)
  if name then gcs:send_text(6, "PL " .. name .. (on and " on" or " off")) end
end
local function level(channel, x, name)
  if x ~= x then return end
  x = math.max(0, math.min(100, x))
  SRV_Channels:set_output_pwm(96 + channel, math.floor(1000 + 10 * x + 0.5))
  if now - (moved[channel] or -9) > 1 then moved[channel] = now; gcs:send_text(6, "PL " .. name .. string.format(" %%d", math.floor(x + 0.5))) end
end
local function record(on)
  if on and not file then
    file = io.open("payload.csv", "w")
    if file then
      file:write("time,phase,height,speed,load,battery")
      for _, s in ipairs(signals) do file:write("," .. s.key .. "_" .. s.name) end
      for _, n in ipairs(names) do file:write(",var_" .. n) end
      file:write("\n"); gcs:send_text(6, "PL recording on")
    end
  elseif not on and file then file:close(); file = nil; gcs:send_text(6, "PL recording off") end
end

%s
local fired = nil
local function step()
  now = millis():tofloat() * 0.001
  before, phase = phase, math.floor(PHASE:get() + 0.5)
  flying = (phase >= 3 and phase <= 7) or phase >= 10
  local d, v = -ahrs:get_relative_position_D_home(), ahrs:get_velocity_NED()
  height = d
  if v then speed = -v:z() end
  load = ahrs:get_accel():length() / 9.81
  volts = battery:voltage(0) or 0.0
  if phase == 3 and before ~= 3 then fired = fired or now end
  since = fired and now - fired or NONE
%s%s%s
%s
  for i = #later, 1, -1 do
    if now >= later[i][1] then local f = later[i][2]; run = later[i][3] or 0; table.remove(later, i); f() end
  end
  if file and now - row >= 0.1 then
    row = now
    local cells = { string.format("%%.2f,%%d,%%.2f,%%.2f,%%.2f,%%.2f", now, phase, height, speed, load, volts) }
    for i in ipairs(signals) do cells[#cells + 1] = value[i] and string.format("%%.3f", value[i]) or "" end
    for _, n in ipairs(names) do cells[#cells + 1] = var[n] == var[n] and string.format("%%.3f", var[n]) or "" end
    file:write(table.concat(cells, ",") .. "\n")
  end
  if now - sent > 0.25 then
    sent = now
    for i, s in ipairs(signals) do if value[i] then gcs:send_named_float(s.name, value[i]) end end
    for i, n in ipairs(names) do if var[n] == var[n] then gcs:send_named_float("V" .. i, var[n]) end end
  end
  if phase == 8 and before ~= 8 then later[#later + 1] = { now + 3, function() record(false) end } end
end

%slocal function start()
  if not PHASE:init("HOP_PHASE") then return start, 200 end
  phase = math.floor(PHASE:get() + 0.5)
  return loop()
end
return start, 500
`, defs.String(), strings.Join(varNames, ", "), setup+tools, fires.String(), read, source, sample, watch.String(), loop)
	return p
}

// gather turns the values an aggregator has kept into one number.
const gather = `local function gather(h, how)
  local v, n = {}, 0
  for i, x in ipairs(h.v) do if now - h.t[i] <= h.span then n = n + 1; v[n] = x end end
  if how == "count" then return n + 0.0 end
  if n == 0 then return NONE end
  local total = 0.0
  for i = 1, n do total = total + v[i] end
  if how == "sum" then return total elseif how == "average" then return total / n end
  if how == "stdev" then local s = 0.0; for i = 1, n do s = s + (v[i] - total / n) ^ 2 end return (s / n) ^ 0.5 end
  if how == "slope" then local t = h.t[#h.t] - h.t[#h.t - n + 1]; return t > 0 and (v[n] - v[1]) / t or NONE end
  table.sort(v)
  if how == "min" then return v[1] elseif how == "max" then return v[n] end
  local half = math.floor(n / 2)
  return n % 2 == 1 and v[half + 1] or (v[half] + v[half + 1]) / 2
end
`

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
