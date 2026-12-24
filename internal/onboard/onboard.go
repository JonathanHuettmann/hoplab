// SPDX-License-Identifier: GPL-3.0-or-later

// Package onboard holds the scripts and settings that run on the flight controller.
package onboard

import (
	_ "embed"
	"fmt"
	"regexp"
)

//go:embed flight.lua
var flight string

//go:embed flight.parm
var Params string

// CopterParams are ArduPilot's defaults for simulated copters (GPL-3.0, tag Copter-4.7.3).
//
//go:embed copter.parm
var CopterParams string

// Phases in the order of their HOP_PHASE number.
var Phases = []string{"BOOT", "READY", "SPOOL", "BOOST", "COAST", "FALL", "BRAKE", "LAND", "DONE", "HOLD", "EMERGENCY", "BLIND", "GAP", "BOOST2"}

// FlightScript returns the flight script with the given HOP_ values as defaults.
func FlightScript(values map[string]float64) (string, error) {
	s := flight
	for k, v := range values {
		re := regexp.MustCompile(`("` + regexp.QuoteMeta(k) + `", )[-\d.]+`)
		if len(re.FindAllString(s, -1)) != 1 {
			return "", fmt.Errorf("unknown value HOP_%s", k)
		}
		s = re.ReplaceAllString(s, fmt.Sprintf("${1}%g", v))
	}
	return s, nil
}
