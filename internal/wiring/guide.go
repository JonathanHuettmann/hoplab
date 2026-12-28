// SPDX-License-Identifier: GPL-3.0-or-later

package wiring

import (
	"fmt"
	"slices"
	"strings"

	"github.com/JonathanHuettmann/hoplab/parts"
)

// Guide is the reference for people and agents who write blueprints. It is made from the catalogue, so it is always complete.
// rocket is a key of Origins, placed what is in the payload bay.
func Guide(rocket string, placed []Placed, list []parts.Part, free int) string {
	var b strings.Builder
	w := func(f string, a ...any) { fmt.Fprintf(&b, f+"\n", a...) }
	w("# HopLab blueprint reference\n")
	w("A blueprint tells the payload of a model rocket what to do during the flight: which event or value starts something, what is calculated and checked on the way, and which output is switched. It is an XML file. HopLab turns it into a program for the flight controller. A blueprint cannot reach propellers, igniters or the parachute.\n")
	w("## Shape\n")
	w("```xml\n<blueprint format=%q name=\"Photo at the top\">\n  <module id=\"cam\" part=\"camera-xiao-sense\"/>\n  <step id=\"top\" use=\"phase\" event=\"FALL\"/>\n  <step id=\"photo\" use=\"switch\" output=\"cam.shutter\" mode=\"pulse\" value=\"0.5\"/>\n  <step id=\"tell\" use=\"message\" text=\"Photo at {{round(height)}} m\"/>\n  <route from=\"top\" to=\"photo\" filter=\"height &gt; 20\"/>\n  <route from=\"photo\" to=\"tell\"/>\n</blueprint>\n```\n", BlueprintFormat)
	w("- `module`: a part in the payload bay that steps refer to. `id` is the name used in `id.value` and `id.output`, `part` is the id of the part. `cam` always means the two cameras behind the nose. Name every payload module the steps refer to: if it is not in the payload bay yet, the import adds it.")
	w("- `step`: `id` is free but must be unique, `use` is one of the steps below. Fields that are left out get their default. `label` is a note. Leave out `x` and `y`, then HopLab arranges the steps.")
	w("- `route`: leads from one step to the next. `filter` is a condition: the route is only taken if it is true. `else=\"true\"` is taken if no other route with a filter was. A step may have several routes, and several routes may lead to one step. Loops are not allowed, use `repeat` or `timer`.")
	w("- Every route begins with a trigger. In XML write `&lt;`, `&gt;` and `&amp;`.\n")
	for _, k := range [][2]string{{"trigger", "Triggers"}, {"logic", "Logic and calculation"}, {"action", "Actions"}} {
		w("## %s\n", k[1])
		for _, f := range Steps {
			if f.Kind != k[0] || f.Old {
				continue
			}
			w("### `use=%q`: %s\n\n%s\n", f.Type, f.Name.EN, f.About.EN)
			for _, d := range f.Fields {
				s := fmt.Sprintf("- `%s`: %s", d.ID, strings.ToLower(d.Name.EN[:1])+d.Name.EN[1:])
				if d.Unit != "" {
					s += " in " + d.Unit
				}
				switch d.Type {
				case "choice":
					o := []string{}
					for _, x := range d.Options {
						v := x.Value
						if d.ID == "op" {
							v = opNames[v]
						}
						o = append(o, fmt.Sprintf("`%s` (%s)", v, x.Name.EN))
					}
					s += ", one of " + strings.Join(o, ", ")
				case "number":
					s += fmt.Sprintf(", a number from %g to %g", d.Min, d.Max)
				case "event", "signal", "output":
					s += ", see below"
				case "formula", "condition":
					s += ", a " + map[string]string{"formula": "formula that gives a number", "condition": "formula that is true or false"}[d.Type]
				case "name":
					s += ", small letters, digits and _. Used in formulas as `var.name`"
				case "text":
					s += ", cut off after 46 characters, letters without accents. `{{formula}}` inserts a value"
				}
				if len(d.If) > 0 {
					s += fmt.Sprintf(", only with mode `%s`", strings.Join(d.If, "`, `"))
				}
				if v := fmt.Sprint(d.Default); d.Default != nil && v != "" {
					if n, ok := opNames[v]; ok && d.ID == "op" {
						v = n
					}
					s += fmt.Sprintf(". Default `%s`", v)
				}
				w("%s", s)
			}
			w("")
		}
	}
	w("## Flight events of this rocket\n\n| `event` | What | Detected by | Rule |\n|---|---|---|---|")
	names := map[string]string{}
	for _, s := range Sensors {
		names[s.ID] = s.Name.EN
	}
	from := func(o Origin) string {
		l := []string{}
		for _, f := range o.From {
			l = append(l, names[f])
		}
		return strings.Join(l, ", ")
	}
	for _, e := range Events(rocket) {
		o := Origins[rocket][e]
		w("| `%s` | %s | %s | %s |", e, eventName(rocket, e), from(o), o.Rule.EN)
	}
	w("\nFor \"after landing\" use `DONE`, the rocket then stands on the ground. The order above is the order of the flight. A flight lasts between half a minute and a few minutes, coming down included.\n")
	w("## Values\n\nUse them as `signal` or in formulas. Those without a dot are built in, they need no module.\n\n| Value | Unit | Meaning |\n|---|---|---|")
	for _, v := range Values {
		w("| `%s` | %s | %s. %s (%s) |", v.ID, v.Unit, v.Name.EN, v.Origin.Rule.EN, from(v.Origin))
	}
	outs := []string{}
	for _, p := range placed {
		m := parts.Find(list, parts.Payload, p.Module)
		if m == nil {
			continue
		}
		for _, s := range m.Signals {
			if !p.Signals[s.ID].Off {
				w("| `%s.%s` | %s | %s: %s. Made up in simulated flights |", p.UID, s.ID, s.Unit, p.Title(m).EN, s.Name.EN)
			}
		}
		for _, o := range m.Outputs {
			outs = append(outs, fmt.Sprintf("| `%s.%s` | %s: %s |", p.UID, o.ID, p.Title(m).EN, o.Name.EN))
		}
	}
	if len(outs) > 0 {
		w("\n## Outputs in this payload bay\n\nThis rocket has %d switched outputs for the payload.\n\n| Output | |\n|---|---|\n%s", free, strings.Join(outs, "\n"))
	}
	w("\n## Other modules that can be added\n\nPut `<module id=\"m5\" part=\"...\"/>` into the blueprint and use `m5.value`. HopLab adds the part to the payload bay when the blueprint is imported.\n\n| `part` | Name | Values | Outputs |\n|---|---|---|---|")
	for _, m := range list {
		if m.Kind != parts.Payload || len(m.Signals)+len(m.Outputs) == 0 {
			continue
		}
		s, o := []string{}, []string{}
		for _, x := range m.Signals {
			s = append(s, strings.TrimSpace(x.ID+" "+x.Unit))
		}
		for _, x := range m.Outputs {
			o = append(o, x.ID)
		}
		w("| `%s` | %s | %s | %s |", m.ID, m.Name.EN, strings.Join(s, ", "), strings.Join(o, ", "))
	}
	w("\n## Formulas\n\nOperators: `+ - * / %% ^`, `< <= > >= = !=`, `and or not`, brackets, `pi`. Arguments are separated by `;` or `,`, decimals have a point. A value that is missing is empty: calculations with it stay empty and comparisons with it are false. Variables are empty until a step sets them, counters start at 0.\n\n| Function | | Example | Result |\n|---|---|---|---|")
	for _, f := range Functions {
		gives := f.Gives
		if gives == "" {
			gives = "differs"
		}
		w("| `%s` | %s | `%s` | %s |", f.Use, f.About.EN, f.Example, gives)
	}
	w("\n### Recipes\n\nSmall blueprints that work as they are. In HopLab they are in **Program**, **How to calculate**.")
	for _, r := range Recipes {
		w("\n**%s.** %s\n\n```xml\n%s\n```", r.Name.EN, r.About.EN, strings.TrimSpace(r.XML.EN))
	}
	w("\n## Limits\n\nAt most %d steps, 20 variables, %d switched outputs, %d characters for a formula. The program runs 20 times a second. Values and `when` are only watched during the flight, from ignition to touchdown. Text and level messages share a slow radio link: a few per second at most, use `limit` for more.", maxNodes, free, maxFormula)
	return b.String()
}

// Kind is the key of Origins for a rocket.
func Kind(airframe, engine string) string {
	switch {
	case engine != "":
		return "engine"
	case slices.Contains([]string{"high"}, airframe):
		return "high"
	}
	return ""
}

// eventName says what an event is. The page has the same names in web/src/lang.tsx.
func eventName(rocket, event string) string {
	special := map[string]map[string]string{"high": {"FALL": "Guided fall begins"}, "engine": {"COAST": "Climbing", "FALL": "Top, descending"}}
	if n := special[rocket][event]; n != "" {
		return n
	}
	return map[string]string{"BOOST": "Ignition", "BOOST2": "Second pair ignites", "COAST": "Burnout", "RELEASE": "Satellite release", "UNFOLD": "Arms unfold", "FALL": "Top of flight", "FLIP": "Standing up",
		"BRAKE": "Braking", "LAND": "Final approach, still in the air", "DONE": "Landed", "EMERGENCY": "Emergency: parachute"}[event]
}
