// SPDX-License-Identifier: GPL-3.0-or-later

package wiring

import (
	"slices"

	"github.com/JonathanHuettmann/hoplab/internal/rocket"
)

// Where flight events come from. The rules repeat what the flight programs in internal/onboard do: origins_test.go fails when
// a program changes and this file does not.

// Origin tells which sensors are behind an event or a value, and by which rule.
type Origin struct {
	From []string    `json:"from"` // ids of Sensors
	Rule rocket.Text `json:"rule"`
	// Only for events: the values the rule compares, and the same rule as a condition of one's own, if there is one
	Reads []string `json:"reads,omitempty"`
	Own   string   `json:"own,omitempty"`
}

type Sensor struct {
	ID    string      `json:"id"`
	Name  rocket.Text `json:"name"`
	Where rocket.Text `json:"where"`
}

var Sensors = []Sensor{
	{"accelerometer", tx("Beschleunigungssensor", "Accelerometer"), tx("im Flugregler", "in the flight controller")},
	{"gyro", tx("Drehratensensor", "Gyro"), tx("im Flugregler", "in the flight controller")},
	{"barometer", tx("Barometer", "Barometer"), tx("im Flugregler", "in the flight controller")},
	{"compass", tx("Kompass", "Compass"), tx("im GPS-Modul", "in the GPS module")},
	{"gps", tx("GPS", "GPS"), tx("eigenes Modul am Flugregler", "module of its own on the flight controller")},
	{"range", tx("Abstandssensor", "Range sensor"), tx("außen am Rumpf, schaut zum Boden", "outside on the body, looks at the ground")},
	{"switches", tx("Endschalter", "Limit switches"), tx("an Auslegern und Beinen", "on arms and legs")},
	{"battery", tx("Spannungsmessung", "Voltage sensor"), tx("am Akkuanschluss des Flugreglers", "at the battery input of the flight controller")},
	{"program", tx("Flugprogramm", "Flight program"), tx("kein Sensor: Das Programm gibt einen Befehl", "no sensor: the program gives an order")},
}

var move = []string{"accelerometer", "barometer", "gps"} // the flight controller blends them into height and climb speed

// Origins by kind of rocket: "" the standard one, "high" the kilometre rocket, "engine" with a throttled engine.
var Origins = map[string]map[string]Origin{
	"": {
		"BOOST":     {[]string{"program"}, tx("Zündbefehl, 2,5 s nachdem die Propeller anlaufen. Ob der Motor brennt, ist noch nicht gemessen.", "Order to ignite, 2.5 s after the propellers start. Whether the motor burns is not measured yet."), nil, ""},
		"BOOST2":    {[]string{"program", "gyro", "accelerometer", "barometer", "gps"}, tx("Zündbefehl nach dem ersten Brennschluss, nur wenn die Rakete aufrecht ist, über 8 m und noch steigt.", "Order to ignite after the first burnout, only if the rocket is upright, above 8 m and still climbing."), []string{"tilt", "height", "speed"}, ""},
		"COAST":     {[]string{"accelerometer"}, tx("Der Schub fällt für 0,1 s auf den der Propeller, spätestens 4 s nach der Zündung.", "Thrust drops to that of the propellers for 0.1 s, at the latest 4 s after ignition."), []string{"along"}, ""},
		"FALL":      {move, tx("Die Steiggeschwindigkeit fällt unter 0: Ab jetzt sinkt die Rakete.", "Climb speed drops below 0: from now on the rocket descends."), []string{"speed"}, "time > 1 and speed < 0"},
		"BRAKE":     {move, tx("Höhe und Sinkgeschwindigkeit: Der Rest reicht gerade noch zum Bremsen. Kommt im Fallen weniger Schub an als verlangt, etwa bei schwachem Akku, früher.", "Height and descent speed: what is left is just enough to brake. Earlier if less thrust arrives in the fall than was asked for, for example with a weak battery."), []string{"height", "speed"}, ""},
		"LAND":      {[]string{"range", "accelerometer", "barometer", "gps"}, tx("Unter 1,2 m Höhe und langsamer als 1,2 m/s. Unter 7 m zählt der Abstandssensor. Oder sie steht still, obwohl sie sinken soll.", "Below 1.2 m and slower than 1.2 m/s. Below 7 m the range sensor counts. Or it stands still although it should sink."), []string{"height", "range", "speed"}, "time > 3 and height < 1.2 and speed > -1.2"},
		"DONE":      {[]string{"accelerometer", "barometer", "gps", "range"}, tx("Der Flugregler erkennt Stillstand und schaltet die Motoren ab. Kommt auch nach einem abgebrochenen Start.", "The flight controller finds that nothing moves and switches the motors off. Also comes after an aborted launch."), []string{"height", "speed"}, ""},
		"EMERGENCY": {[]string{"gyro", "accelerometer"}, tx("Mehr als 50° geneigt oder zu schnelle Drehung. Auch wenn GPS hoch oben ausfällt.", "Tilted by more than 50° or spinning too fast. Also if GPS fails high up."), []string{"tilt", "spin"}, "tilt > 50 or abs(spin) > 286"},
	},
	"high": {
		"BOOST":     {[]string{"program"}, tx("Zündbefehl, 1 s nach der letzten Prüfung. Ob der Motor brennt, ist noch nicht gemessen.", "Order to ignite, 1 s after the final check. Whether the motor burns is not measured yet."), nil, ""},
		"COAST":     {[]string{"accelerometer"}, tx("Nach dem Abheben fällt der Schub unter 0,3 g.", "After lift-off thrust drops below 0.3 g."), []string{"along"}, "time > 0.5 and along < 0.3"},
		"RELEASE":   {move, tx("Die Rakete steigt langsamer als 14 m/s, kurz vor dem Gipfel. Nur mit Satellit an Bord.", "The rocket climbs slower than 14 m/s, shortly before the top. Only with a satellite on board."), []string{"speed"}, "time > 2 and speed < 14"},
		"UNFOLD":    {[]string{"program", "accelerometer", "barometer", "gps"}, tx("0,5 s nach dem Aussetzen. Ohne Satellit, sobald sie langsamer als 14 m/s steigt.", "0.5 s after the release. Without a satellite as soon as it climbs slower than 14 m/s."), []string{"speed"}, ""},
		"FALL":      {[]string{"gyro", "accelerometer", "barometer", "gps"}, tx("Die Ausleger sind offen und die Rakete steht ruhig. Das ist nicht genau der Gipfel.", "The arms are open and the rocket stands steadily. This is not exactly the top."), []string{"tilt", "speed"}, ""},
		"FLIP":      {move, tx("Unter 130 m Höhe.", "Below 130 m."), []string{"height"}, "time > 3 and speed < 0 and height < 130"},
		"BRAKE":     {[]string{"gyro", "accelerometer", "switches"}, tx("Die Rakete steht aufrecht und alle Beine melden: offen.", "The rocket stands upright and all legs report: open."), []string{"tilt", "speed"}, ""},
		"LAND":      {[]string{"range", "accelerometer", "barometer", "gps"}, tx("Unter 1,2 m Höhe und langsamer als 1,2 m/s. Unter 7 m zählt der Abstandssensor. Oder sie steht still, obwohl sie sinken soll.", "Below 1.2 m and slower than 1.2 m/s. Below 7 m the range sensor counts. Or it stands still although it should sink."), []string{"height", "range", "speed"}, ""},
		"DONE":      {[]string{"accelerometer", "barometer", "gps", "range"}, tx("Der Flugregler erkennt Stillstand und schaltet die Motoren ab. Kommt auch nach einem abgebrochenen Start.", "The flight controller finds that nothing moves and switches the motors off. Also comes after an aborted launch."), []string{"height", "speed"}, ""},
		"EMERGENCY": {[]string{"gyro", "accelerometer", "switches", "barometer", "gps"}, tx("Dreht oder fällt zu schnell, liegt falsch, oder ein Ausleger oder Bein bleibt zu.", "Spins or falls too fast, lies the wrong way, or an arm or leg stays shut."), []string{"tilt", "spin", "speed"}, ""},
	},
	"engine": {
		"BOOST":     {[]string{"program"}, tx("Zündbefehl, 1,5 s nach der letzten Prüfung. Ob das Triebwerk brennt, ist noch nicht gemessen.", "Order to ignite, 1.5 s after the final check. Whether the engine burns is not measured yet."), nil, ""},
		"COAST":     {move, tx("Der Schub trägt die Rakete oder sie hat 5 cm Höhe.", "Thrust carries the rocket, or it is 5 cm up."), []string{"along", "height"}, ""},
		"FALL":      {move, tx("Die Zielhöhe ist bis auf 0,6 m erreicht, spätestens nach 30 s.", "Within 0.6 m of the target height, at the latest after 30 s."), []string{"height"}, ""},
		"BRAKE":     {move, tx("Höhe und Sinkgeschwindigkeit: Der Rest reicht gerade noch zum Bremsen.", "Height and descent speed: what is left is just enough to brake."), []string{"height", "speed"}, ""},
		"LAND":      {[]string{"range", "accelerometer", "barometer", "gps"}, tx("Unter 1,5 m Höhe. Unter 7 m zählt der Abstandssensor.", "Below 1.5 m. Below 7 m the range sensor counts."), []string{"height", "range"}, "time > 3 and speed < 0 and height < 1.5"},
		"DONE":      {[]string{"range", "accelerometer", "barometer", "gps"}, tx("Die Rakete steht am Boden, das Ventil ist zu, die Steuerung ist aus. Kommt auch nach einem abgebrochenen Start.", "The rocket stands on the ground, valve shut, control off. Also comes after an aborted launch."), []string{"height", "speed"}, ""},
		"EMERGENCY": {[]string{"gyro", "accelerometer", "barometer", "gps"}, tx("Mehr als 45° geneigt, zu schnelle Drehung, Position verloren oder der Schub passt nicht.", "Tilted by more than 45°, spinning too fast, position lost, or the thrust is wrong."), []string{"tilt", "spin"}, "tilt > 45"},
	},
}

// IsEvent reports whether there is such an event on any rocket.
func IsEvent(s string) bool { return slices.Contains(phases, s) }

var flightOrder = []string{"BOOST", "BOOST2", "COAST", "RELEASE", "UNFOLD", "FALL", "FLIP", "BRAKE", "LAND", "DONE", "EMERGENCY"}

// Events of a kind of rocket, in the order of the flight.
func Events(rocket string) []string {
	var out []string
	for _, e := range flightOrder {
		if _, ok := Origins[rocket][e]; ok {
			out = append(out, e)
		}
	}
	return out
}
