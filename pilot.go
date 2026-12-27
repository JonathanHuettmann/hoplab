// SPDX-License-Identifier: GPL-3.0-or-later

//go:build pilot

package main

import (
	"github.com/JonathanHuettmann/hoplab/internal/pilot"
	"github.com/JonathanHuettmann/hoplab/internal/sim"
)

// go run -tags pilot . sim -n 20 flies like the test drive on the website, without ArduPilot.
func init() { sim.Pilot = pilot.Run }
