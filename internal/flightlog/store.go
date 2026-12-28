// SPDX-License-Identifier: GPL-3.0-or-later

package flightlog

import (
	"bufio"
	"cmp"
	"crypto/rand"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"maps"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/bluenviron/gomavlib/v4/pkg/dialects/ardupilotmega"
	"github.com/bluenviron/gomavlib/v4/pkg/frame"
)

// Meta describes a recorded flight.
type Meta struct {
	ID      string    `json:"id"`
	Name    string    `json:"name"`
	Project string    `json:"project"` // its id
	Kind    string    `json:"kind"`    // sim, real or file
	By      string    `json:"by"`
	Note    string    `json:"note"`
	Started time.Time `json:"started"`
	Seconds float64   `json:"seconds"`
	Height  float64   `json:"height"` // highest point above the pad, m
	Open    bool      `json:"open"`   // still being recorded
	Size    int64     `json:"size"`
	Board   bool      `json:"board"` // recording of the flight controller, not of the radio link
	HopLab  string    `json:"hoplab"`
	Steps   bool      `json:"steps,omitempty"` // with a record of what the payload program did
}

// Store keeps the flights, each in a folder of its own.
type Store struct {
	Dir, Version string

	mu   sync.Mutex
	open map[string]*Recorder
}

const (
	maxBytes  = 1 << 30
	keepSims  = 20 // simulated flights are easy to repeat
	metaFile  = "flight.json"
	telemetry = "flight.tlog"
	onBoard   = "flight.bin"
)

var id = regexp.MustCompile(`^[0-9]{8}-[0-9]{6}-[0-9a-f]{6}$`)

var ErrUnknown = errors.New("this flight does not exist")

// Recorder writes down everything that arrives.
type Recorder struct {
	Meta
	Log *Log

	store   *Store
	mu      sync.Mutex
	file    *os.File
	out     *bufio.Writer
	w       frame.Writer
	flushed time.Time
	failed  error
}

func newID(t time.Time) string {
	b := make([]byte, 3)
	rand.Read(b)
	return t.UTC().Format("20060102-150405-") + hex.EncodeToString(b)
}

// Record starts a recording. A recorder without a file still keeps the values in memory.
func (s *Store) Record(m Meta) *Recorder {
	now := time.Now()
	m.ID, m.Started, m.HopLab, m.Open = newID(now), now, s.Version, true
	r := &Recorder{Meta: m, Log: New(), store: s}
	dir := filepath.Join(s.Dir, m.ID)
	r.failed = os.MkdirAll(dir, 0o755)
	if r.failed == nil {
		r.file, r.failed = os.Create(filepath.Join(dir, telemetry))
	}
	if r.failed == nil {
		r.out = bufio.NewWriterSize(r.file, 1<<15)
		r.w = frame.Writer{ByteWriter: counter{r}, DialectRW: rw}
		r.failed = r.w.Initialize()
	}
	if r.failed == nil {
		r.failed = r.save()
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.open == nil {
		s.open = map[string]*Recorder{}
	}
	s.open[m.ID] = r
	return r
}

func (r *Recorder) save() error { return write(filepath.Join(r.store.Dir, r.ID), r.Meta) }

func write(dir string, m Meta) error {
	b, _ := json.MarshalIndent(m, "", "  ")
	tmp := filepath.Join(dir, metaFile+".new")
	if err := os.WriteFile(tmp, append(b, '\n'), 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, filepath.Join(dir, metaFile))
}

// Now is the time of the recording.
func (r *Recorder) Now() float64 { return time.Since(r.Started).Seconds() }

// Problem says why nothing is being written, if so.
func (r *Recorder) Problem() error {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.failed
}

// Frame records a message. Only those of the rocket count as its values.
func (r *Recorder) Frame(f frame.Frame, ours bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if !r.Open {
		return
	}
	if m := f.GetMessage().GetID(); m == 120 { // LOG_DATA: a recording on its way from the memory card
		return
	}
	now := time.Now()
	t := now.Sub(r.Started) // steps of the computer clock do not disturb it
	if ours {
		r.Log.Message(t.Seconds(), f.GetMessage())
		r.Log.Heard(t.Seconds(), f)
	}
	if r.failed != nil {
		return
	}
	r.count(r.out.Write(binary.BigEndian.AppendUint64(nil, uint64(r.Started.Add(t).UnixMicro()))))
	if r.failed = r.w.Write(twin(f)); r.failed != nil {
		return
	}
	if r.Size > maxBytes {
		r.failed = errors.New("the recording has reached its largest size, 1 GB")
	}
	if now.Sub(r.flushed) > time.Second {
		r.flushed = now
		if err := r.out.Flush(); err != nil {
			r.failed = err
		}
	}
}

// Put records a value that does not come over the link, for example of the simulated engine. It looks like a named value of the
// rocket, so that a real engine can send the same names one day. Names have up to 10 letters.
func (r *Recorder) Put(system uint8, name string, value float64) {
	mp := rw.GetMessage(251)
	f := &frame.V2Frame{SystemID: system, ComponentID: 1, Message: mp.Write(&ardupilotmega.MessageNamedValueFloat{TimeBootMs: uint32(r.Now() * 1000), Name: name, Value: float32(value)}, true)}
	f.Checksum = f.GenerateChecksum(mp.CRCExtra())
	f.Message = &ardupilotmega.MessageNamedValueFloat{TimeBootMs: uint32(r.Now() * 1000), Name: name, Value: float32(value)}
	r.Frame(f, true)
}

// twin copies a frame, because writing one replaces its message with raw bytes.
func twin(f frame.Frame) frame.Frame {
	switch x := f.(type) {
	case *frame.V1Frame:
		c := *x
		return &c
	case *frame.V2Frame:
		c := *x
		return &c
	}
	return f
}

func (r *Recorder) count(n int, err error) (int, error) {
	r.Size += int64(n)
	return n, err
}

type counter struct{ r *Recorder }

func (c counter) Write(b []byte) (int, error) { return c.r.count(c.r.out.Write(b)) }

// Height notes how high the rocket was.
func (r *Recorder) Height(h float64) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.Meta.Height = max(r.Meta.Height, h)
}

// Files of a flight that show what the payload program did: every step, the flight as the program saw it, and how it ended.
const (
	Steps  = "trace.txt"
	Curve  = "curve.txt"
	Result = "result.json"
)

// Keep stores files next to the recording.
func (r *Recorder) Keep(files map[string][]byte) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.failed != nil {
		return r.failed
	}
	for name, b := range files {
		if err := os.WriteFile(filepath.Join(r.store.Dir, r.ID, name), b, 0o644); err != nil {
			return err
		}
	}
	r.Meta.Steps = len(files) > 0
	return nil
}

// Attach stores one more file with the recording, or replaces it.
func (r *Recorder) Attach(name string, b []byte) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.failed != nil {
		return r.failed
	}
	return os.WriteFile(filepath.Join(r.store.Dir, r.ID, name), b, 0o644)
}

// Close ends the recording.
func (r *Recorder) Close() {
	r.mu.Lock()
	if !r.Open {
		r.mu.Unlock()
		return
	}
	r.Open, r.Seconds = false, r.Now()
	dir := filepath.Join(r.store.Dir, r.ID)
	if r.file != nil {
		r.out.Flush()
		r.file.Close()
		if i, err := os.Stat(filepath.Join(dir, telemetry)); err == nil {
			r.Size = i.Size()
		}
		r.save()
	}
	r.mu.Unlock()
	r.store.mu.Lock()
	delete(r.store.open, r.ID)
	r.store.mu.Unlock()
	if r.Size == 0 { // nothing has arrived
		os.RemoveAll(dir)
	}
	if r.Kind == "sim" {
		r.store.tidy()
	}
}

// Close ends all recordings.
func (s *Store) Close() {
	s.mu.Lock()
	all := slices.Collect(maps.Values(s.open))
	s.mu.Unlock()
	for _, r := range all {
		r.Close()
	}
}

// tidy removes the oldest simulated flights nobody has written a note for.
func (s *Store) tidy() {
	n := 0
	for _, m := range s.List() {
		if m.Kind == "sim" && !m.Open && m.Note == "" {
			if n++; n > keepSims {
				os.RemoveAll(filepath.Join(s.Dir, m.ID))
			}
		}
	}
}

// Live is the recording with this id if it is still going on.
func (s *Store) Live(id string) *Recorder {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.open[id]
}

// Get describes a flight.
func (s *Store) Get(flight string) (Meta, error) {
	var m Meta
	if !id.MatchString(flight) {
		return m, ErrUnknown
	}
	if r := s.Live(flight); r != nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		m = r.Meta
		m.Seconds = r.Now()
		return m, nil
	}
	b, err := os.ReadFile(filepath.Join(s.Dir, flight, metaFile))
	if err != nil {
		return m, ErrUnknown
	}
	err = json.Unmarshal(b, &m)
	m.ID = flight
	if m.Open { // HopLab was interrupted
		m.Open = false
		if i, err := os.Stat(filepath.Join(s.Dir, flight, telemetry)); err == nil {
			m.Size, m.Seconds = i.Size(), max(0, i.ModTime().Sub(m.Started).Seconds())
		}
	}
	return m, err
}

// List returns all flights, newest first.
func (s *Store) List() []Meta {
	out := []Meta{}
	list, _ := os.ReadDir(s.Dir)
	for _, e := range list {
		if m, err := s.Get(e.Name()); err == nil {
			out = append(out, m)
		}
	}
	slices.SortFunc(out, func(a, b Meta) int { return cmp.Or(b.Started.Compare(a.Started), strings.Compare(b.ID, a.ID)) })
	return out
}

// Change sets name and note.
func (s *Store) Change(flight, name, note string) error {
	if r := s.Live(flight); r != nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		r.Name, r.Note = cmp.Or(name, r.Name), note
		return r.save()
	}
	m, err := s.Get(flight)
	if err != nil {
		return err
	}
	m.Name, m.Note = cmp.Or(name, m.Name), note
	return write(filepath.Join(s.Dir, flight), m)
}

func (s *Store) Remove(flight string) error {
	if s.Live(flight) != nil {
		return errors.New("this flight is still being recorded")
	}
	if _, err := s.Get(flight); err != nil {
		return err
	}
	return os.RemoveAll(filepath.Join(s.Dir, flight))
}

// File is the recording itself.
func (s *Store) File(flight string) (path, name string, err error) {
	m, err := s.Get(flight)
	if err != nil {
		return "", "", err
	}
	if m.Board {
		return filepath.Join(s.Dir, flight, onBoard), "hoplab-" + flight + ".bin", nil
	}
	if r := s.Live(flight); r != nil {
		r.mu.Lock()
		if r.out != nil {
			r.out.Flush()
		}
		r.mu.Unlock()
	}
	return filepath.Join(s.Dir, flight, telemetry), "hoplab-" + flight + ".tlog", nil
}

// Import stores a recording from elsewhere: a tlog of another ground station or a log of the flight controller.
func (s *Store) Import(name, project, by string, r io.Reader, limit int64) (Meta, error) {
	now := time.Now()
	m := Meta{ID: newID(now), Name: name, Project: project, By: by, Kind: "file", Started: now, HopLab: s.Version}
	in := bufio.NewReader(io.LimitReader(r, limit+1))
	head, _ := in.Peek(2)
	file := telemetry
	if len(head) == 2 && head[0] == 0xA3 && head[1] == 0x95 {
		m.Board, file = true, onBoard
	}
	dir := filepath.Join(s.Dir, m.ID)
	err := os.MkdirAll(dir, 0o755)
	if err != nil {
		return m, err
	}
	f, err := os.Create(filepath.Join(dir, file))
	if err == nil {
		m.Size, err = io.Copy(f, in)
		err = cmp.Or(err, f.Close())
	}
	if err == nil && m.Size > limit {
		err = errors.New("the file is too large")
	}
	if err == nil {
		err = write(dir, m)
	}
	if err != nil {
		os.RemoveAll(dir)
	}
	return m, err
}

// Update stores what was found out about a flight by reading it.
func (s *Store) Update(m Meta) error { return write(filepath.Join(s.Dir, m.ID), m) }
