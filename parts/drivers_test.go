// SPDX-License-Identifier: GPL-3.0-or-later

package parts

import (
	"fmt"
	"os"
	"regexp"
	"slices"
	"strings"
	"testing"
)

// The table in Go and the one in the program of the sensor board have to be the same, and so do the names of the values.
func TestDrivers(t *testing.T) {
	data, err := os.ReadFile("../firmware/sensor-board/sensors.cpp")
	if err != nil {
		t.Fatal(err)
	}
	seen := 0
	for _, m := range regexp.MustCompile(`(?m)^  \{"(\w+)", \{([^}]*)\}, `).FindAllStringSubmatch(string(data), -1) {
		seen++
		var have []string
		for _, a := range Drivers[m[1]].Addresses {
			have = append(have, fmt.Sprintf("0x%02X", a))
		}
		if _, ok := Drivers[m[1]]; !ok || strings.Join(have, ", ") != m[2] {
			t.Errorf("%s: %v here, %s in the program", m[1], have, m[2])
		}
	}
	if seen != len(Drivers) {
		t.Errorf("%d drivers here, %d in the program", len(Drivers), seen)
	}
	var sent []string
	for _, m := range regexp.MustCompile(`send\("(\w+)"`).FindAllStringSubmatch(string(data), -1) {
		sent = append(sent, m[1])
	}
	list, _ := Load("")
	n := 0
	for _, p := range list {
		if p.Driver == "" {
			continue
		}
		n++
		for _, s := range p.Signals {
			if !slices.Contains(sent, s.ID) {
				t.Errorf("%s: the sensor board never sends %s", p.ID, s.ID)
			}
		}
	}
	if n < 50 {
		t.Errorf("only %d parts with a driver", n)
	}
}
