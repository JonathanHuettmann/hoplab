// SPDX-License-Identifier: GPL-3.0-or-later

package pilot

import (
	"encoding/binary"
	"math"
	"sync"

	mav "github.com/bluenviron/gomavlib/v4"
	"github.com/bluenviron/gomavlib/v4/pkg/dialects/ardupilotmega"
	"github.com/bluenviron/gomavlib/v4/pkg/dialects/common"
	"github.com/bluenviron/gomavlib/v4/pkg/message"
)

// telemetry answers a ground station the way ArduPilot does, for the messages HopLab uses.
type telemetry struct {
	p     *pilot
	node  *mav.Node
	mu    sync.Mutex
	inbox []message.Message
	every map[uint32]float64 // s between two messages of a kind
	due   map[uint32]float64
	list  int // parameters still to send, counted from the end
}

func listen(p *pilot, address string) (*telemetry, error) {
	t := &telemetry{p: p, every: map[uint32]float64{0: 1}, due: map[uint32]float64{}}
	t.node = &mav.Node{Endpoints: []mav.Endpoint{&mav.EndpointTCPServer{Address: address}}, Dialect: ardupilotmega.Dialect, OutVersion: mav.V2, OutSystemID: 1, HeartbeatDisable: true}
	if err := t.node.Initialize(); err != nil {
		return nil, err
	}
	go func() {
		for e := range t.node.Events() {
			if f, ok := e.(*mav.EventFrame); ok {
				t.mu.Lock()
				t.inbox = append(t.inbox, f.Message())
				t.mu.Unlock()
			}
		}
	}()
	return t, nil
}

func (t *telemetry) write(m message.Message) { t.node.WriteMessageAll(m) }

func (t *telemetry) text(severity int, text string) {
	if len(text) > 50 {
		text = text[:50]
	}
	t.write(&ardupilotmega.MessageStatustext{Severity: ardupilotmega.MAV_SEVERITY(severity), Text: text})
}

func (t *telemetry) value(name string, v float64) {
	t.write(&ardupilotmega.MessageNamedValueFloat{TimeBootMs: t.now(), Name: name, Value: float32(v)})
}

func (t *telemetry) now() uint32 { return uint32(t.p.s.Time * 1000) }

func (t *telemetry) setting(i int) {
	n := t.p.order[i]
	t.write(&ardupilotmega.MessageParamValue{ParamId: n, ParamValue: float32(t.p.params[n]), ParamType: ardupilotmega.MAV_PARAM_TYPE_REAL32, ParamCount: uint16(len(t.p.order)), ParamIndex: uint16(i)})
}

// send answers what has arrived and sends what is due.
func (t *telemetry) send(now float64) {
	t.mu.Lock()
	in := t.inbox
	t.inbox = nil
	t.mu.Unlock()
	for _, m := range in {
		t.answer(m)
	}
	if t.list > 0 {
		t.setting(len(t.p.order) - t.list)
		t.list--
	}
	for id, dt := range t.every {
		if now >= t.due[id] {
			t.due[id] = math.Max(t.due[id]+dt, now)
			if m := t.message(id); m != nil {
				t.write(m)
			}
		}
	}
}

func (t *telemetry) answer(m message.Message) {
	p := t.p
	switch m := m.(type) {
	case *ardupilotmega.MessageCommandLong:
		result := common.MAV_RESULT_ACCEPTED
		switch uint32(m.Command) {
		case uint32(ardupilotmega.MAV_CMD_SET_MESSAGE_INTERVAL):
			if id := uint32(m.Param1); m.Param2 > 0 {
				t.every[id] = float64(m.Param2) / 1e6
			} else {
				delete(t.every, id)
			}
		case uint32(ardupilotmega.MAV_CMD_USER_1):
			b := make([]byte, 12+30)
			b[9] = 76 // number of this message
			for i, v := range []float32{m.Param1, m.Param2, m.Param3, m.Param4, m.Param5, m.Param6, m.Param7} {
				binary.LittleEndian.PutUint32(b[12+4*i:], math.Float32bits(v))
			}
			binary.LittleEndian.PutUint16(b[40:], uint16(m.Command))
			for _, l := range p.progs {
				if len(l.box) < 10 {
					l.box = append(l.box, string(b))
				}
			}
			return
		default:
			result = common.MAV_RESULT_UNSUPPORTED
		}
		t.write(&ardupilotmega.MessageCommandAck{Command: m.Command, Result: result})
	case *ardupilotmega.MessageParamRequestList:
		t.list = len(p.order)
	case *ardupilotmega.MessageParamRequestRead:
		for i, n := range p.order {
			if n == m.ParamId || m.ParamId == "" && i == int(m.ParamIndex) {
				t.setting(i)
				break
			}
		}
	case *ardupilotmega.MessageParamSet:
		for i, n := range p.order {
			if n == m.ParamId {
				p.params[n] = float64(m.ParamValue)
				t.setting(i)
				break
			}
		}
	case *ardupilotmega.MessageLogRequestList:
		t.write(&ardupilotmega.MessageLogEntry{})
	}
}

func (t *telemetry) message(id uint32) message.Message {
	p, s := t.p, &t.p.s
	const lat, lon, high = 51., 7.4, 200. // the same place as with ArduPilot
	const degree = 111319.49
	roll, pitch, yaw := p.angles()
	h := p.height()
	switch id {
	case 0:
		m := &ardupilotmega.MessageHeartbeat{Type: ardupilotmega.MAV_TYPE_QUADROTOR, Autopilot: ardupilotmega.MAV_AUTOPILOT_ARDUPILOTMEGA, BaseMode: ardupilotmega.MAV_MODE_FLAG_CUSTOM_MODE_ENABLED, CustomMode: uint32(p.mode), SystemStatus: ardupilotmega.MAV_STATE_ACTIVE}
		if p.armed {
			m.BaseMode |= ardupilotmega.MAV_MODE_FLAG_SAFETY_ARMED
		}
		return m
	case 1:
		const all = 0x1 | 0x2 | 0x4 | 0x8 | 0x20 | 0x100
		return &ardupilotmega.MessageSysStatus{OnboardControlSensorsPresent: all, OnboardControlSensorsEnabled: all, OnboardControlSensorsHealth: all,
			VoltageBattery: uint16(s.Battery.Voltage * 1000), CurrentBattery: int16(s.Battery.Current * 100), BatteryRemaining: -1}
	case 24:
		m := &ardupilotmega.MessageGpsRawInt{TimeUsec: uint64(s.Time * 1e6), FixType: 1, Lat: int32((lat + s.Position[0]/degree) * 1e7), Lon: int32((lon + s.Position[1]/degree/math.Cos(lat*math.Pi/180)) * 1e7),
			Alt: int32((high - s.Position[2]) * 1000), Eph: 80, Epv: 120, Vel: uint16(100 * math.Hypot(s.Velocity[0], s.Velocity[1]))}
		if p.fix() {
			m.FixType, m.SatellitesVisible = 6, 14
		}
		return m
	case 27:
		a, w := s.IMU.Accel, s.IMU.Gyro
		k := func(x, scale float64) int16 { return int16(limit(x*scale, 32000)) }
		return &ardupilotmega.MessageRawImu{TimeUsec: uint64(s.Time * 1e6), Xacc: k(a[0], 1000/g), Yacc: k(a[1], 1000/g), Zacc: k(a[2], 1000/g), Xgyro: k(w[0], 1000), Ygyro: k(w[1], 1000), Zgyro: k(w[2], 1000)}
	case 29:
		return &ardupilotmega.MessageScaledPressure{TimeBootMs: t.now(), PressAbs: float32(1013.25 * math.Pow(1-2.25577e-5*(high-s.Position[2]+p.glitch), 5.25588)), Temperature: 2000}
	case 30:
		return &ardupilotmega.MessageAttitude{TimeBootMs: t.now(), Roll: float32(roll), Pitch: float32(pitch), Yaw: float32(yaw), Rollspeed: float32(p.gyro[0]), Pitchspeed: float32(p.gyro[1]), Yawspeed: float32(p.gyro[2])}
	case 32:
		if !p.ready() {
			return nil
		}
		return &ardupilotmega.MessageLocalPositionNed{TimeBootMs: t.now(), X: float32(s.Position[0]), Y: float32(s.Position[1]), Z: float32(-h), Vx: float32(s.Velocity[0]), Vy: float32(s.Velocity[1]), Vz: float32(s.Velocity[2])}
	case 33:
		k := func(v float64) int16 { return int16(limit(v*100, 32767)) }
		return &ardupilotmega.MessageGlobalPositionInt{TimeBootMs: t.now(), Lat: int32((lat + s.Position[0]/degree) * 1e7), Lon: int32((lon + s.Position[1]/degree/math.Cos(lat*math.Pi/180)) * 1e7),
			Alt: int32((high + h) * 1000), RelativeAlt: int32(h * 1000), Vx: k(s.Velocity[0]), Vy: k(s.Velocity[1]), Vz: k(s.Velocity[2]), Hdg: uint16(math.Mod(yaw*180/math.Pi+360, 360) * 100)}
	case 36:
		w := p.pwm
		return &ardupilotmega.MessageServoOutputRaw{TimeUsec: uint32(s.Time * 1e6), Servo1Raw: w[0], Servo2Raw: w[1], Servo3Raw: w[2], Servo4Raw: w[3], Servo5Raw: w[4], Servo6Raw: w[5], Servo7Raw: w[6], Servo8Raw: w[7],
			Servo9Raw: w[8], Servo10Raw: w[9], Servo11Raw: w[10], Servo12Raw: w[11], Servo13Raw: w[12], Servo14Raw: w[13], Servo15Raw: w[14], Servo16Raw: w[15]}
	case 74:
		sum := 0.
		for _, v := range p.pwm[:4] {
			sum += (float64(v) - 1000) / 40
		}
		return &ardupilotmega.MessageVfrHud{Groundspeed: float32(math.Hypot(s.Velocity[0], s.Velocity[1])), Heading: int16(math.Mod(yaw*180/math.Pi+360, 360)), Throttle: uint16(math.Max(0, sum)), Alt: float32(high + h), Climb: float32(-s.Velocity[2])}
	case 132:
		if s.Range > 8 {
			return nil
		}
		return &ardupilotmega.MessageDistanceSensor{TimeBootMs: t.now(), MinDistance: 2, MaxDistance: 800, CurrentDistance: uint16(s.Range * 100), Orientation: ardupilotmega.MAV_SENSOR_ROTATION_PITCH_270}
	case 193:
		const good = 0x1 | 0x2 | 0x4 | 0x8 | 0x10 | 0x20
		return &ardupilotmega.MessageEkfStatusReport{Flags: good, VelocityVariance: .02, PosHorizVariance: .03, PosVertVariance: .02, CompassVariance: .02}
	case 241:
		return &ardupilotmega.MessageVibration{TimeUsec: uint64(s.Time * 1e6), VibrationX: .1, VibrationY: .1, VibrationZ: .1}
	}
	return nil
}
