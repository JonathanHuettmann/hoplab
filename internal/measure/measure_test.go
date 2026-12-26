// SPDX-License-Identifier: GPL-3.0-or-later

package measure

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

// cable is a board whose USB cable can be pulled out.
type cable struct {
	*io.PipeReader
	board *io.PipeWriter
	mu    sync.Mutex
	got   string
}

func (c *cable) Write(b []byte) (int, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.got += string(b)
	return len(b), nil
}

func (c *cable) heard() string {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.got
}

func plug() *cable {
	r, w := io.Pipe()
	return &cable{PipeReader: r, board: w}
}

func wait(t *testing.T, what string, ok func() bool) {
	t.Helper()
	for range 400 {
		if ok() {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("waited in vain for " + what)
}

func TestParse(t *testing.T) {
	for line, want := range map[string]string{
		"sht4x.temp=21.35":             "[{sht4x.temp 21.35 2}]",
		"temp=21 Hum=5e1":              "[{temp 21 0} {hum 50 0}]",
		"# sht4x at 0x44":              "[]",
		"=cmd()=1 a==2 x=nan 4x.t=1 b": "[]",
		"x=1.2.3 sht4x.temp=-4":        "[{sht4x.temp -4 0}]",
	} {
		if got := fmt.Sprint(Parse(line)); got != want {
			t.Errorf("%q: %s", line, got)
		}
	}
}

func TestBoard(t *testing.T) {
	l := New(filepath.Join(t.TempDir(), "measurements"), "test")
	defer l.Close()
	first, second := plug(), plug()
	list := []*cable{first, second}
	open := func() (io.ReadWriteCloser, error) {
		if len(list) == 0 {
			return nil, errors.New("no device")
		}
		c := list[0]
		list = list[1:]
		return c, nil
	}
	if err := l.connect("test", false, open); err != nil {
		t.Fatal(err)
	}
	state := func() State { s, _, _ := l.Look(0, 0); return s }
	wait(t, "question", func() bool { return first.heard() == "?\n" })
	io.WriteString(first.board, "# HopLab sensor board 1, QT Py\r\n# sht4x at 0x44\r\n# sht4x_2 at 0x45\r\n# hx711 is missing\r\nsht4x.temp=21.35\r\nsht4x_2.temp=20.1\r\nown=7\r\n")
	wait(t, "values", func() bool { return len(state().Channels) == 3 })
	s := state()
	if fmt.Sprint(s.Found, s.Missing) != "[sht4x sht4x_2] [hx711]" || s.Board != "HopLab sensor board 1, QT Py" {
		t.Errorf("%+v", s)
	}
	if c := s.Channels[1]; c.Unit != "°C" || c.Name.DE != "Temperatur" || !strings.HasSuffix(c.Sensor, "(2)") || c.Last != 20.1 {
		t.Errorf("%+v", c)
	}
	if c := s.Channels[2]; c.Sensor != "" || c.Name.EN != "own" {
		t.Errorf("%+v", c)
	}

	if err := l.Set("sht4x.interval", .5); err != nil {
		t.Fatal(err)
	}
	if l.Sensors([]string{"sht4x", "hx711"}) != nil || l.Record("Window / test", "Ada", "line 1\nline 2") != nil {
		t.Fatal("refused")
	}
	for _, bad := range []string{"sensors", "x\nsensors", "nosuch.interval", "sht4x.interval\n"} {
		if l.Set(bad, 1) == nil {
			t.Errorf("%q accepted", bad)
		}
	}
	if l.Sensors([]string{"sht4x\nx=1"}) == nil {
		t.Error("line break in a sensor name")
	}
	if !errors.Is(l.End(), ErrBusy) || !errors.Is(l.Pretend(), ErrBusy) || !errors.Is(l.Record("two", "", ""), ErrBusy) {
		t.Error("a running recording was disturbed")
	}
	io.WriteString(first.board, "sht4x.temp=22\nsht4x_2.temp=20\n")
	wait(t, "recording", func() bool { return state().Recording.Count == 2 })
	l.Mark("window open")
	first.board.Close() // pulled out
	wait(t, "second connection", func() bool { return second.heard() != "" })
	if second.heard() != "sensors=sht4x,hx711\nsht4x.interval=0.5\n?\n" {
		t.Errorf("a board that comes back gets %q", second.heard())
	}
	io.WriteString(second.board, "sht4x.temp=24\n# lost sht4x at 0x44\n")
	wait(t, "last value", func() bool { return state().Recording.Count == 3 && len(state().Recording.Marks) == 4 })
	id := state().Recording.ID
	if m, c, err := l.Curves(id, 0, 0, 100); err != nil || m.Ended != nil || len(c) != 2 || len(c[0].Points) != 2 {
		t.Errorf("while recording: %+v %+v %v", m, c, err)
	}
	if stopped, err := l.Stop(); err != nil || stopped != id {
		t.Fatal(stopped, err)
	}

	all := l.List()
	if len(all) != 1 {
		t.Fatal(all)
	}
	m := all[0]
	if m.Name != "Window / test" || m.By != "Ada" || m.Note != "line 1\nline 2" || m.Ended == nil || m.Settings["sht4x.interval"] != "0.5" || m.Simulated {
		t.Errorf("%+v", m)
	}
	if c := m.Channels[0]; c.Count != 2 || c.Min != 22 || c.Max != 24 || c.Mean != 23 || c.SD < 1.41 || c.SD > 1.42 {
		t.Errorf("%+v", c)
	}
	var b bytes.Buffer
	if err := l.Sheet(id, true, &b); err != nil {
		t.Fatal(err)
	}
	rows := strings.Split(strings.TrimSpace(b.String()), "\n")
	if len(rows) != 3 || !strings.Contains(rows[0], "Temperatur (°C)") || !strings.HasSuffix(rows[1], ";22;20") || !strings.HasSuffix(rows[2], ";24;") || !strings.Contains(rows[1], ";0,") {
		t.Errorf("%q", rows)
	}
	b.Reset()
	if err := l.Package(id, false, &b); err != nil {
		t.Fatal(err)
	}
	z, err := zip.NewReader(bytes.NewReader(b.Bytes()), int64(b.Len()))
	if err != nil || len(z.File) != 3 {
		t.Fatal(err)
	}
	f, _ := z.Open(metaFile)
	var meta Meta
	if json.NewDecoder(f).Decode(&meta) != nil || meta.Format != Format || len(meta.Marks) != 4 {
		t.Errorf("%+v", meta)
	}
	if n := l.FileName(id); !strings.HasPrefix(n, "Window-test-20") {
		t.Error(n)
	}
	if l.Change(id, " ", "") == nil || l.Change(id, "New", "n") != nil || l.List()[0].Name != "New" {
		t.Error("change")
	}
	for _, bad := range []string{"", "..", "../../etc", "ffffffffffff"} {
		if _, _, err := l.Curves(bad, 0, 0, 10); !errors.Is(err, ErrUnknown) || !errors.Is(l.Remove(bad), ErrUnknown) || l.Has(bad) {
			t.Errorf("%q: %v", bad, err)
		}
	}
	if l.Remove(id) != nil || len(l.List()) != 0 {
		t.Error("remove")
	}
}

func TestInterrupted(t *testing.T) {
	dir := t.TempDir()
	id := "0123456789ab"
	os.MkdirAll(filepath.Join(dir, id), 0o700)
	start := time.Date(2026, 12, 24, 12, 0, 0, 0, time.UTC)
	(Meta{Format: Format, ID: id, Name: "cut", Started: start}).write(filepath.Join(dir, id))
	var b bytes.Buffer
	table := NewTable(&b, start)
	force := Describe("hx711.force")
	for i := range 20000 { // 200 s with one short peak
		v := 1.
		if i == 12345 {
			v = 50
		}
		table.Add(start.Add(time.Duration(i)*10*time.Millisecond), force, v)
	}
	table.Flush()
	b.WriteString("2026-12-24T12:03:20.000Z,200.0")
	os.WriteFile(filepath.Join(dir, id, dataFile), b.Bytes(), 0o600)

	l := New(dir, "test")
	m := l.List()[0]
	if m.Ended == nil || m.Seconds != 199.99 || m.Stopped == "" || m.Channels[0].Count != 20000 || m.Channels[0].Unit != "N" {
		t.Fatalf("%+v", m)
	}
	_, c, err := l.Curves(id, 0, 0, 200)
	if err != nil || len(c[0].Points) > 400 || !slices.ContainsFunc(c[0].Points, func(p [2]float64) bool { return p == [2]float64{123.45, 50} }) {
		t.Errorf("the peak is lost: %d points, %v", len(c[0].Points), err)
	}
	if _, c, _ = l.Curves(id, 10, 11, 1000); c[0].Count != 101 || c[0].Max != 1 {
		t.Errorf("section: %+v", c[0].Stats)
	}
}

func TestPretend(t *testing.T) {
	l := New(t.TempDir(), "test")
	defer l.Close()
	if err := l.Pretend(); err != nil {
		t.Fatal(err)
	}
	wait(t, "values", func() bool { s, _, _ := l.Look(0, 0); return s.Pretend && len(s.Found) == 4 && len(s.Channels) >= 6 })
	st, some, next := l.Look(0, 0)
	if len(some) == 0 {
		t.Error("no samples")
	}
	if _, more, _ := l.Look(st.Session, next); len(more) > 40 {
		t.Errorf("%d samples again", len(more))
	}
	l.Sensors([]string{"hx711"})
	wait(t, "raw value", func() bool {
		s, _, _ := l.Look(0, 0)
		return fmt.Sprint(s.Found) == "[hx711]" && slices.ContainsFunc(s.Channels, func(c Live) bool { return c.ID == "hx711.counts" })
	})
	l.Set("hx711.scale", 21500)
	wait(t, "force", func() bool {
		s, _, _ := l.Look(0, 0)
		return slices.ContainsFunc(s.Channels, func(c Live) bool { return c.ID == "hx711.force" && c.Unit == "N" && c.Last < 2 })
	})
	if err := l.End(); err != nil {
		t.Fatal(err)
	}
	if s, _, _ := l.Look(0, 0); s.At != "" || len(s.Channels) != 0 {
		t.Errorf("%+v", s)
	}
}

// Lines that arrive while the board is being disconnected are dropped. They once stopped the whole program.
func TestLateLine(t *testing.T) {
	l := New(t.TempDir(), "test")
	if err := l.Pretend(); err != nil {
		t.Fatal(err)
	}
	l.mu.Lock()
	n := l.st.Session
	l.mu.Unlock()
	if err := l.End(); err != nil {
		t.Fatal(err)
	}
	l.line(n, "bme280_1.temperature=21.5", time.Now())
	l.line(n, "# hoplab-sensors", time.Now())
	if st := l.st; len(st.Channels) != 0 || st.Board != "" {
		t.Errorf("a late line was taken: %+v", st)
	}
}
