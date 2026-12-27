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
	"github.com/bluenviron/gomavlib/v4/pkg/frame"

	"github.com/JonathanHuettmann/hoplab/internal/onboard"
)

const launchKey = 4711

// State is what the rocket itself reports.
const rangeZ = .1 // m, height of the range sensor when standing

type State struct {
	Connected bool               `json:"connected"`
	Age       float64            `json:"age"`  // s since the last message, -1 before the first
	Loss      float64            `json:"loss"` // % of messages lost in the last seconds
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
	Throttle  float64            `json:"throttle"`         // %
	Values    map[string]float64 `json:"values"`           // payload
	Mode      int                `json:"mode"`             // flight mode, a number of ArduPilot
	Origin    *[2]float64        `json:"origin,omitempty"` // latitude and longitude where north and east are 0

	Echo  float64 `json:"echo"`  // s since the rocket last answered us, -1 never
	Delay float64 `json:"delay"` // s there and back
	Key   string  `json:"key"`   // whose commands the rocket obeys, see KeyNone
	Cable bool    `json:"cable"` // connected through a serial port
	Card  string  `json:"card"`  // recording on board: ok, bad or empty if the flight controller says nothing
	Blur  float64 `json:"blur"`  // m, how exact the GPS thinks it is, 0 if unknown
}

type Event struct {
	Time   float64 `json:"time"`
	Kind   string  `json:"kind"` // phase, payload, message, warning
	Text   string  `json:"text"`
	Height float64 `json:"height"`
	At     float64 `json:"at"` // s since the start of the recording
}

// Hooks get what arrives, each one if it is set.
type Hooks struct {
	Event func(Event)
	// Sample gets the state after every new attitude, with the clock of the rocket. Several can arrive at once.
	Sample func(State)
	// Frame gets every message. Ours tells whether it comes from the rocket, not from another ground station.
	Frame func(f frame.Frame, ours bool)
}

type Link struct {
	node *mav.Node
	real bool // a real rocket: messages can get lost and it can restart
	Hooks

	mu        sync.Mutex
	st        State
	last      time.Time // last message
	pose      time.Time // last attitude
	asked     time.Time // last request for messages
	turned    time.Time // last change of the phase
	ch        *mav.Channel
	sys, comp uint8
	seq       uint8
	counted   bool
	drift     float64 // m, how far the height of the flight controller is off, seen by the range sensor when landing
	ranged    bool
	placed    bool // north and east are known
	ardu      bool // ArduPilot, other flight controllers understand settings and commands differently
	setup     setup

	key        *frame.V2Key
	lastSigned time.Time
	relayed    time.Time // last status message of a radio
	knocks     [8]int64  // questions without an answer yet, ns
	knocked    int
	heard      time.Time // last answer to us
	ahead      uint64    // how far the clock of the rocket for signatures is ahead of ours
	stamp      uint64    // of the last message, the next one has to be later
	sent       uint8
	out        sync.Mutex // messages leave in the order of their stamps
	done       chan struct{}
	closing    sync.Once
}

// TCP connects to a simulator, Serial to a flight controller or radio.
func TCP(addr string, h Hooks) (*Link, error) {
	return open(&mav.EndpointTCPClient{Address: addr}, h, false, "")
}

// phrase is the secret our commands are signed with. Flight controllers without a key ignore the signature.
func Serial(device string, baud int, phrase string, h Hooks) (*Link, error) {
	l, err := open(&mav.EndpointSerial{Device: device, Baud: baud}, h, true, phrase)
	if err == nil {
		l.mu.Lock()
		l.st.Cable = true
		l.mu.Unlock()
	}
	return l, err
}

func open(e mav.Endpoint, h Hooks, real bool, phrase string) (*Link, error) {
	key := keyFor(phrase)
	n := &mav.Node{Endpoints: []mav.Endpoint{e}, Dialect: ardupilotmega.Dialect, OutVersion: mav.V2, OutSystemID: ground, OutKey: key, HeartbeatDisable: true}
	if err := n.Initialize(); err != nil {
		return nil, err
	}
	l := &Link{node: n, Hooks: h, real: real, key: key, done: make(chan struct{}), st: State{Values: map[string]float64{}}}
	go l.read()
	go l.beat()
	return l, nil
}

func (l *Link) Close() { l.closing.Do(func() { close(l.done); l.node.Close() }) }

func (l *Link) State() State {
	l.mu.Lock()
	defer l.mu.Unlock()
	s := l.st
	if s.Age = -1; !l.last.IsZero() {
		s.Age = time.Since(l.last).Seconds()
	}
	s.Connected = s.Age >= 0 && s.Age < 3
	if s.Echo = -1; !l.heard.IsZero() {
		s.Echo = time.Since(l.heard).Seconds()
	}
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
		l.take(f, time.Now())
	}
}

func (l *Link) take(f *mav.EventFrame, now time.Time) {
	e := l.handle(f, now)
	if l.Frame != nil {
		l.mu.Lock()
		ours := l.ch != nil && f.SystemID() == l.sys
		l.mu.Unlock()
		l.Frame(f.Frame, ours)
	}
	if e != nil && l.Event != nil {
		l.Event(*e)
	}
	if _, ok := f.Message().(*ardupilotmega.MessageAttitude); ok && l.Sample != nil {
		if s := l.State(); s.Age >= 0 {
			l.Sample(s)
		}
	}
}

// Replay runs recorded messages through the same steps as live ones. Call feed for each of them, in order.
func Replay(h Hooks) (feed func(f frame.Frame, at time.Time)) {
	l := &Link{Hooks: h, real: true, st: State{Values: map[string]float64{}}}
	ch := &mav.Channel{}
	return func(f frame.Frame, at time.Time) { l.take(&mav.EventFrame{Frame: f, Channel: ch}, at) }
}

func num(f float32) float64 {
	v := float64(f)
	if math.IsNaN(v) || math.IsInf(v, 0) {
		return 0
	}
	return v
}

func (l *Link) handle(f *mav.EventFrame, now time.Time) *Event {
	l.mu.Lock()
	defer l.mu.Unlock()
	s := &l.st
	// Other ground stations send heartbeats too, and ArduPilot passes them on
	if h, ok := f.Message().(*ardupilotmega.MessageHeartbeat); ok && h.Autopilot != ardupilotmega.MAV_AUTOPILOT_INVALID && h.Type != ardupilotmega.MAV_TYPE_GCS {
		if l.ch != f.Channel {
			l.ch, l.sys, l.comp, l.counted = f.Channel, f.SystemID(), f.ComponentID(), false
			l.asked = time.Time{}
		}
		// Ask again if the request got lost or the rocket restarted
		switch {
		case l.node == nil: // a recording
		case l.asked.IsZero() || l.real && now.Sub(l.pose) > 2*time.Second && now.Sub(l.asked) > 2*time.Second:
			l.asked = now
			go l.subscribe(l.ch, l.sys)
		case l.real:
			go l.askPhase(l.ch, l.sys)
		}
		if l.real && l.node != nil {
			go l.knock(l.ch, l.sys)
		}
	}
	if _, ok := f.Message().(*ardupilotmega.MessageRadioStatus); ok {
		l.relayed = now
	}
	// Radios send status messages of their own, sometimes under the number of the rocket
	if l.ch == nil || f.SystemID() != l.sys || f.ComponentID() != l.comp {
		return nil
	}
	l.last = now
	l.signed(f.Frame, now)
	l.count(f.Frame.GetSequenceNumber())
	l.hear(f.Message())
	switch m := f.Message().(type) {
	case *ardupilotmega.MessageHeartbeat:
		if m.Autopilot != ardupilotmega.MAV_AUTOPILOT_INVALID {
			s.Armed = m.BaseMode&ardupilotmega.MAV_MODE_FLAG_SAFETY_ARMED != 0
			s.Mode = int(m.CustomMode)
			l.ardu = m.Autopilot == ardupilotmega.MAV_AUTOPILOT_ARDUPILOTMEGA
		}
	case *ardupilotmega.MessageAttitude:
		l.pose = now
		if t := float64(m.TimeBootMs) / 1000; l.real && t < s.Time-1 { // the rocket restarted
			s.Phase = ""
		}
		s.Time, s.Roll, s.Pitch, s.Yaw = float64(m.TimeBootMs)/1000, num(m.Roll), num(m.Pitch), num(m.Yaw)
	case *ardupilotmega.MessageGlobalPositionInt:
		s.Height = float64(m.RelativeAlt)/1000 - l.drift
		if m.Vz > -math.MaxInt16 && m.Vz < math.MaxInt16 { // this message ends at 327 m/s
			s.Climb = -float64(m.Vz) / 100
		}
		if m.Lat != 0 && s.Fix >= 3 && l.placed {
			s.Origin = origin(float64(m.Lat)/1e7, float64(m.Lon)/1e7, s.North, s.East, s.Origin)
		}
	case *ardupilotmega.MessageDistanceSensor:
		if m.Orientation == ardupilotmega.MAV_SENSOR_ROTATION_PITCH_270 {
			l.ground(float64(m.CurrentDistance) / 100)
		}
	case *ardupilotmega.MessageLocalPositionNed:
		s.North, s.East, l.placed = num(m.X), num(m.Y), true
		if v := num(m.Vz); math.Abs(v) > 327 {
			s.Climb = -v
		}
	case *ardupilotmega.MessageVfrHud:
		s.Throttle = float64(m.Throttle)
	case *ardupilotmega.MessageSysStatus:
		s.Volts, s.Amps = float64(m.VoltageBattery)/1000, math.Max(0, float64(m.CurrentBattery)/100)
		const card = ardupilotmega.MAV_SYS_STATUS_LOGGING
		switch s.Card = ""; {
		case m.OnboardControlSensorsEnabled&card == 0:
		case m.OnboardControlSensorsHealth&card != 0:
			s.Card = "ok"
		default:
			s.Card = "bad"
		}
	case *ardupilotmega.MessageGpsRawInt:
		s.Sats, s.Fix = int(m.SatellitesVisible), int(m.FixType)
		s.Blur = float64(m.HAcc) / 1000
	case *ardupilotmega.MessageTimesync:
		l.echo(m, now)
	case *ardupilotmega.MessageNamedValueFloat:
		if len(s.Values) < 64 {
			s.Values[m.Name] = num(m.Value)
		}
	case *ardupilotmega.MessageParamValue:
		i := int(m.ParamValue)
		if m.ParamId != "HOP_PHASE" || i < 0 || i >= len(onboard.Phases) {
			break
		}
		if s.Phase == "" {
			s.Phase = onboard.Phases[i]
		} else if p := onboard.Phases[i]; l.real && p != s.Phase && now.Sub(l.turned) > 1500*time.Millisecond {
			// The announcement got lost
			s.Phase, l.turned = p, now
			return &Event{Time: s.Time, Height: s.Height, Kind: "phase", Text: p}
		}
	case *ardupilotmega.MessageStatustext:
		return l.text(m, now)
	}
	return nil
}

// origin is the place where north and east are 0. It stays the same as long as it fits.
func origin(lat, lon, north, east float64, old *[2]float64) *[2]float64 {
	const degree = 111319.49 // m
	o := [2]float64{lat - north/degree, lon - east/(degree*math.Cos(lat*math.Pi/180))}
	if old != nil && math.Hypot(o[0]-old[0], o[1]-old[1]) < 1e-4 {
		return old
	}
	return &o
}

// ground corrects the height near the ground. A long flight leaves it a metre or two off, the range sensor knows better.
func (l *Link) ground(r float64) {
	s := &l.st
	up := math.Cos(s.Roll) * math.Cos(s.Pitch)
	switch s.Phase {
	case "BRAKE", "LAND", "DONE":
	default:
		if s.Phase != "" && s.Height < 1 { // on the pad again
			l.drift, l.ranged = 0, false
		}
		return
	}
	h := r*up - rangeZ
	if up < .85 || r > 7 {
		return
	}
	if h > 1 && math.Abs(h-s.Height) < 4 {
		l.ranged = true // a stuck sensor never shows this
	}
	if l.ranged {
		step := (s.Height - h) * .3
		l.drift += step
		s.Height -= step
	}
}

func (l *Link) text(m *ardupilotmega.MessageStatustext, now time.Time) *Event {
	s := &l.st
	e := &Event{Time: s.Time, Height: s.Height}
	switch {
	case strings.HasPrefix(m.Text, "HOP "):
		w := strings.TrimPrefix(m.Text, "HOP ")
		for _, p := range onboard.Phases {
			if w == p {
				s.Phase, l.turned = p, now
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

// rates are the messages HopLab asks for, by number, and how often it wants them. Together they take about 5 kB/s.
var rates = map[uint32]float32{
	30: 25, 32: 25, 33: 25, // attitude and position
	132: 10, 74: 5, 1: 4, 24: 2, // range sensor, throttle, health and battery, GPS
	36: 5, 27: 5, 29: 2, // outputs, acceleration and turning, air pressure
	193: 2, 241: 2, 147: 1, 11030: 2, 125: 1, 242: .2, // position estimate, vibration, battery cells, motor controllers, supply, home
}

// subscribe asks for the messages the control centre shows.
func (l *Link) subscribe(ch *mav.Channel, sys uint8) {
	for id, hz := range rates {
		l.write(ch, &ardupilotmega.MessageCommandLong{TargetSystem: sys, TargetComponent: 1,
			Command: common.MAV_CMD(ardupilotmega.MAV_CMD_SET_MESSAGE_INTERVAL), Param1: float32(id), Param2: 1e6 / hz})
	}
	l.askPhase(ch, sys)
}

// count estimates the share of lost messages from their numbers, over roughly the last 200 messages.
func (l *Link) count(seq uint8) {
	gap := seq - l.seq - 1
	l.seq = seq
	if !l.counted {
		l.counted, l.st.Loss = true, 0
		return
	}
	for range gap {
		l.st.Loss += (100 - l.st.Loss) / 200
	}
	l.st.Loss -= l.st.Loss / 200
}

// askPhase reads the flight phase, which may have been announced before we connected or got lost.
func (l *Link) askPhase(ch *mav.Channel, sys uint8) {
	l.write(ch, &ardupilotmega.MessageParamRequestRead{TargetSystem: sys, TargetComponent: 1, ParamId: "HOP_PHASE", ParamIndex: -1})
}

func (l *Link) command(p1 float32) error {
	l.mu.Lock()
	ch, sys := l.ch, l.sys
	l.mu.Unlock()
	if ch == nil {
		return errors.New("not connected")
	}
	return l.write(ch, &ardupilotmega.MessageCommandLong{TargetSystem: sys, TargetComponent: 1,
		Command: common.MAV_CMD(ardupilotmega.MAV_CMD_USER_1), Param1: p1, Param2: launchKey})
}

func (l *Link) Launch() error { return l.command(1) }
func (l *Link) Abort() error  { return l.command(2) }

// Cable is a TCP connection that stands for the USB cable of a flight controller, for tests with the simulator.
func Cable(addr, phrase string, h Hooks) (*Link, error) {
	l, err := open(&mav.EndpointTCPClient{Address: addr}, h, true, phrase)
	if err == nil {
		l.mu.Lock()
		l.st.Cable = true
		l.mu.Unlock()
	}
	return l, err
}
