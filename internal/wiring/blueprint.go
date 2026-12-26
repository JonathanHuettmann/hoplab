// SPDX-License-Identifier: GPL-3.0-or-later

package wiring

import (
	"bytes"
	"cmp"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"math"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"github.com/JonathanHuettmann/hoplab/internal/rocket"
	"github.com/JonathanHuettmann/hoplab/parts"
)

// BlueprintFormat is the first attribute of a blueprint.
const BlueprintFormat = "hoplab-blueprint/0.1"

// Blueprint is the wiring as an XML file, to share, to keep and to have written by an agent. docs/blueprint.md explains it.
type Blueprint struct {
	Name    string
	About   string
	Modules []Placed // modules of the payload bay the steps refer to, cam for the cameras
	Graph   Graph
}

func (n *Node) text(id string) *string {
	switch id {
	case "event":
		return &n.Phase
	case "signal":
		return &n.Signal
	case "op":
		return &n.Op
	case "output":
		return &n.Output
	case "mode":
		return &n.Mode
	case "text":
		return &n.Text
	case "expr":
		return &n.Expr
	case "name":
		return &n.Name
	}
	return nil
}
func (n *Node) number(id string) *float64 {
	if id == "count" {
		return &n.Count
	}
	return &n.Value
}

// attribute names in XML that read better than the ids of the fields. The first one is written.
var opNames = map[string]string{">": "above", "<": "below"}

func (f Field) fits(n *Node) bool { return len(f.If) == 0 || slices.Contains(f.If, n.Mode) }

// XML writes the blueprint. Only what differs from nothing is written.
func (b Blueprint) XML() []byte {
	var o bytes.Buffer
	esc := func(s string) string {
		var e bytes.Buffer
		xml.EscapeText(&e, []byte(s))
		return strings.NewReplacer("&#34;", "&quot;", "&#39;", "'", "&#xA;", " ").Replace(e.String())
	}
	at := func(k, v string) {
		if v != "" {
			fmt.Fprintf(&o, ` %s="%s"`, k, esc(v))
		}
	}
	num := func(v float64) string { return strconv.FormatFloat(v, 'f', -1, 64) }
	o.WriteString("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<blueprint")
	at("format", BlueprintFormat)
	at("name", b.Name)
	at("about", b.About)
	o.WriteString(">\n")
	for _, m := range b.Modules {
		o.WriteString("  <module")
		at("id", m.UID)
		at("part", m.Module)
		at("name", m.Name)
		if len(m.Settings) == 0 {
			o.WriteString("/>\n")
			continue
		}
		o.WriteString(">\n")
		keys := []string{}
		for k := range m.Settings {
			keys = append(keys, k)
		}
		slices.Sort(keys)
		for _, k := range keys {
			o.WriteString("    <setting")
			at("id", k)
			at("value", fmt.Sprint(m.Settings[k]))
			o.WriteString("/>\n")
		}
		o.WriteString("  </module>\n")
	}
	for _, n := range b.Graph.Nodes {
		o.WriteString("  <step")
		at("id", n.ID)
		at("use", n.Type)
		if f := step(n.Type); f != nil {
			for _, d := range f.Fields {
				if !d.fits(&n) {
					continue
				}
				if d.Type == "number" {
					at(d.ID, num(*n.number(d.ID)))
				} else if v := *n.text(d.ID); d.ID == "op" {
					at(d.ID, opNames[v])
				} else {
					at(d.ID, v)
				}
			}
		}
		at("label", n.Label)
		at("x", num(math.Round(n.X)))
		at("y", num(math.Round(n.Y)))
		o.WriteString("/>\n")
	}
	for _, e := range b.Graph.Edges {
		o.WriteString("  <route")
		at("from", e.From)
		at("to", e.To)
		at("filter", e.Filter)
		if e.Else {
			at("else", "true")
		}
		at("label", e.Label)
		o.WriteString("/>\n")
	}
	o.WriteString("</blueprint>\n")
	return o.Bytes()
}

// Problem is a mistake in a blueprint, with the line it is in.
type Problem struct {
	Line int
	Text rocket.Text
}

func (p Problem) Error() string {
	if p.Line > 0 {
		return fmt.Sprintf("line %d: %s", p.Line, p.Text.EN)
	}
	return p.Text.EN
}

var okUID = regexp.MustCompile(`^[a-z][a-z0-9_]{0,15}$`)

// ReadBlueprint reads XML and reports every mistake it finds, not just the first.
func ReadBlueprint(data []byte) (Blueprint, []Problem) {
	var b Blueprint
	var bad []Problem
	if len(data) > 1<<20 {
		return b, []Problem{{0, tx("Die Datei ist größer als 1 MB.", "The file is larger than 1 MB.")}}
	}
	d := xml.NewDecoder(bytes.NewReader(data))
	line := func() int { l, _ := d.InputPos(); return l }
	say := func(de, en string) { bad = append(bad, Problem{line(), tx(de, en)}) }
	list := func(l []string) string { return strings.Join(l, ", ") }
	inside := []string{}
	placed := false
	ids, uids := map[string]bool{}, map[string]bool{}
	for {
		t, err := d.Token()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			say("Kein gültiges XML: "+err.Error(), "Not valid XML: "+err.Error())
			return b, bad
		}
		if _, end := t.(xml.EndElement); end {
			inside = inside[:len(inside)-1]
			continue
		}
		s, ok := t.(xml.StartElement)
		if !ok {
			continue
		}
		parent, el := "", s.Name.Local
		if len(inside) > 0 {
			parent = inside[len(inside)-1]
		}
		inside = append(inside, el)
		if want := map[string]string{"blueprint": "", "module": "blueprint", "step": "blueprint", "route": "blueprint", "setting": "module"}; parent != want[el] || want[el] == "" && el != "blueprint" {
			say("Unerwartetes Element <"+el+">. Es gibt blueprint, darin module (mit setting), step und route.", "Unexpected element <"+el+">. There is blueprint and inside it module (with setting), step and route.")
			if parent == "" && el != "blueprint" {
				return b, bad
			}
			continue
		}
		a := map[string]string{}
		for _, x := range s.Attr {
			a[x.Name.Local] = strings.TrimSpace(x.Value)
		}
		// take hands out an attribute. What is left at the end was not expected.
		known := []string{}
		take := func(k string) (string, bool) { v, ok := a[k]; delete(a, k); known = append(known, k); return v, ok }
		rest := func(what string) {
			for k := range a {
				say(fmt.Sprintf("%s kennt %q nicht. Möglich sind: %s", what, k, list(known)), fmt.Sprintf("%s has no attribute %q. Possible are: %s", what, k, list(known)))
			}
		}
		switch el {
		case "blueprint":
			if f, _ := take("format"); f != BlueprintFormat {
				say(fmt.Sprintf("format=%q wird nicht gelesen, gebraucht wird %q.", f, BlueprintFormat), fmt.Sprintf("Cannot read format=%q, expected %q.", f, BlueprintFormat))
			}
			b.Name, _ = take("name")
			b.About, _ = take("about")
			delete(a, "xmlns")
			rest("blueprint")
		case "module":
			m := Placed{}
			m.UID, _ = take("id")
			m.Module, _ = take("part")
			m.Name, _ = take("name")
			rest("module")
			if !okUID.MatchString(m.UID) || uids[m.UID] {
				say(fmt.Sprintf("Das Modul braucht eine eigene id aus kleinen Buchstaben und Ziffern, nicht %q.", m.UID), fmt.Sprintf("The module needs an id of its own, small letters and digits, not %q.", m.UID))
			}
			if m.Module == "" {
				say("Beim Modul fehlt part, die Kennung des Teils.", "The module needs part, the id of the part.")
			}
			uids[m.UID] = true
			b.Modules = append(b.Modules, m)
		case "setting":
			id, _ := take("id")
			v, _ := take("value")
			rest("setting")
			if len(b.Modules) == 0 {
				continue
			}
			m := &b.Modules[len(b.Modules)-1]
			if m.Settings == nil {
				m.Settings = map[string]any{}
			}
			m.Settings[id] = v // Fit turns it into a number or a switch
		case "step":
			n := Node{X: math.NaN(), Y: math.NaN()}
			n.ID, _ = take("id")
			n.Type, _ = take("use")
			n.Label, _ = take("label")
			for k, to := range map[string]*float64{"x": &n.X, "y": &n.Y} {
				if v, ok := take(k); ok {
					if f, err := strconv.ParseFloat(v, 64); err == nil && math.Abs(f) < 1e6 {
						*to, placed = f, true
					} else {
						say(k+" ist keine Zahl: "+v, k+" is not a number: "+v)
					}
				}
			}
			if n.ID == "" || len(n.ID) > 40 || ids[n.ID] {
				say(fmt.Sprintf("Der Schritt braucht eine eigene id, nicht %q.", n.ID), fmt.Sprintf("The step needs an id of its own, not %q.", n.ID))
			}
			ids[n.ID] = true
			f := step(n.Type)
			if f == nil {
				all := []string{}
				for _, s := range Steps {
					all = append(all, s.Type)
				}
				say(fmt.Sprintf("Unbekannter Schritt use=%q. Möglich sind: %s", n.Type, list(all)), fmt.Sprintf("Unknown step use=%q. Possible are: %s", n.Type, list(all)))
				b.Graph.Nodes = append(b.Graph.Nodes, n)
				continue
			}
			for _, d := range f.Fields { // mode first, other fields depend on it
				if d.ID == "mode" {
					if v, ok := a["mode"]; ok {
						n.Mode = v
					} else {
						n.Mode, _ = d.Default.(string)
					}
				}
			}
			for _, d := range f.Fields {
				if !d.fits(&n) {
					continue
				}
				v, ok := take(d.ID)
				if d.Type == "number" {
					to := n.number(d.ID)
					if !ok {
						if d.Default == nil {
							say("Es fehlt "+d.ID+".", "Missing: "+d.ID+".")
						}
						*to, _ = d.Default.(float64)
					} else if x, err := strconv.ParseFloat(v, 64); err != nil {
						say(d.ID+" ist keine Zahl: "+v, d.ID+" is not a number: "+v)
					} else {
						*to = x
					}
					continue
				}
				if !ok {
					if v, ok = d.Default.(string); !ok {
						say("Es fehlt "+d.ID+".", "Missing: "+d.ID+".")
						continue
					}
				}
				if d.ID == "op" {
					for sign, word := range opNames {
						if v == word {
							v = sign
						}
					}
				}
				if len(d.Options) > 0 && !slices.ContainsFunc(d.Options, func(o Option) bool { return o.Value == v }) {
					all := []string{}
					for _, o := range d.Options {
						if d.ID == "op" {
							all = append(all, opNames[o.Value])
						} else {
							all = append(all, o.Value)
						}
					}
					say(fmt.Sprintf("%s=%q gibt es nicht. Möglich sind: %s", d.ID, v, list(all)), fmt.Sprintf("There is no %s=%q. Possible are: %s", d.ID, v, list(all)))
				}
				*n.text(d.ID) = v
			}
			rest(n.Type)
			b.Graph.Nodes = append(b.Graph.Nodes, n)
		case "route":
			e := Edge{}
			e.From, _ = take("from")
			e.To, _ = take("to")
			e.Filter, _ = take("filter")
			e.Label, _ = take("label")
			if v, ok := take("else"); ok {
				if v != "true" && v != "false" {
					say("else ist true oder false.", "else is true or false.")
				}
				e.Else = v == "true"
			}
			rest("route")
			b.Graph.Edges = append(b.Graph.Edges, e)
		}
	}
	if len(b.Graph.Nodes) == 0 && len(bad) == 0 {
		say("Der Bauplan enthält keine Schritte.", "The blueprint has no steps.")
	}
	for _, e := range b.Graph.Edges {
		for _, id := range []string{e.From, e.To} {
			if !ids[id] {
				bad = append(bad, Problem{0, tx(fmt.Sprintf("Eine route nennt den Schritt %q, den es nicht gibt.", id), fmt.Sprintf("A route names the step %q, which does not exist.", id))})
			}
		}
	}
	if !placed || slices.ContainsFunc(b.Graph.Nodes, func(n Node) bool { return math.IsNaN(n.X) || math.IsNaN(n.Y) }) {
		b.Graph = Arrange(b.Graph)
	}
	return b, bad
}

// Distances between steps on the canvas
const (
	StepX    = 240.
	StepY    = 170.
	StepLane = .45 // more room between two flows, in rows
)

// Flows are the parts of a blueprint that are not connected with each other, in the order of the flight: first what an event
// starts, then what can happen at any time.
func Flows(g Graph) [][]string {
	group := map[string]int{}
	for i, n := range g.Nodes {
		group[n.ID] = i
	}
	for range g.Nodes {
		moved := false
		for _, e := range g.Edges {
			a, ok := group[e.From]
			b, ok2 := group[e.To]
			if ok && ok2 && a != b {
				group[e.From], group[e.To], moved = min(a, b), min(a, b), true
			}
		}
		if !moved {
			break
		}
	}
	rank, list := map[int]float64{}, map[int][]string{}
	var order []int
	for _, n := range g.Nodes {
		k := group[n.ID]
		if list[k] == nil {
			order, rank[k] = append(order, k), math.Inf(1)
		}
		list[k] = append(list[k], n.ID)
		rank[k] = min(rank[k], when(n))
	}
	slices.SortStableFunc(order, func(a, b int) int { return cmp.Compare(rank[a], rank[b]) })
	var out [][]string
	for _, k := range order {
		out = append(out, list[k])
	}
	return out
}

// when tells where in the flight a trigger belongs, as far as one can know before flying.
func when(n Node) float64 {
	last, after := float64(len(flightOrder)), func(e string) float64 { return float64(slices.Index(flightOrder, e)) + .5 }
	switch n.Type {
	case "phase":
		if n.Phase == "EMERGENCY" {
			return last + 1
		}
		if i := slices.Index(flightOrder, n.Phase); i >= 0 {
			return float64(i)
		}
	case "timer": // from ignition on
		return after("BOOST")
	case "value":
		if n.Signal == "height" && n.Op == ">" {
			return after("COAST")
		} else if n.Signal == "height" {
			return after("FALL")
		}
		return last
	case "when": // at any time of the flight
		return last
	}
	return last + 2
}

// Arrange puts the steps in columns from cause to effect.
// Flows that lead names a step of come in the order of that list, for example as they happened in a trial flight.
func Arrange(g Graph, lead ...string) Graph {
	at := map[string]int{}
	for i, n := range g.Nodes {
		at[n.ID] = i
	}
	out, in := map[string][]string{}, map[string]int{}
	for _, e := range g.Edges {
		_, a := at[e.From]
		_, b := at[e.To]
		if a && b {
			out[e.From] = append(out[e.From], e.To)
			in[e.To]++
		}
	}
	col := map[string]int{}
	for range g.Nodes { // longest way from a trigger. Loops end because of the limit
		moved := false
		for _, n := range g.Nodes {
			for _, t := range out[n.ID] {
				if col[t] < col[n.ID]+1 && col[n.ID] < len(g.Nodes) {
					col[t], moved = col[n.ID]+1, true
				}
			}
		}
		if !moved {
			break
		}
	}
	nodes, done, row := slices.Clone(g.Nodes), map[string]bool{}, 0.
	// A step stands in the middle of what follows it. Returns its row.
	var put func(id string) float64
	put = func(id string) float64 {
		done[id] = true
		first, last, any := 0., 0., false
		for _, t := range out[id] {
			if done[t] {
				continue
			}
			y := put(t)
			if !any {
				first = y
			}
			last, any = y, true
		}
		y := (first + last) / 2
		if !any {
			y = row
			row++
		}
		nodes[at[id]].X, nodes[at[id]].Y = 40+float64(col[id])*StepX, 40+y*StepY
		return y
	}
	// One flow below the other, in the order of the flight
	lane := 0.
	flows := Flows(g)
	place := func(f []string) int {
		if i := slices.IndexFunc(lead, func(id string) bool { return slices.Contains(f, id) }); i >= 0 {
			return i
		}
		return len(lead)
	}
	slices.SortStableFunc(flows, func(a, b []string) int { return cmp.Compare(place(a), place(b)) })
	for _, f := range flows {
		row += lane
		lane = StepLane
		for _, id := range f {
			if in[id] == 0 && !done[id] {
				put(id)
			}
		}
		for _, id := range f {
			if !done[id] {
				put(id)
			}
		}
	}
	g.Nodes = nodes
	return g
}

// Rename changes the names of modules everywhere in the steps, also inside formulas.
func Rename(g Graph, uid map[string]string) Graph {
	word := regexp.MustCompile(`\b([a-z][a-z0-9_]*)\.([a-z][a-z0-9_]*)`)
	change := func(s string) string {
		return word.ReplaceAllStringFunc(s, func(m string) string {
			p := strings.SplitN(m, ".", 2)
			if to, ok := uid[p[0]]; ok && p[0] != "var" {
				return to + "." + p[1]
			}
			return m
		})
	}
	g.Nodes, g.Edges = slices.Clone(g.Nodes), slices.Clone(g.Edges)
	for i := range g.Nodes {
		n := &g.Nodes[i]
		n.Signal, n.Output, n.Expr = change(n.Signal), change(n.Output), change(n.Expr)
		n.Text = regexp.MustCompile(`\{\{.*?\}\}`).ReplaceAllStringFunc(n.Text, change)
	}
	for i := range g.Edges {
		g.Edges[i].Filter = change(g.Edges[i].Filter)
	}
	return g
}

// Fit puts a blueprint into a payload bay: modules that are already there are used, others are added. With add the steps
// come below those of the project, otherwise they replace them.
func (b Blueprint) Fit(payload []Placed, camera string, old Graph, add bool, list []parts.Part) ([]Placed, string, Graph) {
	payload = slices.Clone(payload)
	uid, taken := map[string]string{}, map[string]bool{}
	for _, m := range b.Modules {
		if m.UID == Cameras {
			if camera == "" {
				camera = m.Module
			}
			continue
		}
		i := slices.IndexFunc(payload, func(p Placed) bool { return p.Module == m.Module && p.UID == m.UID && !taken[p.UID] })
		if i < 0 {
			i = slices.IndexFunc(payload, func(p Placed) bool { return p.Module == m.Module && !taken[p.UID] })
		}
		if i < 0 {
			n := m
			for k := 1; n.UID == Cameras || slices.ContainsFunc(payload, func(p Placed) bool { return p.UID == n.UID }); k++ {
				n.UID = fmt.Sprintf("m%d", k)
			}
			if part := parts.Find(list, parts.Payload, m.Module); part != nil {
				n.Settings = nil
				for _, s := range part.Settings {
					v, ok := m.Settings[s.ID].(string)
					if !ok {
						continue
					}
					if n.Settings == nil {
						n.Settings = map[string]any{}
					}
					if n.Settings[s.ID] = v; s.Type == "switch" {
						n.Settings[s.ID] = v == "true"
					} else if f, err := strconv.ParseFloat(v, 64); err == nil && s.Type == "number" {
						n.Settings[s.ID] = f
					}
				}
			}
			payload = append(payload, n)
			i = len(payload) - 1
		}
		taken[payload[i].UID] = true
		uid[m.UID] = payload[i].UID
	}
	g := Rename(b.Graph, uid)
	if !add || len(old.Nodes) == 0 {
		return payload, camera, g
	}
	low, high := math.Inf(-1), math.Inf(1)
	names := map[string]string{}
	used := map[string]bool{}
	for _, n := range old.Nodes {
		low, used[n.ID] = math.Max(low, n.Y), true
	}
	for _, n := range g.Nodes {
		high = math.Min(high, n.Y)
	}
	k := 1
	for i := range g.Nodes {
		n := &g.Nodes[i]
		for used[fmt.Sprintf("n%d", k)] {
			k++
		}
		id := fmt.Sprintf("n%d", k)
		used[id], names[n.ID] = true, id
		n.ID, n.Y = id, n.Y-high+low+StepY
	}
	for i := range g.Edges {
		g.Edges[i].From, g.Edges[i].To = names[g.Edges[i].From], names[g.Edges[i].To]
	}
	return payload, camera, Graph{append(slices.Clone(old.Nodes), g.Nodes...), append(slices.Clone(old.Edges), g.Edges...)}
}

// NewBlueprint takes the wiring of a project with the modules it needs.
func NewBlueprint(name string, payload []Placed, camera string, g Graph) Blueprint {
	text := string(Blueprint{Graph: g}.XML())
	b := Blueprint{Name: name, Graph: g}
	if camera != "" {
		payload = append(slices.Clone(payload), Placed{UID: Cameras, Module: camera})
	}
	for _, p := range payload {
		if strings.Contains(text, p.UID+".") {
			b.Modules = append(b.Modules, Placed{UID: p.UID, Module: p.Module, Name: p.Name, Settings: p.Settings})
		}
	}
	return b
}

// Schema is an XML schema for editors. What each step needs is checked by ReadBlueprint, it knows more than a schema can say.
func Schema() []byte {
	var o strings.Builder
	esc := func(s string) string {
		return strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;", `"`, "&quot;").Replace(s)
	}
	w := func(f string, a ...any) { fmt.Fprintf(&o, f+"\n", a...) }
	attr := func(name, typ, use, doc string) {
		w(`      <xs:attribute name="%s" type="%s" use="%s"><xs:annotation><xs:documentation>%s</xs:documentation></xs:annotation></xs:attribute>`, name, typ, use, esc(doc))
	}
	w(`<?xml version="1.0" encoding="UTF-8"?>`)
	w("<!-- Made by `hoplab blueprint schema`. The reference is docs/blueprint-reference.md -->")
	w(`<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">`)
	w(`  <xs:element name="blueprint"><xs:complexType>`)
	w(`    <xs:choice minOccurs="0" maxOccurs="unbounded"><xs:element name="module" type="module"/><xs:element name="step" type="step"/><xs:element name="route" type="route"/></xs:choice>`)
	attr("format", "format", "required", "Version of the format")
	attr("name", "xs:string", "optional", "Name of the blueprint")
	attr("about", "xs:string", "optional", "What it does")
	w("  </xs:complexType></xs:element>")
	w(`  <xs:simpleType name="format"><xs:restriction base="xs:string"><xs:enumeration value="%s"/></xs:restriction></xs:simpleType>`, BlueprintFormat)
	w(`  <xs:complexType name="module">`)
	w(`      <xs:sequence><xs:element name="setting" minOccurs="0" maxOccurs="unbounded"><xs:complexType><xs:attribute name="id" type="xs:string" use="required"/><xs:attribute name="value" type="xs:string" use="required"/></xs:complexType></xs:element></xs:sequence>`)
	attr("id", "xs:string", "required", "Name of the module inside the blueprint")
	attr("part", "xs:string", "required", "Id of the part, see parts/")
	attr("name", "xs:string", "optional", "Name shown in HopLab")
	w("  </xs:complexType>")
	w(`  <xs:simpleType name="use"><xs:restriction base="xs:string">`)
	for _, s := range Steps {
		w(`    <xs:enumeration value="%s"><xs:annotation><xs:documentation>%s: %s</xs:documentation></xs:annotation></xs:enumeration>`, s.Type, esc(s.Name.EN), esc(s.About.EN))
	}
	w("  </xs:restriction></xs:simpleType>")
	w(`  <xs:complexType name="step">`)
	attr("id", "xs:string", "required", "Name of the step, unique")
	attr("use", "use", "required", "What the step does")
	ids, docs := []string{}, map[string][]string{}
	for _, s := range Steps {
		for _, f := range s.Fields {
			if docs[f.ID] == nil {
				ids = append(ids, f.ID)
			}
			docs[f.ID] = append(docs[f.ID], s.Type+": "+f.Name.EN)
		}
	}
	for _, id := range ids {
		typ := "xs:string"
		if id == "value" || id == "count" {
			typ = "xs:decimal"
		}
		attr(id, typ, "optional", strings.Join(docs[id], ". "))
	}
	attr("label", "xs:string", "optional", "Note")
	attr("x", "xs:decimal", "optional", "Place on the canvas. Without it the steps are arranged")
	attr("y", "xs:decimal", "optional", "Place on the canvas")
	w("  </xs:complexType>")
	w(`  <xs:complexType name="route">`)
	attr("from", "xs:string", "required", "Id of a step")
	attr("to", "xs:string", "required", "Id of the next step")
	attr("filter", "xs:string", "optional", "Condition: the route is only taken if it is true")
	attr("else", "xs:boolean", "optional", "Taken if no other route with a filter was")
	attr("label", "xs:string", "optional", "Name of the route")
	w("  </xs:complexType>")
	w("</xs:schema>")
	return []byte(o.String())
}
