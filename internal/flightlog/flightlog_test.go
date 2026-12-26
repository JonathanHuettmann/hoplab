// SPDX-License-Identifier: GPL-3.0-or-later

package flightlog

import (
	"bytes"
	"encoding/binary"
	"math"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/bluenviron/gomavlib/v4/pkg/dialects/ardupilotmega"
	"github.com/bluenviron/gomavlib/v4/pkg/frame"
	"github.com/bluenviron/gomavlib/v4/pkg/message"
)

// packed packs a message like a flight controller does.
func packed(system, n byte, m message.Message) *frame.V2Frame {
	f := &frame.V2Frame{SystemID: system, ComponentID: 1, SequenceNumber: n, Message: m}
	mp, raw := rw.GetMessage(m.GetID()), *f
	raw.Message = mp.Write(m, true)
	f.Checksum = raw.GenerateChecksum(mp.CRCExtra())
	return f
}

func attitude(i int) *frame.V2Frame {
	return packed(1, byte(i), &ardupilotmega.MessageAttitude{TimeBootMs: uint32(i * 20), Roll: float32(i)})
}

func TestRecording(t *testing.T) {
	s := &Store{Dir: t.TempDir()}
	r := s.Record(Meta{Name: "Hop", Kind: "real"})
	for i := range 50 {
		f := attitude(i)
		r.Frame(f, true)
		if _, ok := f.Message.(*ardupilotmega.MessageAttitude); !ok {
			t.Fatal("recording has changed the message for everybody else")
		}
	}
	r.Frame(packed(255, 0, &ardupilotmega.MessageHeartbeat{Type: ardupilotmega.MAV_TYPE_GCS}), false)
	r.Height(7)
	if m, _ := s.Get(r.ID); !m.Open || m.Height != 7 {
		t.Error("while recording:", m)
	}
	if err := s.Remove(r.ID); err == nil {
		t.Error("removed a flight that is still being recorded")
	}
	r.Close()
	r.Close()
	m, err := s.Get(r.ID)
	if err != nil || m.Open || m.Size < 1000 || m.Height != 7 {
		t.Error("afterwards:", m, err)
	}
	if v := r.Log.At(1e9); len(v) != 7 || v[2].Key != "ATTITUDE.roll" || v[2].Value != 49 {
		t.Error("values:", v)
	}
	path, name, _ := s.File(r.ID)
	b, err := os.ReadFile(path)
	if err != nil || !strings.HasSuffix(name, ".tlog") {
		t.Fatal(name, err)
	}

	count := func(b []byte) (n int, last time.Time) {
		ReadTelemetry(bytes.NewReader(b), func(f frame.Frame, at time.Time) { n++; last = at })
		return
	}
	n, last := count(b)
	if d := last.Sub(m.Started).Abs(); n != 51 || d > time.Second {
		t.Error("read back", n, d)
	}
	if n, _ := count(b[:len(b)-5]); n != 50 {
		t.Error("cut off in the last message:", n)
	}
	b[600] ^= 0xff
	if n, _ := count(append([]byte("noise"), b...)); n < 49 || n > 50 {
		t.Error("damaged:", n)
	}
	if ReadTelemetry(strings.NewReader("nothing in here at all"), nil) == nil {
		t.Error("read nonsense")
	}
	if err := s.Remove(r.ID); err != nil || len(s.List()) != 0 {
		t.Error("remove:", err)
	}
	for _, id := range []string{"..", "../x", ""} {
		if _, err := s.Get(id); err != ErrUnknown {
			t.Error("took", id)
		}
	}
}

func TestTidy(t *testing.T) {
	s := &Store{Dir: t.TempDir()}
	keep := ""
	for i := range keepSims + 5 {
		r := s.Record(Meta{Kind: "sim"})
		r.Frame(attitude(1), true)
		if r.Close(); i == 0 {
			keep = r.ID
			s.Change(r.ID, "", "the good one")
		}
		time.Sleep(2 * time.Millisecond)
	}
	if _, err := s.Get(keep); err != nil || len(s.List()) != keepSims+1 {
		t.Error(len(s.List()), err)
	}
	if r := s.Record(Meta{Kind: "real"}); r != nil { // nothing arrives
		if r.Close(); len(s.List()) != keepSims+1 {
			t.Error("kept an empty recording")
		}
	}
}

func TestCurve(t *testing.T) {
	l := New()
	for i := range 100000 {
		v := math.Sin(float64(i) / 1000)
		if i == 54321 {
			v = 9
		}
		l.Add("X", float64(i)/100, []string{"v"}, []float64{v})
	}
	c := l.Curve("X.v", 0, 1000, 300)
	top := 0.
	for i, p := range c {
		if top = max(top, p[1]); i > 0 && p[0] < c[i-1][0] {
			t.Fatal("not in order")
		}
	}
	if len(c) > 603 || top != 9 {
		t.Error("points", len(c), "peak", top)
	}
	if c := l.Curve("X.v", 10, 11, 300); len(c) != 101 {
		t.Error("section:", len(c))
	}
	if len(l.Curve("X.w", 0, 1, 9))+len(l.Curve("Y.v", 0, 1, 9))+len(l.Curve("v", 0, 1, 9)) != 0 {
		t.Error("invented a curve")
	}
}

// onBoard writes a small recording like a flight controller.
func onBoardLog() []byte {
	var b bytes.Buffer
	pad := func(s string, n int) { b.WriteString(s + strings.Repeat("\x00", n-len(s))) }
	head := func(id byte) { b.Write([]byte{0xA3, 0x95, id}) }
	format := func(id, size byte, name, types, labels string) {
		head(0x80)
		b.Write([]byte{id, size})
		pad(name, 4)
		pad(types, 16)
		pad(labels, 64)
	}
	put := func(v any) { binary.Write(&b, binary.LittleEndian, v) }
	format(0x80, 89, "FMT", "BBnNZ", "Type,Length,Name,Format,Columns")
	format(1, 3+8+1+64, "UNIT", "QbZ", "TimeUS,Id,Label")
	format(2, 3+8+1+8, "MULT", "Qbd", "TimeUS,Id,Mult")
	format(3, 3+8+1+16+16, "FMTU", "QBNN", "TimeUS,FmtType,UnitIds,MultIds")
	format(4, 3+8+1+2+4, "BAR", "QBcf", "TimeUS,I,Alt,Press")
	format(5, 3+8+64, "MSG", "QZ", "TimeUS,Message")
	head(1)
	put(uint64(1e6))
	b.WriteByte('m')
	pad("m", 64)
	head(2)
	put(uint64(1e6))
	b.WriteByte('B')
	put(.01)
	head(3)
	put(uint64(1e6))
	b.WriteByte(4)
	pad("s#m-", 16)
	pad("F-B-", 16)
	for i := range 20 {
		head(4)
		put(uint64(1e6 + i*1e5))
		b.WriteByte(byte(i % 2))
		put(int16(i * 100))
		put(float32(1000 - i))
		if i == 7 {
			b.WriteString("damaged")
		}
	}
	head(5)
	put(uint64(3e6))
	pad("HOP READY", 64)
	return b.Bytes()
}

func TestOnBoard(t *testing.T) {
	b := onBoardLog()
	l, remarks, _, err := ReadOnBoard(bytes.NewReader(b[:len(b)-1]))
	if err != nil || len(remarks) != 0 {
		t.Fatal(remarks, err)
	}
	l, remarks, _, err = ReadOnBoard(bytes.NewReader(b))
	if err != nil || len(remarks) != 1 || remarks[0] != (Remark{2, "HOP READY"}) {
		t.Fatal(remarks, err)
	}
	c := l.Curve("BAR 1.Alt", 0, 10, 100)
	if len(c) != 10 || c[9][1] != 19 || math.Abs(c[9][0]-1.9) > 1e-9 {
		t.Error("height of the second sensor:", c)
	}
	for _, v := range l.At(100) {
		if v.Key == "BAR 0.Alt" && (v.Unit != "m" || v.Value != 18) {
			t.Error(v)
		}
	}
	if _, _, _, err := ReadOnBoard(strings.NewReader("no recording")); err == nil {
		t.Error("read nonsense")
	}
}

func FuzzOnBoard(f *testing.F) {
	f.Add(onBoardLog())
	f.Fuzz(func(t *testing.T, b []byte) { ReadOnBoard(bytes.NewReader(b)) })
}
