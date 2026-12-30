// SPDX-License-Identifier: GPL-3.0-or-later

package link

import (
	"cmp"
	"errors"
	"fmt"
	"math"
	"sync"
	"time"

	"github.com/bluenviron/gomavlib/v4/pkg/dialects/ardupilotmega"
	"github.com/bluenviron/gomavlib/v4/pkg/dialects/common"
	"github.com/bluenviron/gomavlib/v4/pkg/message"
)

// This file turns one motor, on the thrust stand or for the motor check without propellers. It is the only place in HopLab that can do so on a real flight controller.
//
// The flight controller gets each throttle for a short time only. If no new order arrives, because HopLab, the radio link or the
// computer has failed, it stops the motor by itself.

const (
	motorHold  = 700 * time.Millisecond // how long the flight controller runs on without a new order
	motorAgain = 150 * time.Millisecond // how often it gets one
)

// Motor is a motor test that is going on.
type Motor struct {
	l       *Link
	seq     float32 // position in the test order of ArduPilot
	low, up float64 // pulse length at 0 and 100 %

	mu       sync.Mutex
	throttle float64
	err      error
	stop     chan struct{}
	over     chan struct{}
	once     sync.Once
	running  bool
}

// order of the motors in the test of ArduPilot for our frame, a cross with motor 3 in front
var motorOrder = map[int]float32{1: 2, 2: 4, 3: 1, 4: 3}

// get asks for one setting. The caller holds busy.
func (l *Link) get(name string) (float64, error) {
	v := 0.
	err := l.ask(&ardupilotmega.MessageParamRequestRead{TargetSystem: l.target(), TargetComponent: 1, ParamId: name, ParamIndex: -1}, 4, 500*time.Millisecond, func(m message.Message) bool {
		p, ok := m.(*ardupilotmega.MessageParamValue)
		if ok = ok && p.ParamId == name; ok {
			v = num(p.ParamValue)
		}
		return ok
	})
	if err != nil {
		return 0, fmt.Errorf("%s: %w", name, err)
	}
	return v, nil
}

// Motor prepares the test of one motor. It does not turn before Throttle is called.
func (l *Link) Motor(n int) (*Motor, error) {
	seq, ok := motorOrder[n]
	if !ok {
		return nil, errors.New("motors have the numbers 1 to 4")
	}
	if err := l.Ready(); err != nil {
		return nil, err
	}
	if !l.setup.busy.TryLock() {
		return nil, ErrBusy
	}
	m := &Motor{l: l, seq: seq, low: 1000, up: 2000, stop: make(chan struct{}), over: make(chan struct{})}
	is := map[string]float64{}
	for _, name := range []string{"FRAME_CLASS", "FRAME_TYPE", "MOT_PWM_TYPE", "MOT_PWM_MIN", "MOT_PWM_MAX"} {
		v, err := l.get(name)
		if err != nil {
			l.setup.busy.Unlock()
			return nil, err
		}
		is[name] = v
	}
	digital := is["MOT_PWM_TYPE"] >= 4 && is["MOT_PWM_TYPE"] <= 7 // DShot always goes from 1000 to 2000
	if !digital {
		m.low, m.up = is["MOT_PWM_MIN"], is["MOT_PWM_MAX"]
	}
	switch {
	case is["FRAME_CLASS"] != 1 || is["FRAME_TYPE"] != 0:
		l.setup.busy.Unlock()
		return nil, errors.New("load the HopLab settings into the flight controller first: FRAME_CLASS 1 and FRAME_TYPE 0")
	case m.low < 900 || m.up > 2200 || m.up-m.low < 500:
		l.setup.busy.Unlock()
		return nil, errors.New("MOT_PWM_MIN and MOT_PWM_MAX of the flight controller do not make sense")
	}
	return m, nil
}

func (m *Motor) message(throttle float64, hold time.Duration) *ardupilotmega.MessageCommandLong {
	return &ardupilotmega.MessageCommandLong{TargetSystem: m.l.target(), TargetComponent: 1, Command: common.MAV_CMD_DO_MOTOR_TEST,
		Param1: m.seq, Param2: float32(common.MOTOR_TEST_THROTTLE_PWM), Param3: float32(math.Round(m.low + (m.up-m.low)*throttle/100)), Param4: float32(hold.Seconds()), Param5: 1}
}

// Start turns the motor at a throttle in % and keeps it there until Throttle changes it or Stop ends it.
func (m *Motor) Start(throttle float64) error {
	if err := m.l.Ready(); err != nil { // nobody else may have armed the motors
		m.Stop()
		return err
	}
	if err := m.Throttle(throttle); err != nil {
		m.Stop()
		return err
	}
	why := ""
	result := common.MAV_RESULT_FAILED
	err := m.l.ask(m.message(throttle, motorHold), 3, 300*time.Millisecond, func(x message.Message) bool {
		if t, ok := x.(*ardupilotmega.MessageStatustext); ok && len(t.Text) > 11 && t.Text[:11] == "Motor Test:" {
			why = t.Text[12:]
		}
		a, ok := x.(*ardupilotmega.MessageCommandAck)
		if ok = ok && a.Command == common.MAV_CMD_DO_MOTOR_TEST; ok {
			result = a.Result
		}
		return ok
	})
	if err == nil && result != common.MAV_RESULT_ACCEPTED {
		time.Sleep(100 * time.Millisecond) // the reason may come after the answer
		m.l.mu.Lock()
		reason := why
		m.l.mu.Unlock()
		err = errors.New(cmp.Or(reason, refused[result], "the flight controller refuses this"))
	}
	if err != nil {
		m.Stop()
		return err
	}
	m.running = true
	go m.run()
	return nil
}

func (m *Motor) run() {
	defer close(m.over)
	tick := time.NewTicker(motorAgain)
	defer tick.Stop()
	for {
		select {
		case <-m.stop:
			return
		case <-tick.C:
		}
		m.mu.Lock()
		t := m.throttle
		m.mu.Unlock()
		if err := m.l.send(m.message(t, motorHold)); err != nil {
			m.mu.Lock()
			m.err = err
			m.mu.Unlock()
			return
		}
	}
}

// Throttle changes the throttle in %.
func (m *Motor) Throttle(t float64) error {
	if !(t >= 0 && t <= 100) {
		return errors.New("throttle goes from 0 to 100 %")
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	m.throttle = t
	return m.err
}

// Stop ends the test. It repeats the order, because messages can get lost, and may be called more than once,
// but not while Start is still at work.
func (m *Motor) Stop() {
	m.once.Do(func() {
		close(m.stop)
		if m.running {
			<-m.over
		}
		defer m.l.setup.busy.Unlock()
		for range 4 { // each lets the test end by itself soon after
			m.l.send(m.message(0, 200*time.Millisecond))
			time.Sleep(30 * time.Millisecond)
		}
	})
}
