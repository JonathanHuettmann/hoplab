// SPDX-License-Identifier: GPL-3.0-or-later

package main

import (
	"strings"
	"testing"
	"time"
)

func TestLogSensors(t *testing.T) {
	var file, show strings.Builder
	at := time.Date(2026, 12, 24, 18, 0, 0, 5e8, time.UTC)
	err := logSensors(strings.NewReader("4x.temp=1\n# sht4x at 0x44\r\nsht4x.temp=21.35\r\nsht4x_2.temp=-4\n=cmd()=1\n"), &file, &show, func() time.Time { return at })
	if err != nil || file.String() != "time,seconds,channel,value,unit\n2026-12-24T18:00:00.500Z,0.000,sht4x.temp,21.35,°C\n2026-12-24T18:00:00.500Z,0.000,sht4x_2.temp,-4,°C\n" {
		t.Errorf("%v %q", err, file.String())
	}
	if !strings.Contains(show.String(), "# sht4x at 0x44") {
		t.Errorf("%q", show.String())
	}
}

func TestFindBoard(t *testing.T) {
	for want, ports := range map[string][]string{
		"/dev/ttyACM0":         {"/dev/ttyS0", "/dev/ttyACM0", "/dev/ttyUSB0"},
		"/dev/cu.usbmodem1101": {"/dev/tty.usbmodem1101", "/dev/cu.usbmodem1101", "/dev/cu.Bluetooth-Incoming-Port"},
		"COM5":                 {"COM5"},
		"":                     {"/dev/ttyACM0", "/dev/ttyACM1"},
	} {
		if got := findBoard(ports); got != want {
			t.Errorf("%v: %q", ports, got)
		}
	}
}
