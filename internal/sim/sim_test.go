package sim

import (
	"context"
	"math"
	"os"
	"testing"
	"time"

	"github.com/mainlydesign/hoplab/internal/onboard"
	"github.com/mainlydesign/hoplab/internal/rocket"
	"github.com/mainlydesign/hoplab/parts"
)

func base() Case {
	c := rocket.Config{Motor: "d9", Count: 1, Fins: true, Assist: 1.3}
	list, _ := parts.Load("")
	m, _ := parts.Motor(list, "d9")
	return NewCase(c, rocket.Compute(c, &m, []rocket.Load{{Mass: 100, Height: 85}}))
}

// Standing on its legs the model must stay where it is.
func TestStandsStill(t *testing.T) {
	b := newBody(base())
	var pwm [16]uint16
	for range 5000 {
		b.step(&pwm, 1./1200)
	}
	if h := b.height(); h > 0 || h < -.01 || b.tilt() > .1 || math.Abs(b.v[2]) > .001 {
		t.Errorf("height %v, tilt %v, v %v", h, b.tilt(), b.v)
	}
}

func TestFreeFall(t *testing.T) {
	b := newBody(base())
	b.p[2] -= 50
	var pwm [16]uint16
	for range 1200 {
		b.step(&pwm, 1./1200)
	}
	if v := b.v[2]; v < 9 || v > rocket.G {
		t.Errorf("speed after 1 s: %v", v)
	}
}

func TestFlightScript(t *testing.T) {
	if _, err := onboard.FlightScript(map[string]float64{"ASSIST": 1.5, "AUTO": 1}); err != nil {
		t.Error(err)
	}
	if _, err := onboard.FlightScript(map[string]float64{"NOPE": 1}); err == nil {
		t.Error("unknown value accepted")
	}
}

// Flies in ArduPilot. Needs the simulator, so only with HOPLAB_FLY=1.
func TestFly(t *testing.T) {
	if os.Getenv("HOPLAB_FLY") == "" {
		t.Skip("set HOPLAB_FLY=1 to fly in the simulator")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
	defer cancel()
	jobs := []Job{{&Flight{Case: base().Vary(1, 4)}, nil}, {&Flight{Case: base().Vary(2, 4)}, nil}}
	for i := range Faults {
		if f := &Faults[i]; f.ID != "one-dud" {
			c := base().Vary(uint64(10+i), 3)
			if f.Change != nil {
				f.Change(&c)
			}
			jobs = append(jobs, Job{&Flight{Case: c, Scripts: f.Script}, f})
		}
	}
	RunAll(ctx, jobs, 0, func(i int, r Result) {
		if !jobs[i].Fault.Passed(r) {
			t.Errorf("job %d: %+v", i, r)
		}
	})
}

// Two series at the same time must not share ports.
func TestReserve(t *testing.T) {
	var a, b Flight
	if a.Reserve() != nil || b.Reserve() != nil {
		t.Fatal("no free ports")
	}
	defer a.conn.Close()
	defer b.conn.Close()
	if a.TelemetryPort() == b.TelemetryPort() {
		t.Error("both flights use the same ports")
	}
}
