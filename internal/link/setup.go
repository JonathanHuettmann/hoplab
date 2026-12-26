// SPDX-License-Identifier: GPL-3.0-or-later

package link

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"maps"
	"math"
	"slices"
	"sync"
	"time"

	"github.com/bluenviron/gomavlib/v4/pkg/dialects/ardupilotmega"
	"github.com/bluenviron/gomavlib/v4/pkg/dialects/common"
	"github.com/bluenviron/gomavlib/v4/pkg/message"
)

// This file is about the flight controller on the bench: its settings, its calibration and the recordings on its memory card.
// Everything here is refused while the motors are armed.

var (
	errArmed  = errors.New("not while the motors are armed")
	errSilent = errors.New("the flight controller does not answer")
	errOther  = errors.New("this only works with ArduPilot")
	ErrBusy   = errors.New("the flight controller is still busy with the last request")
)

// Param is one setting of the flight controller.
type Param struct {
	Value float64 `json:"value"`
	Whole bool    `json:"whole"` // integers only
	index uint16
	kind  ardupilotmega.MAV_PARAM_TYPE
}

type setup struct {
	busy     sync.Mutex // one request at a time
	waiting  func(message.Message) bool
	params   map[string]Param
	count    int
	reading  bool
	problem  string
	fetch    *LogFetch
	pose     int // asked for while calibrating the accelerometer, 0 if none
	poseTime time.Time
}

// hear passes messages to whoever waits for them. The caller holds the lock.
func (l *Link) hear(m message.Message) {
	u := &l.setup
	switch x := m.(type) {
	case *ardupilotmega.MessageParamValue:
		if u.params == nil {
			u.params = map[string]Param{}
		}
		old, known := u.params[x.ParamId]
		p := Param{Value: num(x.ParamValue), Whole: x.ParamType != ardupilotmega.MAV_PARAM_TYPE_REAL32, index: x.ParamIndex, kind: x.ParamType}
		if known && x.ParamIndex == math.MaxUint16 { // the answer to a change does not say the number
			p.index = old.index
		}
		if u.count == 0 || x.ParamIndex != math.MaxUint16 {
			u.count = int(x.ParamCount)
		}
		if x.ParamIndex != math.MaxUint16 || known {
			u.params[x.ParamId] = p
		}
	case *ardupilotmega.MessageCommandLong:
		if uint32(x.Command) == uint32(ardupilotmega.MAV_CMD_ACCELCAL_VEHICLE_POS) {
			if u.pose = 0; x.Param1 >= 1 && x.Param1 <= 6 {
				u.pose, u.poseTime = int(x.Param1), time.Now()
			}
		}
	}
	if u.waiting != nil && u.waiting(m) {
		u.waiting = nil
	}
}

// ready says why nothing can be set up now. The caller holds the lock.
func (l *Link) ready() error {
	switch {
	case l.node == nil || l.ch == nil || time.Since(l.last) > 5*time.Second:
		return errors.New("not connected")
	case l.st.Armed:
		return errArmed
	case !l.ardu:
		return errOther
	}
	return nil
}

// Ready says why nothing can be set up now.
func (l *Link) Ready() error {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.ready()
}

func (l *Link) send(m message.Message) error {
	l.mu.Lock()
	ch := l.ch
	l.mu.Unlock()
	if ch == nil {
		return errors.New("not connected")
	}
	return l.node.WriteMessageTo(ch, m)
}

// ask sends a message until the wanted answer arrives. The caller holds busy.
func (l *Link) ask(m message.Message, tries int, wait time.Duration, answer func(message.Message) bool) error {
	done := make(chan struct{})
	l.mu.Lock()
	l.setup.waiting = func(m message.Message) bool {
		if answer(m) {
			close(done)
			return true
		}
		return false
	}
	l.mu.Unlock()
	defer func() { l.mu.Lock(); l.setup.waiting = nil; l.mu.Unlock() }()
	for range tries {
		if err := l.send(m); err != nil {
			return err
		}
		select {
		case <-done:
			return nil
		case <-time.After(wait):
		}
	}
	return errSilent
}

// Settings are the parameters read so far.
type Settings struct {
	List    map[string]Param `json:"list"`
	Count   int              `json:"count"`
	Reading bool             `json:"reading"`
	Problem string           `json:"problem"`
}

func (l *Link) Settings() Settings {
	l.mu.Lock()
	defer l.mu.Unlock()
	u := &l.setup
	return Settings{maps.Clone(u.params), u.count, u.reading, u.problem}
}

// ReadSettings starts reading all settings. Lost ones are asked for again.
func (l *Link) ReadSettings() error {
	l.mu.Lock()
	defer l.mu.Unlock()
	u := &l.setup
	if l.node == nil || l.ch == nil {
		return errors.New("not connected")
	}
	if !l.ardu {
		return errOther
	}
	if u.reading {
		return nil
	}
	u.reading, u.problem, u.params, u.count = true, "", map[string]Param{}, 0
	go l.readSettings()
	return nil
}

func (l *Link) readSettings() {
	sys := l.target()
	l.send(&ardupilotmega.MessageParamRequestList{TargetSystem: sys, TargetComponent: 1})
	last, moved := 0, time.Now()
	for {
		time.Sleep(300 * time.Millisecond)
		l.mu.Lock()
		u := &l.setup
		n, count := len(u.params), u.count
		var missing []uint16
		if count > 0 {
			have := make([]bool, count)
			for _, p := range u.params {
				if int(p.index) < count {
					have[p.index] = true
				}
			}
			for i, h := range have {
				if !h {
					missing = append(missing, uint16(i))
				}
			}
		}
		if n != last {
			last, moved = n, time.Now()
		}
		still, over := time.Since(moved), ""
		if still > 20*time.Second {
			over = errSilent.Error()
		}
		if count > 0 && len(missing) == 0 || over != "" {
			u.reading, u.problem = false, over
			l.mu.Unlock()
			return
		}
		l.mu.Unlock()
		if still < time.Second {
			continue
		}
		if n < 5 { // the request itself got lost
			l.send(&ardupilotmega.MessageParamRequestList{TargetSystem: sys, TargetComponent: 1})
			time.Sleep(time.Second)
			continue
		}
		for _, i := range missing[:min(len(missing), 30)] {
			if l.send(&ardupilotmega.MessageParamRequestRead{TargetSystem: sys, TargetComponent: 1, ParamIndex: int16(i)}) != nil {
				break
			}
			time.Sleep(5 * time.Millisecond)
		}
	}
}

func (l *Link) target() uint8 {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.sys
}

// Set changes a setting and checks that the flight controller has taken it.
func (l *Link) Set(name string, value float64) error {
	l.mu.Lock()
	err := l.ready()
	p, known := l.setup.params[name]
	l.mu.Unlock()
	if err != nil {
		return err
	}
	if !known || len(name) > 16 {
		return fmt.Errorf("the flight controller has no setting %s", name)
	}
	if math.IsNaN(value) || math.IsInf(value, 0) || p.Whole && value != math.Trunc(value) {
		return fmt.Errorf("%s needs a whole number", name)
	}
	if !l.setup.busy.TryLock() {
		return ErrBusy
	}
	defer l.setup.busy.Unlock()
	got, want := 0., float64(float32(value))
	err = l.ask(&ardupilotmega.MessageParamSet{TargetSystem: l.target(), TargetComponent: 1, ParamId: name, ParamValue: float32(value), ParamType: p.kind}, 4, 700*time.Millisecond, func(m message.Message) bool {
		v, ok := m.(*ardupilotmega.MessageParamValue)
		if ok = ok && v.ParamId == name; ok {
			got = num(v.ParamValue)
		}
		return ok
	})
	if err == nil && math.Abs(got-want) > 1e-6*math.Max(1, math.Abs(want)) {
		return fmt.Errorf("the flight controller keeps %s at %g", name, got)
	}
	return err
}

var refused = map[common.MAV_RESULT]string{common.MAV_RESULT_TEMPORARILY_REJECTED: "the flight controller cannot do this right now", common.MAV_RESULT_DENIED: "the flight controller refuses this",
	common.MAV_RESULT_UNSUPPORTED: "the flight controller does not know this", common.MAV_RESULT_FAILED: "this has failed"}

// order sends a command and waits for the answer. The caller has checked that it is harmless on the bench.
func (l *Link) order(cmd uint32, tries int, wait time.Duration, p ...float32) error {
	if err := l.Ready(); err != nil {
		return err
	}
	if !l.setup.busy.TryLock() {
		return ErrBusy
	}
	defer l.setup.busy.Unlock()
	p = append(p, make([]float32, 7)...)
	result := common.MAV_RESULT_ACCEPTED
	err := l.ask(&ardupilotmega.MessageCommandLong{TargetSystem: l.target(), TargetComponent: 1, Command: common.MAV_CMD(cmd), Param1: p[0], Param2: p[1], Param3: p[2], Param4: p[3], Param5: p[4], Param6: p[5], Param7: p[6]},
		tries, wait, func(m message.Message) bool {
			a, ok := m.(*ardupilotmega.MessageCommandAck)
			if ok = ok && uint32(a.Command) == cmd && a.Result != common.MAV_RESULT_IN_PROGRESS; ok {
				result = a.Result
			}
			return ok
		})
	if err == nil && result != common.MAV_RESULT_ACCEPTED {
		return errors.New(cmp.Or(refused[result], "the flight controller refuses this"))
	}
	return err
}

// Do runs one of the things needed on the bench. None of them moves a motor.
func (l *Link) Do(what string) error {
	calibrate := uint32(ardupilotmega.MAV_CMD_PREFLIGHT_CALIBRATION)
	switch what {
	case "check": // the result comes as messages
		return l.order(uint32(ardupilotmega.MAV_CMD_RUN_PREARM_CHECKS), 3, 2*time.Second)
	case "gyro":
		return l.order(calibrate, 1, 30*time.Second, 1)
	case "pressure":
		return l.order(calibrate, 1, 10*time.Second, 0, 0, 1)
	case "level":
		return l.order(calibrate, 1, 10*time.Second, 0, 0, 0, 0, 2)
	case "accelerometer":
		l.mu.Lock()
		l.setup.pose = 0
		l.mu.Unlock()
		return l.order(calibrate, 2, 3*time.Second, 0, 0, 0, 0, 1)
	case "pose": // the rocket lies as asked for
		l.mu.Lock()
		pose, err := l.setup.pose, l.ready()
		l.setup.pose = 0
		l.mu.Unlock()
		if pose == 0 {
			err = errors.New("no position is being asked for")
		}
		if err != nil {
			return err
		}
		return l.send(&ardupilotmega.MessageCommandLong{TargetSystem: l.target(), TargetComponent: 1, Command: common.MAV_CMD(ardupilotmega.MAV_CMD_ACCELCAL_VEHICLE_POS), Param1: float32(pose)})
	case "compass": // all compasses, try again, keep the result, restart by hand
		return l.order(uint32(ardupilotmega.MAV_CMD_DO_START_MAG_CAL), 3, 2*time.Second, 0, 1, 1, 0, 0)
	case "compass-stop":
		return l.order(uint32(ardupilotmega.MAV_CMD_DO_CANCEL_MAG_CAL), 3, 2*time.Second)
	case "restart":
		return l.order(uint32(ardupilotmega.MAV_CMD_PREFLIGHT_REBOOT_SHUTDOWN), 1, 3*time.Second, 1)
	}
	return errors.New("unknown request")
}

// Pose is the position the flight controller wants the rocket in: 1 level, 2 left, 3 right, 4 nose down, 5 nose up, 6 on its back.
func (l *Link) Pose() int {
	l.mu.Lock()
	defer l.mu.Unlock()
	if time.Since(l.setup.poseTime) > 5*time.Second { // it repeats the question every second
		return 0
	}
	return l.setup.pose
}

// StoredLog is a recording on the memory card.
type StoredLog struct {
	ID   int       `json:"id"`
	Size int64     `json:"size"`
	Time time.Time `json:"time"` // zero if the flight controller did not know it
}

// StoredLogs lists the recordings on the memory card, newest first.
func (l *Link) StoredLogs() ([]StoredLog, error) {
	if err := l.Ready(); err != nil {
		return nil, err
	}
	if !l.setup.busy.TryLock() {
		return nil, ErrBusy
	}
	defer l.setup.busy.Unlock()
	found, total := map[int]StoredLog{}, -1
	err := l.ask(&ardupilotmega.MessageLogRequestList{TargetSystem: l.target(), TargetComponent: 1, End: math.MaxUint16}, 5, 2*time.Second, func(m message.Message) bool {
		e, ok := m.(*ardupilotmega.MessageLogEntry)
		if !ok {
			return false
		}
		if total = int(e.NumLogs); total > 0 {
			s := StoredLog{ID: int(e.Id), Size: int64(e.Size)}
			if e.TimeUtc > 1e9 {
				s.Time = time.Unix(int64(e.TimeUtc), 0).UTC()
			}
			found[s.ID] = s
		}
		return len(found) >= total
	})
	if err != nil && len(found) == 0 {
		return nil, err
	}
	out := slices.Collect(maps.Values(found))
	slices.SortFunc(out, func(a, b StoredLog) int { return b.ID - a.ID })
	return out, nil
}

// LogFetch is a recording on its way from the memory card.
type LogFetch struct {
	ID      int     `json:"id"`
	Size    int64   `json:"size"`
	Have    int64   `json:"have"`
	Rate    float64 `json:"rate"` // bytes per second
	Done    bool    `json:"done"`
	Problem string  `json:"problem"`
	cancel  context.CancelFunc
}

// Fetching tells how far it is.
func (l *Link) Fetching() *LogFetch {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.setup.fetch == nil {
		return nil
	}
	f := *l.setup.fetch
	return &f
}

func (l *Link) StopFetch() {
	l.mu.Lock()
	defer l.mu.Unlock()
	if f := l.setup.fetch; f != nil {
		f.cancel()
	}
}

const (
	piece  = 90      // bytes in one message
	window = 256     // messages asked for at once
	most   = 1 << 30 // largest recording, bytes
)

// Fetch loads a recording from the memory card and hands it over when it is complete.
func (l *Link) Fetch(s StoredLog, done func([]byte) error) error {
	if err := l.Ready(); err != nil {
		return err
	}
	if s.Size <= 0 || s.Size > most {
		return errors.New("this recording is empty or too large")
	}
	if !l.setup.busy.TryLock() {
		return ErrBusy
	}
	ctx, cancel := context.WithCancel(context.Background())
	f := &LogFetch{ID: s.ID, Size: s.Size, cancel: cancel}
	l.mu.Lock()
	l.setup.fetch = f
	l.mu.Unlock()
	go func() {
		defer l.setup.busy.Unlock()
		defer cancel()
		data, err := l.fetch(ctx, f)
		if err == nil {
			err = done(data)
		}
		l.send(&ardupilotmega.MessageLogRequestEnd{TargetSystem: l.target(), TargetComponent: 1})
		l.mu.Lock()
		defer l.mu.Unlock()
		if f.Done = true; err != nil {
			f.Problem = err.Error()
		}
	}()
	return nil
}

func (l *Link) fetch(ctx context.Context, f *LogFetch) ([]byte, error) {
	data, start := make([]byte, 0, min(f.Size, 1<<24)), time.Now()
	for ofs := int64(0); ofs < f.Size; ofs += window * piece {
		n := min(f.Size-ofs, window*piece)
		block, have, left := make([]byte, n), make([]bool, (n+piece-1)/piece), int((n+piece-1)/piece)
		from, silent := int64(0), 0
		for left > 0 {
			if ctx.Err() != nil {
				return nil, errors.New("stopped")
			}
			if err := l.Ready(); err != nil {
				return nil, err
			}
			before, more := left, make(chan struct{}, 1)
			l.mu.Lock()
			l.setup.waiting = func(m message.Message) bool {
				d, ok := m.(*ardupilotmega.MessageLogData)
				if !ok || int(d.Id) != f.ID {
					return false
				}
				at := int64(d.Ofs) - ofs
				i := at / piece
				if at < 0 || at >= n || at%piece != 0 || have[i] || int64(d.Count) < min(piece, n-at) {
					return false
				}
				copy(block[at:], d.Data[:min(piece, n-at)])
				have[i] = true
				left--
				f.Have += min(piece, n-at)
				f.Rate = float64(f.Have) / time.Since(start).Seconds()
				select {
				case more <- struct{}{}:
				default:
				}
				return false
			}
			l.mu.Unlock()
			if err := l.send(&ardupilotmega.MessageLogRequestData{TargetSystem: l.target(), TargetComponent: 1, Id: uint16(f.ID), Ofs: uint32(ofs + from), Count: uint32(n - from)}); err != nil {
				return nil, err
			}
			for wait := true; wait; {
				select {
				case <-more:
					l.mu.Lock()
					wait = left > 0
					l.mu.Unlock()
				case <-time.After(400 * time.Millisecond): // the rest got lost
					wait = false
				case <-ctx.Done():
					wait = false
				}
			}
			l.mu.Lock()
			l.setup.waiting = nil
			from = int64(max(0, slices.Index(have, false))) * piece
			if silent++; left < before {
				silent = 0
			}
			l.mu.Unlock()
			if silent > 15 {
				return nil, errSilent
			}
		}
		data = append(data, block...)
	}
	return data, nil
}
