// SPDX-License-Identifier: GPL-3.0-or-later

package wiring

import (
	"strings"

	"github.com/JonathanHuettmann/hoplab/internal/rocket"
)

// Recipe is a small working example of calculating, shown in Program and in the reference. "SAY" in the steps is the message.
type Recipe struct {
	ID    string      `json:"id"`
	Name  rocket.Text `json:"name"`
	About rocket.Text `json:"about"`
	Say   rocket.Text `json:"-"`
	steps string
	XML   rocket.Text `json:"xml"`
}

// Recipes need nothing in the payload bay.
var Recipes = finish([]Recipe{
	{ID: "keep", Name: tx("Einen Wert merken", "Remember a value"),
		About: tx("Variable setzen hält fest, was in diesem Moment gilt. Hier die Höhe am Gipfel, gemeldet wird sie erst nach der Landung.", "Set variable keeps what is true at this moment. Here the height at the top of the flight, reported after the landing."),
		Say:   tx("Gipfel {{var.top}} m", "Top {{var.top}} m"), steps: `
  <step id="top" use="phase" event="FALL"/>
  <step id="keep" use="set" name="top" expr="round(height; 1)"/>
  <step id="down" use="phase" event="DONE"/>
  <step id="tell" use="message" text="SAY"/>
  <route from="top" to="keep"/>
  <route from="down" to="tell"/>`},
	{ID: "highest", Name: tx("Den größten Wert mitführen", "Keep track of the largest value"),
		About: tx("Eine Variable darf mit sich selbst rechnen. Beim ersten Mal ist sie noch leer, und max zählt Leeres nicht mit.", "A variable may use itself. The first time it is still empty, and max does not count empty values."),
		Say:   tx("Höchstens {{round(var.fast; 1)}} m/s", "At most {{round(var.fast; 1)}} m/s"), steps: `
  <step id="often" use="timer" value="0.2"/>
  <step id="keep" use="set" name="fast" expr="max(var.fast; abs(speed))"/>
  <step id="down" use="phase" event="DONE"/>
  <step id="tell" use="message" text="SAY"/>
  <route from="often" to="keep"/>
  <route from="down" to="tell"/>`},
	{ID: "third", Name: tx("Nur jedes dritte Mal", "Only every third time"),
		About: tx("Der Zähler zählt mit. % ist der Rest beim Teilen: Bei 3, 6 und 9 ist er 0, und nur dann lässt der Filter durch.", "The counter counts along. % is the remainder of a division: at 3, 6 and 9 it is 0, and only then the filter lets it pass."),
		Say:   tx("Nummer {{var.n}}", "Number {{var.n}}"), steps: `
  <step id="often" use="timer" value="1"/>
  <step id="count" use="count" name="n"/>
  <step id="tell" use="message" text="SAY"/>
  <route from="often" to="count"/>
  <route from="count" to="tell" filter="var.n % 3 = 0"/>`},
	{ID: "smooth", Name: tx("Einen unruhigen Messwert glätten", "Smooth a restless value"),
		About: tx("Zahlen auswerten sammelt ständig mit und fasst die letzten Sekunden zusammen: als Mittelwert, Median, Änderung pro Sekunde und mehr.", "The numeric aggregator collects all the time and sums up the last seconds: as average, median, change per second and more."),
		Say:   tx("Im Mittel {{round(var.mean; 2)}} g", "{{round(var.mean; 2)}} g on average"), steps: `
  <step id="often" use="timer" value="2"/>
  <step id="calm" use="aggregate" expr="load" mode="average" value="2" name="mean"/>
  <step id="tell" use="message" text="SAY"/>
  <route from="often" to="calm"/>
  <route from="calm" to="tell"/>`},
	{ID: "hit", Name: tx("Den härtesten Stoß der Landung messen", "Measure the hardest knock of the landing"),
		About: tx("Dieselbe Auswertung mit Größter: Beim Ereignis Gelandet blickt sie 3 Sekunden zurück.", "The same aggregator with Largest: at the event Landed it looks back 3 seconds."),
		Say:   tx("Stoß {{round(var.hit; 1)}} g", "Knock {{round(var.hit; 1)}} g"), steps: `
  <step id="down" use="phase" event="DONE"/>
  <step id="hit" use="aggregate" expr="load" mode="max" value="3" name="hit"/>
  <step id="tell" use="message" text="SAY"/>
  <route from="down" to="hit"/>
  <route from="hit" to="tell"/>`},
	{ID: "since", Name: tx("Auf eine Veränderung reagieren", "React to a change"),
		About: tx("Startet, sobald die Rakete 10 m unter ihrem Gipfel ist. Solange var.peak leer ist, stimmt die Bedingung nicht, es geht also nicht zu früh los.", "Starts as soon as the rocket is 10 m below its top. As long as var.peak is empty the condition is false, so it does not start too early."),
		Say:   tx("10 m unter dem Gipfel", "10 m below the top"), steps: `
  <step id="top" use="phase" event="FALL"/>
  <step id="keep" use="set" name="peak" expr="height"/>
  <step id="below" use="when" expr="var.peak - height &gt; 10"/>
  <step id="tell" use="message" text="SAY"/>
  <route from="top" to="keep"/>
  <route from="below" to="tell"/>`},
	{ID: "spare", Name: tx("Einen Ersatz nehmen, wenn ein Messwert fehlt", "Use another value if one is missing"),
		About: tx("Der Abstandssensor sieht nur etwa 8 m weit, darüber ist sein Wert leer. ifempty nimmt dann die berechnete Höhe.", "The range sensor sees only about 8 m, higher up its value is empty. ifempty takes the calculated height then."),
		Say:   tx("{{round(ifempty(range; height); 1)}} m über dem Boden", "{{round(ifempty(range; height); 1)}} m above the ground"), steps: `
  <step id="often" use="timer" value="1"/>
  <step id="tell" use="message" text="SAY"/>
  <route from="often" to="tell"/>`},
})

func finish(l []Recipe) []Recipe {
	for i, r := range l {
		xml := func(name, say string) string {
			return `<blueprint format="` + BlueprintFormat + `" name="` + name + `">` + strings.Replace(r.steps, "SAY", say, 1) + "\n</blueprint>\n"
		}
		l[i].XML = rocket.Text{DE: xml(r.Name.DE, r.Say.DE), EN: xml(r.Name.EN, r.Say.EN)}
	}
	return l
}
