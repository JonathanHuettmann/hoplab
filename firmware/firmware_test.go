// SPDX-License-Identifier: GPL-3.0-or-later

package firmware

import (
	"crypto/sha256"
	"fmt"
	"os"
	"strings"
	"testing"
)

// The finished files have to be made from the source next to them.
func TestCurrent(t *testing.T) {
	h := sha256.New()
	for _, f := range []string{"sensor-board/sensor-board.ino", "sensor-board/pins.h", "sensor-board/sensors.h", "sensor-board/sensors.cpp", "libraries.txt"} {
		data, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		h.Write([]byte(strings.ReplaceAll(string(data), "\r\n", "\n")))
	}
	want, err := os.ReadFile("source.sha256")
	if err != nil || strings.TrimSpace(string(want)) != fmt.Sprintf("%x", h.Sum(nil)) {
		t.Error("the program of the sensor board has changed: run firmware/build.sh")
	}
}
