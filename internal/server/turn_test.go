// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"strings"
	"testing"
)

// Without a rocket, with propellers or faster than allowed no motor turns.
func TestMotorCheckRefuses(t *testing.T) {
	head := map[string]string{"X-HopLab": "1"}
	for body, want := range map[string]string{
		`{"motor":1,"throttle":5}`:              "propellers",
		`{"motor":5,"throttle":5,"safe":true}`:  "1 to 4",
		`{"motor":-1,"throttle":5,"safe":true}`: "1 to 4",
		`{"motor":1,"throttle":11,"safe":true}`: "not allowed",
		`{"motor":1,"throttle":0,"safe":true}`:  "not allowed",
		`{"motor":0,"throttle":5,"safe":true}`:  "connect the flight controller",
	} {
		if w := do(t, "POST", "/api/motors/start", body, head); w.Code != 409 || !strings.Contains(w.Body.String(), want) {
			t.Error(body, w.Code, w.Body)
		}
	}
	if w := do(t, "GET", "/api/motors", "", nil); w.Code != 200 || !strings.Contains(w.Body.String(), `"running":false`) {
		t.Error(w.Code, w.Body)
	}
	if w := do(t, "POST", "/api/motors/stop", `{}`, head); w.Code != 200 {
		t.Error(w.Code, w.Body)
	}
}
