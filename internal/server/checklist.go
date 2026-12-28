// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/JonathanHuettmann/hoplab/internal/rocket"
	"github.com/JonathanHuettmann/hoplab/parts"
)

// The checklist belongs to the rocket on the pad. Everybody in the project sees the same one, and it starts empty for every
// flight. What a computer can check itself is not on it: that is the job of the self-test. It is required with a real rocket.
// In a simulation it is there for practice, holds nothing back and can be ticked in any order.

// Parts of the list, in this order. The points of "last" can only be ticked when everything before them is done:
// the igniter is connected last.
const (
	partSite   = "site"
	partRocket = "rocket"
	partLast   = "last"
	partAfter  = "after"
)

// Point is one thing a person has to look at.
type Point struct {
	ID   string      `json:"id"`
	Part string      `json:"part"`
	Name rocket.Text `json:"name"`
	Why  rocket.Text `json:"why"`
}

// Tick says who has checked a point.
type Tick struct {
	By string    `json:"by"`
	At time.Time `json:"at"`
}

// site is how wide the open area has to be and how far everybody stays away, in m. Both come from the safety codes of the
// National Association of Rocketry (nar.org/ModelRocketSafetyCode and nar.org/HighPowerSafetyCode), rounded up. The code for
// model rockets allows 15 or 30 feet. It means light rockets that do not steer, so we take the 100 feet of the other one,
// and its 200 feet for complex rockets where a lot has to happen in the air.
func site(impulse float64, complex bool) (area, away int) {
	area, away = 460, 30
	switch {
	case impulse <= 20:
		area = 155
	case impulse <= 160:
		area = 305
	}
	if complex {
		away = 60
	}
	return
}

// checklist makes the list for a rocket. wind is the wind of the last passed test flights in m/s, 0 without any.
func checklist(c rocket.Config, kit rocket.Kit, rep rocket.Report, hover bool, wind float64) []Point {
	high, engine := rep.High != nil, rep.Engine != nil
	pt := func(id, part, de, en, whyDE, whyEN string) Point {
		return Point{id, part, rocket.Text{DE: de, EN: en}, rocket.Text{DE: whyDE, EN: whyEN}}
	}
	impulse := 300. // the throttled engine, two G motors
	if kit.Motor != nil && !engine {
		impulse = kit.Motor.Impulse() * float64(max(1, c.Count)*c.Firings())
	}
	area, away := site(impulse, high || engine || c.Firings() > 1)
	if hover {
		area, away = 0, 10
	}
	l := []Point{}
	add := func(x Point) { l = append(l, x) }

	add(pt("person", partSite, "Eine Person ist für die Sicherheit verantwortlich", "One person is responsible for safety", "Sie darf jederzeit abbrechen. Alle wissen, wer es ist.", "They may stop at any time. Everybody knows who it is."))
	if !hover {
		add(pt("permit", partSite, "Erlaubnis und Versicherung gelten für heute und diesen Ort", "Permit and insurance cover today and this place", "Was nötig ist, hängt vom Land ab.", "What you need depends on the country."))
		switch {
		case high:
			add(pt("area", partSite, "Der Platz ist für Hochleistungsraketen freigegeben", "The site is cleared for high power rockets", "Abstände und Größe legt der Veranstalter fest.", "The launch organisation sets distances and size."))
		default:
			add(pt("area", partSite, fmt.Sprintf("Freies Feld, mindestens %d m lang und breit", area), fmt.Sprintf("Open field, at least %d m long and wide", area), "Keine Straßen, Häuser, Stromleitungen. Kein Flugzeug in der Nähe.", "No roads, houses or power lines. No aircraft near."))
		}
		add(pt("fire", partSite, "Kein trockenes Gras, Feuerlöscher steht bereit", "No dry grass, fire extinguisher ready", "Auch für den Akku: Wasser oder Sand.", "For the battery as well: water or sand."))
	}
	if wind > 0 {
		n := fmt.Sprintf("%.0f", wind)
		add(pt("wind", partSite, "Wind höchstens "+n+" m/s, auch in Böen", "Wind at most "+n+" m/s, gusts included", "Nur so stark, wie ihr es im Test geflogen seid.", "Only as strong as you flew it in the test."))
	} else {
		add(pt("wind", partSite, "Fast kein Wind", "Almost no wind", "Für diesen Stand gibt es noch keinen bestandenen Test mit Wind.", "There is no passed test with wind for this version yet."))
	}

	add(pt("screws", partRocket, "Propeller, Ausleger und Beine sitzen fest", "Propellers, arms and legs are tight", "Akku ab. An jedem Teil ziehen, Propeller auf Risse prüfen.", "Battery off. Pull at every part, look for cracks in the propellers."))
	if high {
		add(pt("folded", partRocket, "Ausleger und Beine sind eingeklappt und gesichert", "Arms and legs are folded and held", "Von Hand auslösen, sie müssen von allein aufspringen.", "Release them by hand, they have to spring open by themselves."))
	}
	if rep.High != nil && rep.High.Satellite > 0 {
		add(pt("satellite", partRocket, "Der Satellit gleitet frei aus der Klappe", "The satellite slides freely out of the hatch", "Einmal am Boden auslösen, dann neu laden.", "Release it once on the ground, then load it again."))
	}
	if c.HasFlaps() && !hover {
		add(pt("flaps", partRocket, "Heckklappen antworten beim Neigen von Hand", "Tail flaps answer when you lean the rocket by hand", "Nach rechts neigen: Die Unterkanten vorn und hinten schwenken nach links, also weg von der Neigung.", "Lean it to the right: the lower edges at the front and back swing to the left, away from the lean."))
	}
	if !hover {
		add(pt("chute", partRocket, "Fallschirm gefaltet, Feder gespannt, Schnur eingehängt", "Parachute folded, spring set, line hooked in", "Er ist der letzte Ausweg, wenn sonst nichts mehr hilft.", "It is the last resort when nothing else helps."))
	}
	add(pt("battery", partRocket, "Akku voll, fest und ohne Beulen", "Battery full, fixed and without dents", "Ein Akku mit Beulen oder Blasen fliegt nicht mit.", "A dented or swollen battery does not fly."))
	add(pt("payload", partRocket, "Nutzlast ist fest, nichts klappert", "Payload is fixed, nothing rattles", "Rakete vorsichtig schütteln.", "Shake the rocket gently."))
	add(pt("sensors", partRocket, "Abstandssensor sauber, Luftöffnung des Barometers frei", "Range sensor clean, air hole of the barometer open", "Ein falscher Luftdruck lässt die Rakete zu spät bremsen.", "Wrong air pressure makes the rocket brake too late."))
	add(pt("radio", partRocket, "Funk aus der Entfernung geprüft, in jeder Lage", "Radio checked from a distance, in every position", "Rakete 50 Schritte wegtragen und drehen. Unter Funk muss beides grün bleiben: Daten kommen an, Rakete hört euch.", "Carry the rocket 50 steps away and turn it. Under Radio both have to stay green: data arrives, the rocket hears you."))
	add(pt("record", partRocket, "Speicherkarte steckt, die Aufzeichnung an Bord läuft", "Memory card is in, recording on board is running", "Reißt der Funk ab, hat nur sie den ganzen Flug.", "If the radio breaks off, only the card has the whole flight."))
	if high {
		add(pt("tracker", partRocket, "Peilsender mit eigenem Akku sendet seine Position", "Tracker with its own battery sends its position", "Er findet die Rakete, wenn alles andere aus ist. Auch der Satellit braucht einen.", "It finds the rocket when everything else is off. The satellite needs one too."))
	}
	switch {
	case hover:
		add(pt("tether", partRocket, "Leine ist schwer verankert und liegt locker", "Tether is anchored to something heavy and slack", "Sie darf keinen Propeller berühren.", "It must not touch a propeller."))
	case high:
		add(pt("tower", partRocket, "Startturm steht senkrecht, die Rakete gleitet leicht", "Launch tower is upright, the rocket slides easily", "Turm verankert, einmal ganz hoch und runter schieben.", "Tower anchored, slide the rocket all the way up and down once."))
	default:
		add(pt("level", partRocket, "Rakete steht auf festem, ebenem Boden", "Rocket stands on firm, level ground", "Eine feuerfeste Platte unter dem Motor.", "A fireproof plate below the motor."))
	}

	if !hover {
		add(pt("igniter", partLast, "Zünder angeschlossen, der Schlüssel ist in der Tasche", "Igniter connected, the key is in the pocket", "Nur eine Person geht noch zur Rakete, ohne sich darüber zu beugen.", "Only one person goes to the rocket now and does not lean over it."))
	}
	add(pt("away", partLast, fmt.Sprintf("Alle sind mindestens %d m entfernt", away), fmt.Sprintf("Everybody is at least %d m away", away), "Laut zählen, ob alle da sind. Alle schauen zur Rakete.", "Count aloud whether everybody is there. Everybody watches the rocket."))
	add(pt("go", partLast, "Die verantwortliche Person sagt laut: Frei", "The responsible person says aloud: clear", "Kein klares Ja heißt nein.", "No clear yes means no."))

	if !hover {
		add(pt("wait", partAfter, "Nicht gezündet? Schlüssel ziehen, mindestens 60 s warten", "No ignition? Pull the key and wait at least 60 s", "Feststoffmotoren können verspätet zünden.", "Solid motors can fire late."))
		add(pt("plug", partAfter, "Schutzstecker des Zünders gezogen", "Safety plug of the igniter pulled", "Vor allem anderen, auch vor dem Akku.", "Before anything else, even before the battery."))
	}
	add(pt("off", partAfter, "Propeller stehen, Akku abgesteckt", "Propellers have stopped, battery unplugged", "Erst danach die Rakete anfassen.", "Only then touch the rocket."))
	add(pt("look", partAfter, "Akku, Beine und Rohr auf Schäden geprüft", "Battery, legs and tube checked for damage", "Einen beschädigten Akku draußen auf Sand oder Stein legen.", "Put a damaged battery outside on sand or stone."))
	return l
}

// listFor makes the list for the rocket a project puts on the pad.
func (s *Server) listFor(x *space, p Project, rep rocket.Report, hover bool) []Point {
	list, _ := parts.Load(parts.Dir())
	wind := 0.
	s.mu.Lock()
	if x.check != nil && x.check.mark == x.mark {
		if c := x.check.status(); c.Verdict == "passed" {
			wind = c.Wind
		}
	}
	s.mu.Unlock()
	return checklist(p.Rocket, parts.Kit(list, p.Rocket), rep, hover, wind)
}

// complete reports whether every point before the launch is ticked. before: without the last part.
func (s *session) complete(before bool) bool {
	for _, p := range s.list {
		if _, ok := s.ticks[p.ID]; !ok && p.Part != partAfter && !(before && p.Part == partLast) {
			return false
		}
	}
	return true
}

// tick sets or clears a point. A point that is cleared clears the last part as well.
func (s *session) tick(id string, on bool, by string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	part := ""
	for _, p := range s.list {
		if p.ID == id {
			part = p.Part
		}
	}
	switch {
	case part == "":
		return errors.New("unknown point")
	case on && part == partLast && s.kind == "real" && !s.complete(true):
		return errors.New("everything before has to be done first")
	case part != partAfter && s.stage == "flying":
		return errors.New("the rocket is flying")
	}
	ticks := map[string]Tick{} // a new map: the old one may just be on its way to a page
	for k, v := range s.ticks {
		ticks[k] = v
	}
	if on {
		if _, ok := ticks[id]; !ok {
			ticks[id] = Tick{by, time.Now()}
		}
	} else {
		delete(ticks, id)
		for _, p := range s.list {
			if s.kind == "real" && p.Part == partLast && part != partAfter && part != partLast {
				delete(ticks, p.ID)
			}
		}
	}
	s.ticks = ticks
	s.keepList()
	return nil
}

// clearList starts again, for the next flight of a real rocket that stays connected.
func (s *session) clearList() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.ticks = map[string]Tick{}
	s.keepList()
}

// keepList stores the list with the recording of the flight. The caller holds the lock.
func (s *session) keepList() {
	if s.rec == nil {
		return
	}
	b, _ := json.MarshalIndent(map[string]any{"points": s.list, "ticks": s.ticks}, "", "  ")
	s.rec.Attach("checklist.json", b)
}

func (s *Server) listRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/session/list", func(w http.ResponseWriter, r *http.Request) {
		c := s.current(s.desk(r))
		if c == nil {
			reply(w, []Point{})
			return
		}
		reply(w, c.list)
	})
	mux.HandleFunc("POST /api/session/list", func(w http.ResponseWriter, r *http.Request) {
		var q struct {
			ID    string `json:"id"`
			On    bool   `json:"on"`
			Clear bool   `json:"clear"`
		}
		if !read(w, r, &q) {
			return
		}
		d := s.desk(r)
		c := s.current(d)
		if c == nil {
			problem(w, 409, errors.New("no rocket connected"))
			return
		}
		if q.Clear {
			c.clearList()
			reply(w, true)
			return
		}
		s.mu.Lock()
		by := d.name
		s.mu.Unlock()
		if err := c.tick(q.ID, q.On, by); err != nil {
			problem(w, 409, err)
			return
		}
		reply(w, true)
	})
}
