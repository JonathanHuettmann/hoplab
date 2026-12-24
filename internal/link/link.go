// SPDX-License-Identifier: GPL-3.0-or-later

// Package link talks MAVLink to a rocket, simulated or real.
package link

import (
	"errors"
	"math"
	"strings"
	"sync"
	"time"

	mav "github.com/bluenviron/gomavlib/v4"
	"github.com/bluenviron/gomavlib/v4/pkg/dialects/ardupilotmega"
	"github.com/bluenviron/gomavlib/v4/pkg/dialects/common"

	"github.com/mainlydesign/raketenbausatz/hoplab/internal/onboard"
)

const launchKey = 4711

// State is what the rocket itself reports.
type State struct {
	Connected bool               `json:"connected"`
	Time      float64            `json:"time"` // s since boot
	Phase     string             `json:"phase"`
	Armed     bool               `json:"armed"`
	Height    float64            `json:"height"`
	Climb     float64            `json:"climb"`
	North     float64            `json:"north"`
	East      float64            `json:"east"`
	Roll      float64            `json:"roll"` // rad
	Pitch     float64            `json:"pitch"`
	Yaw       float64            `json:"yaw"`
	Volts     float64            `json:"volts"`
	Amps      float64            `json:"amps"`
	Sats      int                `json:"sats"`
	Fix       int                `json:"fix"`
	Throttle  float64            `json:"throttle"` // %
	Values    map[string]float64 `json:"values"`   // payload
}

type Event struct {
	Time   float64 `json:"time"`
	Kind   string  `json:"kind"` // phase, payload, message, warning
	Text   string  `json:"text"`
	Height float64 `json:"height"`
}

type Link struct {
	node  *mav.Node
	mu    sync.Mutex
	st    State
	last  time.Time
	ch    *mav.Channel
	sys   uint8
	event func(Event)
}

// TCP connects to a simulator, Serial to a flight controller or radio.
func TCP(addr string, event func(Event)) (*Link, error) {
	return open(&mav.EndpointTCPClient{Address: addr}, event)
}

func Serial(device string, baud int, event func(Event)) (*Link, error) {
	return open(&mav.EndpointSerial{Device: device, Baud: baud}, event)
}

func open(e mav.Endpoint, event func(Event)) (*Link, error) {
	n := &mav.Node{Endpoints: []mav.Endpoint{e}, Dialect: ardupilotmega.Dialect, OutVersion: mav.V2, OutSystemID: 255, HeartbeatPeriod: time.Second}
	if err := n.Initialize(); err != nil {
		return nil, err
	}
	l := &Link{node: n, event: event, st: State{Values: map[string]float64{}}}
	go l.read()
	return l, nil
}

func (l *Link) Close() { l.node.Close() }

func (l *Link) State() State {
	l.mu.Lock()
	defer l.mu.Unlock()
	s := l.st
	s.Connected = time.Since(l.last) < 3*time.Second
	s.Values = make(map[string]float64, len(l.st.Values))
	for k, v := range l.st.Values {
		s.Values[k] = v
	}
	return s
}

func (l *Link) read() {
	for ev := range l.node.Events() {
		f, ok := ev.(*mav.EventFrame)
		if !ok {
			continue
		}
		if e := l.handle(f); e != nil {
			l.event(*e)
		}
	}
}

func num(f float32) float64 {
	v := float64(f)
	if math.IsNaN(v) || math.IsInf(v, 0) {
		return 0
	}
	return v
}

func (l *Link) handle(f *mav.EventFrame) *Event {
	l.mu.Lock()
	defer l.mu.Unlock()
	s := &l.st
	if h, ok := f.Message().(*ardupilotmega.MessageHeartbeat); ok && h.Autopilot != ardupilotmega.MAV_AUTOPILOT_INVALID && l.ch != f.Channel {
		l.ch, l.sys = f.Channel, f.SystemID()
		go l.subscribe(l.ch, l.sys)
	}
	if l.ch == nil || f.SystemID() != l.sys {
		return nil
	}
	l.last = time.Now()
	switch m := f.Message().(type) {
	case *ardupilotmega.MessageHeartbeat:
		if m.Autopilot != ardupilotmega.MAV_AUTOPILOT_INVALID {
			s.Armed = m.BaseMode&ardupilotmega.MAV_MODE_FLAG_SAFETY_ARMED != 0
		}
	case *ardupilotmega.MessageAttitude:
		s.Time, s.Roll, s.Pitch, s.Yaw = float64(m.TimeBootMs)/1000, num(m.Roll), num(m.Pitch), num(m.Yaw)
	case *ardupilotmega.MessageGlobalPositionInt:
		s.Height, s.Climb = float64(m.RelativeAlt)/1000, -float64(m.Vz)/100
	case *ardupilotmega.MessageLocalPositionNed:
		s.North, s.East = num(m.X), num(m.Y)
	case *ardupilotmega.MessageVfrHud:
		s.Throttle = float64(m.Throttle)
	case *ardupilotmega.MessageSysStatus:
		s.Volts, s.Amps = float64(m.VoltageBattery)/1000, math.Max(0, float64(m.CurrentBattery)/100)
	case *ardupilotmega.MessageGpsRawInt:
		s.Sats, s.Fix = int(m.SatellitesVisible), int(m.FixType)
	case *ardupilotmega.MessageNamedValueFloat:
		if len(s.Values) < 64 {
			s.Values[m.Name] = num(m.Value)
		}
	case *ardupilotmega.MessageParamValue:
		if i := int(m.ParamValue); m.ParamId == "HOP_PHASE" && s.Phase == "" && i >= 0 && i < len(onboard.Phases) {
			s.Phase = onboard.Phases[i]
		}
	case *ardupilotmega.MessageStatustext:
		return l.text(m)
	}
	return nil
}

func (l *Link) text(m *ardupilotmega.MessageStatustext) *Event {
	s := &l.st
	e := &Event{Time: s.Time, Height: s.Height}
	switch {
	case strings.HasPrefix(m.Text, "HOP "):
		w := strings.TrimPrefix(m.Text, "HOP ")
		for _, p := range onboard.Phases {
			if w == p {
				s.Phase = p
				e.Kind, e.Text = "phase", p
				return e
			}
		}
		e.Kind, e.Text = "warning", w
		if m.Severity >= ardupilotmega.MAV_SEVERITY_NOTICE {
			e.Kind = "message"
		}
	case strings.HasPrefix(m.Text, "PL> "):
		e.Kind, e.Text = "message", strings.TrimPrefix(m.Text, "PL> ")
	case strings.HasPrefix(m.Text, "PL "):
		e.Kind, e.Text = "payload", strings.TrimPrefix(m.Text, "PL ")
	case strings.HasPrefix(m.Text, "PreArm: Need Position") && (s.Phase == "" || s.Phase == "BOOT"):
		return nil // normal while starting up
	case strings.HasPrefix(m.Text, "Lua:"), m.Severity <= ardupilotmega.MAV_SEVERITY_ERROR:
		e.Kind, e.Text = "warning", m.Text
	default:
		return nil
	}
	return e
}

// subscribe asks for the messages the control centre shows.
func (l *Link) subscribe(ch *mav.Channel, sys uint8) {
	for id, hz := range map[uint32]float32{30: 25, 33: 25, 32: 10, 74: 5, 1: 4, 24: 2} {
		l.node.WriteMessageTo(ch, &ardupilotmega.MessageCommandLong{TargetSystem: sys, TargetComponent: 1,
			Command: common.MAV_CMD(ardupilotmega.MAV_CMD_SET_MESSAGE_INTERVAL), Param1: float32(id), Param2: 1e6 / hz})
	}
	// The phase may have been announced before we connected
	l.node.WriteMessageTo(ch, &ardupilotmega.MessageParamRequestRead{TargetSystem: sys, TargetComponent: 1, ParamId: "HOP_PHASE", ParamIndex: -1})
}

func (l *Link) command(p1 float32) error {
	l.mu.Lock()
	ch, sys := l.ch, l.sys
	l.mu.Unlock()
	if ch == nil {
		return errors.New("not connected")
	}
	return l.node.WriteMessageTo(ch, &ardupilotmega.MessageCommandLong{TargetSystem: sys, TargetComponent: 1,
		Command: common.MAV_CMD(ardupilotmega.MAV_CMD_USER_1), Param1: p1, Param2: launchKey})
}

func (l *Link) Launch() error { return l.command(1) }
func (l *Link) Abort() error  { return l.command(2) }
