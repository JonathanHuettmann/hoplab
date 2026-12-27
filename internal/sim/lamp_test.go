// SPDX-License-Identifier: GPL-3.0-or-later

package sim

import (
	"os"
	"strings"
	"testing"
	"time"

	"github.com/JonathanHuettmann/hoplab/internal/onboard"
)

// The lamp program can do nothing but switch one output, and that only in the simulator.
func TestLampProgram(t *testing.T) {
	for _, bad := range []string{"arming:arm", "set_target", "set_mode", "run_aux", "FN_CHUTE", "FN_SECOND"} {
		if strings.Contains(onboard.Lamp, bad) {
			t.Error("the lamp program contains", bad)
		}
	}
	if strings.Count(onboard.Lamp, "set_output_pwm") != 1 || !strings.Contains(onboard.Lamp, "if not IS_SIM then") {
		t.Error("the lock for real hardware is gone")
	}
}

func TestLamp(t *testing.T) {
	if os.Getenv("HOPLAB_FLY") == "" {
		t.Skip("set HOPLAB_FLY=1 to test with the simulator")
	}
	for _, c := range []struct {
		fault, verdict string
		bad            []string
	}{
		{"", "passed", nil},
		{"relay-stuck", "failed", []string{"combinations", "stop", "restart", "midway", "usb", "settings"}},
		{"box-bridged", "failed", []string{"combinations"}},
		{"plug-bridged", "failed", []string{"combinations"}},
		{"wire-off", "failed", []string{"combinations"}},
	} {
		t.Run("fault "+c.fault, func(t *testing.T) {
			t.Parallel()
			l, err := NewLamp(t.Context())
			if err != nil {
				t.Fatal(err)
			}
			defer l.Close()
			if err := l.Set(Contacts{}, c.fault); err != nil {
				t.Fatal(err)
			}
			begin := time.Now()
			if err := l.Test(t.Context()); err != nil {
				t.Fatal(err, l.Status().Checks)
			}
			s := l.Status()
			t.Log(time.Since(begin).Round(time.Second), s.Verdict, s.Checks)
			if s.Verdict != c.verdict {
				t.Error("verdict", s.Verdict)
			}
			for _, x := range s.Checks {
				want := false
				for _, b := range c.bad {
					want = want || b == x.ID
				}
				if x.Done != x.Total || (x.Bad > 0) != want {
					t.Errorf("%+v", x)
				}
			}
			if s.Contacts != (Contacts{}) {
				t.Error("contacts stay closed after the test")
			}
		})
	}
}
