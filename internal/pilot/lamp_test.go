// SPDX-License-Identifier: GPL-3.0-or-later

package pilot

import (
	"testing"

	"github.com/JonathanHuettmann/hoplab/internal/sim"
)

// The lamp test of the igniter circuit also works in the test drive.
func TestLamp(t *testing.T) {
	sim.Pilot = Run
	for fault, verdict := range map[string]string{"": "passed", "relay-stuck": "failed"} {
		t.Run("fault "+fault, func(t *testing.T) {
			t.Parallel()
			l, err := sim.NewLamp(t.Context())
			if err != nil {
				t.Fatal(err)
			}
			defer l.Close()
			if err := l.Set(sim.Contacts{}, fault); err != nil {
				t.Fatal(err)
			}
			if err := l.Test(t.Context()); err != nil {
				t.Fatal(err, l.Status().Checks)
			}
			if s := l.Status(); s.Verdict != verdict {
				t.Error(s.Verdict, s.Checks)
			}
		})
	}
}
