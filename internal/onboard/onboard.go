// SPDX-License-Identifier: GPL-3.0-or-later

// Package onboard holds the scripts and settings that run on the flight controller.
package onboard

import (
	_ "embed"
	"errors"
	"fmt"
	"regexp"
	"slices"
	"strings"
)

//go:embed flight.lua
var flight string

//go:embed hover.lua
var hover string

// Lamp is the program for the lamp test of the igniter circuit.
//
//go:embed lamp.lua
var Lamp string

//go:embed selftest.lua
var selftest string

//go:embed height.lua
var height string

//go:embed hybrid.lua
var hybrid string

//go:embed high.lua
var high string

//go:embed flight.parm
var Params string

// CopterParams are ArduPilot's defaults for simulated copters (GPL-3.0, tag Copter-4.7.3).
//
//go:embed copter.parm
var CopterParams string

// ParamInfo explains the settings of the flight controller. It is packed JSON, see params/make.py.
//
//go:embed params/params.json.gz
var ParamInfo []byte

// Phases in the order of their HOP_PHASE number.
var Phases = []string{"BOOT", "READY", "SPOOL", "BOOST", "COAST", "FALL", "BRAKE", "LAND", "DONE", "HOLD", "EMERGENCY", "BLIND", "GAP", "BOOST2", "UNFOLD", "RELEASE", "FLIP", "HOVER"}

func IsPhase(s string) bool { return slices.Contains(Phases, s) }

// FlightScript returns the flight script with the given HOP_ values as defaults.
func FlightScript(values map[string]float64) (string, error) { return fill(tested(flight), values) }

// HoverScript is the script for hovering on a tether.
func HoverScript(values map[string]float64) (string, error) { return fill(tested(hover), values) }

// tested puts the self-test and the second opinion on the height into a script.
func tested(s string) string {
	return strings.Replace(strings.Replace(s, "-- SELFTEST\n", selftest, 1), "-- HEIGHT\n", height, 1)
}

// HighScript is the script of the kilometre rocket.
func HighScript(values map[string]float64) (string, error) { return fill(tested(high), values) }

// HybridScript is the script of the experiment with a throttled engine. The curve holds valve positions and thrust in N.
func HybridScript(values map[string]float64, curve [][2]float64) (string, error) {
	t := "local MAP = {"
	for _, p := range curve {
		t += fmt.Sprintf("{%.3f, %.2f}, ", p[0], p[1])
	}
	const line = "local MAP = {{0, 0}, {1, 100}}"
	if strings.Count(hybrid, line) != 1 {
		return "", errors.New("no place for the valve curve")
	}
	return fill(tested(strings.Replace(hybrid, line, t+"}", 1)), values)
}

func fill(s string, values map[string]float64) (string, error) {
	for k, v := range values {
		re := regexp.MustCompile(`("` + regexp.QuoteMeta(k) + `", )[-\d.]+`)
		if len(re.FindAllString(s, -1)) != 1 {
			return "", fmt.Errorf("unknown value HOP_%s", k)
		}
		s = re.ReplaceAllString(s, fmt.Sprintf("${1}%g", v))
	}
	return s, nil
}
