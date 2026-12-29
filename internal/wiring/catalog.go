// SPDX-License-Identifier: GPL-3.0-or-later

package wiring

import "github.com/JonathanHuettmann/hoplab/internal/rocket"

// The catalogue lists everything a blueprint can be built from. The page, the XML format, the reference for agents and the
// compiler all read it, so there is one truth.

// Module is a source of functions: a sensor, the flight program, a tool. Modules in the payload bay come on top.
type Module struct {
	ID    string      `json:"id"`
	Name  rocket.Text `json:"name"`
	About rocket.Text `json:"about"`
	Group string      `json:"group"` // flight, sensor, tool, output
}

// Function is one step of a blueprint.
type Function struct {
	Type   string      `json:"type"`   // Node.Type
	Module string      `json:"module"` // empty: every module with values (value) or outputs (switch)
	Kind   string      `json:"kind"`   // trigger, logic, action
	Name   rocket.Text `json:"name"`
	About  rocket.Text `json:"about"`
	Fields []Field     `json:"fields"`
	Old    bool        `json:"old,omitempty"` // still works, no longer offered
}

// Field is a setting of a function. ID is the name in Node and in XML.
type Field struct {
	ID      string      `json:"id"`
	Type    string      `json:"type"` // event, signal, output, choice, number, formula, condition, text, name
	Name    rocket.Text `json:"name"`
	Unit    string      `json:"unit,omitempty"`
	Min     float64     `json:"min,omitempty"`
	Max     float64     `json:"max,omitempty"`
	Default any         `json:"default,omitempty"`
	Options []Option    `json:"options,omitempty"`
	If      []string    `json:"if,omitempty"` // only for these values of mode
}

type Option struct {
	Value string      `json:"value"`
	Name  rocket.Text `json:"name"`
}

// Value is something every rocket measures. Lua reads it, nil or NONE if it is missing.
type Value struct {
	ID     string      `json:"id"`
	Module string      `json:"module"`
	Name   rocket.Text `json:"name"`
	Unit   string      `json:"unit"`
	Origin Origin      `json:"origin"`
	lua    string
}

func tx(de, en string) rocket.Text { return rocket.Text{DE: de, EN: en} }

var Modules = []Module{
	{"flight", tx("Flugprogramm", "Flight program"), tx("Meldet, welcher Abschnitt des Flugs beginnt.", "Reports which part of the flight begins."), "flight"},
	{"motion", tx("Höhe und Bewegung", "Height and motion"), tx("Vom Flugregler aus Beschleunigungssensor, Barometer und GPS berechnet.", "Calculated by the flight controller from accelerometer, barometer and GPS."), "sensor"},
	{"accelerometer", tx("Beschleunigungssensor", "Accelerometer"), tx("Im Flugregler.", "In the flight controller."), "sensor"},
	{"gyro", tx("Lage und Drehung", "Attitude and rotation"), tx("Drehratensensor im Flugregler, gestützt vom Beschleunigungssensor.", "Gyro in the flight controller, supported by the accelerometer."), "sensor"},
	{"barometer", tx("Barometer", "Barometer"), tx("Im Flugregler.", "In the flight controller."), "sensor"},
	{"gps", tx("GPS", "GPS"), tx("Eigenes Modul am Flugregler.", "Module of its own on the flight controller."), "sensor"},
	{"range", tx("Abstandssensor", "Range sensor"), tx("Außen am Rumpf, misst bis etwa 8 m über dem Boden.", "Outside on the body, measures up to about 8 m above the ground."), "sensor"},
	{"battery", tx("Akku", "Battery"), tx("Spannung und Strom, am Flugregler gemessen.", "Voltage and current, measured at the flight controller."), "sensor"},
	{"tools", tx("Werkzeuge", "Tools"), tx("Zeit, Bedingungen und Wege.", "Time, conditions and routes."), "tool"},
	{"math", tx("Rechnen", "Calculate"), tx("Variablen, Zähler und Auswertung.", "Variables, counters and statistics."), "tool"},
	{"recorder", tx("Datenschreiber", "Recorder"), tx("Schreibt alle Messwerte auf die Speicherkarte.", "Writes all values to the memory card."), "output"},
	{"centre", tx("Steuerzentrale", "Control centre"), tx("Zeigt Meldungen der Rakete.", "Shows messages of the rocket."), "output"},
}

// Values every rocket has. Those of the modules in the payload bay come on top.
var Values = []Value{
	{"height", "motion", tx("Höhe", "Height"), "m", Origin{From: move, Rule: tx("Höhe über dem Startplatz, vom Flugregler aus allen dreien berechnet.", "Height above the launch point, calculated by the flight controller from all three.")}, "height"},
	{"speed", "motion", tx("Steiggeschwindigkeit", "Climb speed"), "m/s", Origin{From: move, Rule: tx("Vom Flugregler aus allen dreien berechnet. Im Sinkflug negativ.", "Calculated by the flight controller from all three. Negative while descending.")}, "speed"},
	{"distance", "motion", tx("Entfernung vom Startpunkt, waagerecht", "Distance from the launch point, level"), "m", Origin{From: move, Rule: tx("Aus der Position des Flugreglers berechnet.", "Calculated from the position of the flight controller.")}, "distance"},
	{"load", "accelerometer", tx("Beschleunigung", "Acceleration"), "g", Origin{From: []string{"accelerometer"}, Rule: tx("Direkt gemessen. Ruhig am Boden: 1 g.", "Measured directly. At rest on the ground: 1 g.")}, "load"},
	{"along", "accelerometer", tx("Beschleunigung in Flugrichtung", "Acceleration along the rocket"), "g", Origin{From: []string{"accelerometer"}, Rule: tx("Nur die Längsachse: was Motor und Propeller gerade schieben. Im freien Fall 0 g.", "Only the long axis: what motor and propellers push at the moment. In free fall 0 g.")}, "along"},
	{"sideways", "accelerometer", tx("Beschleunigung zur Seite", "Acceleration sideways"), "g", Origin{From: []string{"accelerometer"}, Rule: tx("Quer zur Längsachse, zum Beispiel durch Wind.", "Across the long axis, for example from wind.")}, "sideways"},
	{"tilt", "gyro", tx("Neigung", "Tilt"), "°", Origin{From: []string{"gyro", "accelerometer"}, Rule: tx("0° heißt senkrecht.", "0° means upright.")}, "tilt"},
	{"spin", "gyro", tx("Drehung um die Längsachse", "Rotation about the long axis"), "°/s", Origin{From: []string{"gyro"}, Rule: tx("Direkt gemessen, das Vorzeichen gibt die Richtung an.", "Measured directly, the sign gives the direction.")}, "spin"},
	{"wobble", "gyro", tx("Kippen", "Wobble"), "°/s", Origin{From: []string{"gyro"}, Rule: tx("Direkt gemessen: wie schnell sich die Rakete gerade neigt, egal wohin.", "Measured directly: how fast the rocket tilts at the moment, whichever way.")}, "wobble"},
	{"heading", "gyro", tx("Kompassrichtung", "Heading"), "°", Origin{From: []string{"gyro", "compass"}, Rule: tx("0° ist Norden, 90° Osten. Senkrecht stehend ist das die Richtung von Ausleger 1.", "0° is north, 90° east. Standing upright this is the direction of arm 1.")}, "heading"},
	{"pressure", "barometer", tx("Luftdruck", "Air pressure"), "hPa", Origin{From: []string{"barometer"}, Rule: tx("Direkt gemessen, am Boden etwa 1013 hPa.", "Measured directly, about 1013 hPa at sea level.")}, "pressure"},
	{"baro_height", "barometer", tx("Höhe nur vom Barometer", "Height from the barometer only"), "m", Origin{From: []string{"barometer"}, Rule: tx("Aus dem Luftdruck umgerechnet, ohne die anderen Sensoren. Schwankt mehr als die Höhe des Flugreglers.", "Converted from air pressure, without the other sensors. Varies more than the height of the flight controller.")}, "baro_height"},
	{"gps_climb", "gps", tx("Steiggeschwindigkeit nur vom GPS", "Climb speed from GPS only"), "m/s", Origin{From: []string{"gps"}, Rule: tx("Direkt vom GPS, kommt etwas später als die berechnete.", "Directly from GPS, arrives a little later than the calculated one.")}, "gps_climb"},
	{"gps_speed", "gps", tx("Geschwindigkeit über Grund", "Ground speed"), "m/s", Origin{From: []string{"gps"}, Rule: tx("Direkt vom GPS, nur waagerecht.", "Directly from GPS, level only.")}, "gps_speed"},
	{"satellites", "gps", tx("Satelliten", "Satellites"), "", Origin{From: []string{"gps"}, Rule: tx("So viele Satelliten nutzt das GPS gerade.", "How many satellites GPS uses at the moment.")}, "satellites"},
	{"range", "range", tx("Abstand zum Boden", "Distance to the ground"), "m", Origin{From: []string{"range"}, Rule: tx("Direkt gemessen, ab dem Sensor: Steht die Rakete, sind es noch 10 bis 30 cm. Weiter oben als etwa 8 m leer.", "Measured directly, from the sensor: 10 to 30 cm are left while the rocket stands. Empty higher than about 8 m.")}, "range"},
	{"battery", "battery", tx("Akkuspannung", "Battery voltage"), "V", Origin{From: []string{"battery"}, Rule: tx("Direkt gemessen, sinkt unter Last.", "Measured directly, drops under load.")}, "volts"},
	{"current", "battery", tx("Strom", "Current"), "A", Origin{From: []string{"battery"}, Rule: tx("Direkt gemessen.", "Measured directly.")}, "current"},
	{"used", "battery", tx("Verbraucht", "Used"), "mAh", Origin{From: []string{"battery"}, Rule: tx("Aus dem Strom aufsummiert.", "Added up from the current.")}, "used"},
	{"time", "flight", tx("Zeit seit der Zündung", "Time since ignition"), "s", Origin{From: []string{"program"}, Rule: tx("Ab dem Zündbefehl. Vorher leer.", "From the order to ignite. Empty before.")}, "since"},
}

var events = Field{ID: "event", Type: "event", Name: tx("Ereignis", "Event"), Default: "FALL"}

var name = Field{ID: "name", Type: "name", Name: tx("Name der Variable", "Name of the variable"), Default: "x"}

var Steps = []Function{
	{Type: "phase", Module: "flight", Kind: "trigger", Name: tx("Flugereignis", "Flight event"), About: tx("Startet, wenn ein Abschnitt des Flugs beginnt.", "Starts when a part of the flight begins."), Fields: []Field{events}},
	{Type: "value", Kind: "trigger", Name: tx("Messwert erreicht", "Value reached"), About: tx("Startet jedes Mal, wenn der Messwert die Grenze kreuzt: über auf dem Weg nach oben, unter auf dem Weg nach unten.", "Starts each time the value crosses the limit: with above on the way up, with below on the way down."), Fields: []Field{
		{ID: "signal", Type: "signal", Name: tx("Messwert", "Value")},
		{ID: "op", Type: "choice", Name: tx("Vergleich", "Comparison"), Default: ">", Options: []Option{{">", tx("über", "above")}, {"<", tx("unter", "below")}}},
		{ID: "value", Type: "number", Name: tx("Grenze", "Limit"), Min: -100000, Max: 100000, Default: 20.}}},

	{Type: "when", Module: "tools", Kind: "trigger", Name: tx("Bedingung wird wahr", "Condition becomes true"), About: tx("Startet, wenn eine Formel mit beliebigen Messwerten wahr wird.", "Starts when a formula with any values becomes true."), Fields: []Field{
		{ID: "expr", Type: "condition", Name: tx("Bedingung", "Condition"), Default: "height > 20 and speed < 5"},
		{ID: "value", Type: "number", Name: tx("Muss so lange stimmen", "Time it must stay true"), Unit: "s", Max: 60, Default: 0.}}},
	{Type: "timer", Module: "tools", Kind: "trigger", Name: tx("Regelmäßig", "At intervals"), About: tx("Startet immer wieder, von der Zündung bis zum Aufsetzen.", "Starts again and again, from ignition to touchdown."), Fields: []Field{
		{ID: "value", Type: "number", Name: tx("Alle", "Every"), Unit: "s", Min: .2, Max: 600, Default: 1.}}},
	{Type: "router", Module: "tools", Kind: "logic", Name: tx("Router", "Router"), About: tx("Teilt den Weg. Filter auf den Verbindungen entscheiden, wohin es geht.", "Splits the route. Filters on the connections decide where it goes."), Fields: []Field{
		{ID: "mode", Type: "choice", Name: tx("Wege", "Routes"), Default: "all", Options: []Option{{"all", tx("alle, deren Filter stimmt", "all whose filter is true")}, {"first", tx("nur der erste, dessen Filter stimmt", "only the first whose filter is true")}}}}},
	{Type: "delay", Module: "tools", Kind: "logic", Name: tx("Warten", "Sleep"), About: tx("Macht später weiter.", "Continues later."), Fields: []Field{
		{ID: "value", Type: "number", Name: tx("Dauer", "Duration"), Unit: "s", Max: 600, Default: 1.}}},
	{Type: "repeat", Module: "tools", Kind: "logic", Name: tx("Wiederholen", "Repeater"), About: tx("Macht mehrmals nacheinander weiter und zählt in einer Variable mit, ab 1.", "Continues several times and counts along in a variable, from 1."), Fields: []Field{
		{ID: "count", Type: "number", Name: tx("Anzahl", "Repeats"), Min: 1, Max: 1000, Default: 5.}, {ID: "value", Type: "number", Name: tx("Abstand", "Interval"), Unit: "s", Min: .1, Max: 600, Default: 1.},
		{ID: "name", Type: "name", Name: name.Name, Default: "i"}}},
	{Type: "once", Module: "tools", Kind: "logic", Name: tx("Nur einmal", "Only once"), About: tx("Lässt nur das erste Mal durch, pro Flug.", "Passes on the first time only, per flight."), Fields: []Field{}},
	{Type: "limit", Module: "tools", Kind: "logic", Name: tx("Höchstens alle", "At most every"), About: tx("Hält zurück, was zu schnell hintereinander kommt.", "Holds back what comes too quickly."), Fields: []Field{
		{ID: "value", Type: "number", Name: tx("Mindestabstand", "Shortest interval"), Unit: "s", Min: .1, Max: 600, Default: 2.}}},
	{Type: "if", Module: "tools", Kind: "logic", Old: true, Name: tx("Nur wenn", "Only if"), About: tx("Lässt durch, wenn es stimmt. Neu geht das mit einem Filter auf der Verbindung.", "Passes on if true. A filter on the connection does the same."), Fields: []Field{
		{ID: "signal", Type: "signal", Name: tx("Messwert", "Value")},
		{ID: "op", Type: "choice", Name: tx("Vergleich", "Comparison"), Default: ">", Options: []Option{{">", tx("über", "above")}, {"<", tx("unter", "below")}}},
		{ID: "value", Type: "number", Name: tx("Grenze", "Limit"), Min: -100000, Max: 100000, Default: 10.}}},

	{Type: "set", Module: "math", Kind: "logic", Name: tx("Variable setzen", "Set variable"), About: tx("Rechnet eine Formel aus und merkt sich das Ergebnis.", "Calculates a formula and keeps the result."), Fields: []Field{
		name, {ID: "expr", Type: "formula", Name: tx("Wert", "Value"), Default: "round(height; 1)"}}},
	{Type: "count", Module: "math", Kind: "logic", Name: tx("Zähler", "Counter"), About: tx("Zählt mit, wie oft der Weg hier vorbeikommt.", "Counts how often the route passes here."), Fields: []Field{
		{ID: "name", Type: "name", Name: name.Name, Default: "n"}}},
	{Type: "aggregate", Module: "math", Kind: "logic", Name: tx("Zahlen auswerten", "Numeric aggregator"), About: tx("Fasst die letzten Sekunden einer Messung zu einer Zahl zusammen.", "Turns the last seconds of a measurement into one number."), Fields: []Field{
		{ID: "expr", Type: "formula", Name: tx("Wert", "Value"), Default: "height"},
		{ID: "mode", Type: "choice", Name: tx("Auswertung", "Function"), Default: "average", Options: []Option{{"average", tx("Mittelwert", "Average")}, {"min", tx("Kleinster", "Smallest")}, {"max", tx("Größter", "Largest")}, {"median", tx("Median", "Median")}, {"sum", tx("Summe", "Sum")},
			{"stdev", tx("Standardabweichung", "Standard deviation")}, {"slope", tx("Änderung pro Sekunde", "Change per second")}, {"count", tx("Anzahl Werte", "Number of values")}}},
		{ID: "value", Type: "number", Name: tx("Zeitraum", "Period"), Unit: "s", Min: .5, Max: 60, Default: 3.}, {ID: "name", Type: "name", Name: name.Name, Default: "mean"}}},

	{Type: "switch", Kind: "action", Name: tx("Ausgang schalten", "Switch output"), About: tx("Kamera, Licht, Versuch.", "Camera, light, experiment."), Fields: []Field{
		{ID: "output", Type: "output", Name: tx("Ausgang", "Output")},
		{ID: "mode", Type: "choice", Name: tx("Schalten", "Switch"), Default: "pulse", Options: []Option{{"on", tx("an", "on")}, {"off", tx("aus", "off")}, {"pulse", tx("kurz an", "on for")}, {"level", tx("auf einen Wert", "to a level")}}},
		{ID: "value", Type: "number", Name: tx("Dauer", "Duration"), Unit: "s", Min: .05, Max: 60, Default: .5, If: []string{"pulse"}},
		{ID: "expr", Type: "formula", Name: tx("Stellung von 0 bis 100", "Level from 0 to 100"), Unit: "%", Default: "50", If: []string{"level"}}}},
	{Type: "record", Module: "recorder", Kind: "action", Name: tx("Aufzeichnen", "Record"), About: tx("Alle Messwerte und Variablen, 10-mal pro Sekunde, als CSV-Datei.", "All values and variables, 10 times a second, as a CSV file."), Fields: []Field{
		{ID: "mode", Type: "choice", Name: tx("Aufzeichnung", "Recording"), Default: "start", Options: []Option{{"start", tx("starten", "start")}, {"stop", tx("beenden", "stop")}}}}},
	{Type: "message", Module: "centre", Kind: "action", Name: tx("Meldung senden", "Send message"), About: tx("Text mit Messwerten, zum Beispiel: {{round(height; 1)}} m", "Text with values, for example: {{round(height; 1)}} m"), Fields: []Field{
		{ID: "text", Type: "text", Name: tx("Text", "Text"), Default: ""}}},
}

func step(typ string) *Function {
	for i := range Steps {
		if Steps[i].Type == typ {
			return &Steps[i]
		}
	}
	return nil
}

// All is the whole catalogue for the page.
func All() map[string]any {
	return map[string]any{"modules": Modules, "functions": Steps, "values": Values, "math": Functions, "recipes": Recipes, "sensors": Sensors, "events": Origins, "order": flightOrder, "format": BlueprintFormat}
}
