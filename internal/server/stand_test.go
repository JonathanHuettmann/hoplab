// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/JonathanHuettmann/hoplab/internal/stand"
	"github.com/JonathanHuettmann/hoplab/parts"
)

func TestThrustStand(t *testing.T) {
	t.Setenv("XDG_CONFIG_HOME", t.TempDir())
	t.Setenv("HOME", t.TempDir())
	t.Setenv("AppData", t.TempDir())
	s := New(t.Context(), "test")
	if parts.Dir() == "" {
		t.Skip("no folder for settings")
	}
	os.MkdirAll(s.thrustDir(), 0o755)
	keep := func(id string, change func(r *ThrustRun)) {
		r := ThrustRun{Format: thrustFormat, ID: id, Started: time.Date(2027, 1, 9, 12, 0, 0, 0, time.UTC), Motor: 1, Drive: "drive-2207-5in", Cells: 4}
		for i, u := range stand.Steps {
			r.Rows = append(r.Rows, stand.Row{Throttle: u, Grams: float64(200 + 150*i), Volts: 16 - float64(i)/5, Amps: float64(3 + 4*i)})
		}
		if change != nil {
			change(&r)
		}
		b, _ := json.Marshal(r)
		os.WriteFile(filepath.Join(s.thrustDir(), id+".json"), b, 0o644)
	}
	keep("20270109-120000", nil)
	keep("20270109-121000", func(r *ThrustRun) {
		for i := range r.Rows {
			r.Rows[i].Grams += 20
		}
	})
	keep("20270109-122000", func(r *ThrustRun) { r.Ended = "the button was released" })
	keep("20270109-123000", func(r *ThrustRun) { r.Simulated = true })
	keep("20270109-124000", func(r *ThrustRun) { r.Cells = 6 })
	os.WriteFile(filepath.Join(s.thrustDir(), "other.json"), []byte("{}"), 0o644)
	if n := len(s.thrustRuns(false)); n != 5 {
		t.Fatal(n, "runs")
	}
	for want, ids := range map[string][]string{"at least one": nil, "not complete": {"20270109-122000"}, "simulated": {"20270109-120000", "20270109-123000"}, "different": {"20270109-120000", "20270109-124000"}} {
		if _, err := s.takeThrust(ids); err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("%v: %v", ids, err)
		}
	}
	p, err := s.takeThrust([]string{"20270109-120000", "20270109-121000"})
	if err != nil {
		t.Fatal(err)
	}
	list, problems := parts.Load(parts.Dir())
	got := parts.Find(list, parts.Drive, p.ID)
	if got == nil || len(problems) > 0 {
		t.Fatal("the measured drive is not in the list", problems)
	}
	rows := got.Drive.Tests[0].Rows
	if got.Drive.Estimate || len(got.Drive.Tests) != 1 || rows[len(rows)-1] != [4]float64{100, 1110, 14.8, 27} || got.Mass != 37.5 {
		t.Errorf("%+v", got.Drive)
	}

	// Without a rocket, without the list, and from another computer nothing turns
	d := &desk{id: "a"}
	if err := s.startThrust(d, 1, true); err == nil {
		t.Error("started without a flight controller")
	}
	if err := s.startThrust(d, 1, false); err == nil || !strings.Contains(err.Error(), "safety") {
		t.Error("started without the list for safety:", err)
	}
	x := &space{control: &desk{id: "b"}}
	if d.space = x; s.mayTurn(d) == nil {
		t.Error("another computer may turn the motor")
	}
	if x.control = nil; s.mayTurn(d) == nil {
		t.Error("anybody may turn the motor")
	}
	if x.control = d; s.mayTurn(d) != nil {
		t.Error("the computer that connected the flight controller may not turn the motor")
	}
}
