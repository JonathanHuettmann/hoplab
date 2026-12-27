// SPDX-License-Identifier: GPL-3.0-or-later

package link

import (
	"crypto/rand"
	"crypto/sha256"
	"errors"
	"math/big"
	"strings"
	"time"

	mav "github.com/bluenviron/gomavlib/v4"
	"github.com/bluenviron/gomavlib/v4/pkg/dialects/ardupilotmega"
	"github.com/bluenviron/gomavlib/v4/pkg/frame"
	"github.com/bluenviron/gomavlib/v4/pkg/message"
)

// This file answers two questions about the radio: does the rocket hear us, and does it listen to anybody else?
// A flight controller that knows a key obeys only commands signed with it. What it sends stays readable for everybody.

const ground = 255 // our number as a ground station

// Whose key the rocket uses.
const (
	KeyNone  = "none"  // it obeys everybody in radio range
	KeyOurs  = "ours"  // it obeys only us
	KeyOther = "other" // it does not obey us
)

// keyFor makes the key from a phrase the way Mission Planner and MAVProxy do, so they can use the same phrase.
func keyFor(phrase string) *frame.V2Key {
	if phrase == "" {
		return nil
	}
	k := frame.V2Key(sha256.Sum256([]byte(phrase)))
	return &k
}

// NewPhrase makes up a phrase of 100 random bits, without letters that look alike.
func NewPhrase() string {
	const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
	var b strings.Builder
	for i := range 20 {
		if i > 0 && i%5 == 0 {
			b.WriteByte('-')
		}
		n, err := rand.Int(rand.Reader, big.NewInt(int64(len(letters))))
		if err != nil {
			panic(err) // no randomness, no key
		}
		b.WriteByte(letters[n.Int64()])
	}
	return b.String()
}

// signed notes whose key a message of the rocket carries. The caller holds the lock.
func (l *Link) signed(f frame.Frame, now time.Time) {
	if l.node == nil {
		return // a recording does not say whose key it was
	}
	v, ok := f.(*frame.V2Frame)
	if !ok || !v.IsSigned() || v.Signature == nil {
		// Some radios add unsigned messages in the name of the rocket, one signed message in between outweighs them
		if now.Sub(l.lastSigned) > 3*time.Second {
			l.st.Key = KeyNone
		}
		return
	}
	l.lastSigned = now
	// Checking needs the bytes that were sent. A heartbeat is the same again after packing it once more, others may not be.
	if _, ok := v.Message.(*ardupilotmega.MessageHeartbeat); ok {
		again := *v
		if l.st.Key = KeyOther; l.key != nil && l.node.FixFrame(&again) == nil && *again.Signature == *v.Signature {
			l.st.Key = KeyOurs
			// The rocket ignores commands that are more than a minute older than its own clock. ArduPilot sets that clock
			// a minute ahead with every start, so after a few quick starts it would ignore us too. We follow it.
			if ts := v.SignatureTimestamp; ts > ticks(now)+l.ahead && ts < 1<<47 {
				l.ahead = ts - ticks(now)
			}
		}
	}
}

// ticks is the clock of signatures: 10 µs since 2015.
func ticks(t time.Time) uint64 {
	return uint64(max(0, t.Sub(time.Date(2015, 1, 1, 0, 0, 0, 0, time.UTC))/(10*time.Microsecond)))
}

// run is different for most computers that use the same key.
var run = byte(time.Now().UnixNano() / 1000 % 7)

// stream is the number under which the rocket remembers our last stamp, and the next one has to be later. Two connections
// at once need two numbers. ArduPilot has room for 16 of them until it restarts, so we never use more than 14.
func (l *Link) stream() byte {
	if l.st.Cable {
		return 1 + run
	}
	return 8 + run
}

// write sends a message, signed if there is a key. ch nil sends to everybody.
func (l *Link) write(ch *mav.Channel, m message.Message) error {
	if l.key == nil {
		if ch == nil {
			return l.node.WriteMessageAll(m)
		}
		return l.node.WriteMessageTo(ch, m)
	}
	l.out.Lock()
	defer l.out.Unlock()
	l.mu.Lock()
	l.stamp = max(l.stamp+1, ticks(time.Now())+l.ahead)
	f := &frame.V2Frame{IncompatibilityFlag: frame.V2FlagSigned, SequenceNumber: l.sent, SystemID: ground, ComponentID: 1, Message: m, SignatureLinkID: l.stream(), SignatureTimestamp: l.stamp}
	l.sent++
	l.mu.Unlock()
	if err := l.node.FixFrame(f); err != nil {
		return err
	}
	if ch == nil {
		return l.node.WriteFrameAll(f)
	}
	return l.node.WriteFrameTo(ch, f)
}

// beat says once a second that there is a ground station, until the link closes.
func (l *Link) beat() {
	t := time.NewTicker(time.Second)
	defer t.Stop()
	for {
		l.write(nil, &ardupilotmega.MessageHeartbeat{Type: ardupilotmega.MAV_TYPE_GCS, Autopilot: ardupilotmega.MAV_AUTOPILOT_INVALID, SystemStatus: ardupilotmega.MAV_STATE_ACTIVE, MavlinkVersion: 3})
		select {
		case <-l.done:
			return
		case <-t.C:
		}
	}
}

// knock asks the rocket to send a number back. Only an answer proves that it hears us, and a stop command would arrive.
func (l *Link) knock(ch *mav.Channel, sys uint8) {
	n := time.Now().UnixNano()
	l.mu.Lock()
	l.knocks[l.knocked%len(l.knocks)] = n
	l.knocked++
	l.mu.Unlock()
	l.write(ch, &ardupilotmega.MessageTimesync{Ts1: n, TargetSystem: sys, TargetComponent: 1})
}

// echo takes the answer. The caller holds the lock.
func (l *Link) echo(m *ardupilotmega.MessageTimesync, now time.Time) {
	if m.Tc1 == 0 || m.Ts1 == 0 { // a question of the rocket, or of nobody
		return
	}
	for i, n := range l.knocks {
		if n == m.Ts1 {
			l.knocks[i], l.heard, l.st.Delay = 0, now, now.Sub(time.Unix(0, n)).Seconds()
			return
		}
	}
}

// Protect gives the flight controller our key, or takes the key away. Only over a cable: whoever listens to the radio
// could read the key.
func (l *Link) Protect(on bool) error {
	l.mu.Lock()
	err := l.ready()
	radio := !l.st.Cable || !l.relayed.IsZero()
	key, was := l.key, l.st.Key
	l.mu.Unlock()
	switch {
	case err != nil:
		return err
	case radio:
		return errors.New("connect the flight controller with a USB cable for this")
	case key == nil:
		return errors.New("there is no key")
	}
	want := KeyOurs
	m := &ardupilotmega.MessageSetupSigning{TargetSystem: l.target(), TargetComponent: 1}
	if on {
		m.SecretKey = *key
		m.InitialTimestamp = ticks(time.Now())
	} else {
		want = KeyNone
	}
	if was == want {
		return nil
	}
	if !l.setup.busy.TryLock() {
		return ErrBusy
	}
	defer l.setup.busy.Unlock()
	// There is no answer to this message. The rocket shows it by signing, or by no longer signing.
	for range 3 {
		if err := l.send(m); err != nil {
			return err
		}
		for range 50 {
			time.Sleep(100 * time.Millisecond)
			l.mu.Lock()
			is := l.st.Key
			l.mu.Unlock()
			if is == want {
				return nil
			}
		}
	}
	return errors.New("the flight controller did not take the key")
}
