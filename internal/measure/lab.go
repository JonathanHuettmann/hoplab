// SPDX-License-Identifier: GPL-3.0-or-later

// Package measure reads a sensor board without a rocket, shows its values live and records them.
// Boards and recordings are described in docs/measure.md.
package measure

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"maps"
	"math"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"go.bug.st/serial"

	"github.com/JonathanHuettmann/hoplab/internal/rocket"
	"github.com/JonathanHuettmann/hoplab/parts"
)

const (
	keep        = 10 * time.Minute // of live values
	maxKept     = 40000
	maxChannels = 64
	maxSensors  = 16
)

// Channel is one kind of number the board sends.
type Channel struct {
	ID     string      `json:"id"`     // as sent, for example sht4x.temp
	Device string      `json:"device"` // sht4x, or sht4x_2 for the second one. Empty for boards that send plain names
	Sensor string      `json:"sensor"` // name for people
	Name   rocket.Text `json:"name"`
	Unit   string      `json:"unit"`
	Digits int         `json:"digits"` // after the decimal point
}

// Live is a channel with its latest value.
type Live struct {
	Channel
	Last  float64 `json:"last"`
	Age   float64 `json:"age"`   // seconds since the latest value
	Every float64 `json:"every"` // seconds between two values, 0 if unknown
	at    float64
}

// Sample is channel number, time in seconds and value. An array keeps the messages short.
type Sample [3]float64

// State is what all browsers see. There is one board and one recording for everybody.
type State struct {
	Session   int               `json:"session"` // grows with every connection
	At        string            `json:"at"`      // port, empty without a board
	Pretend   bool              `json:"pretend"`
	Open      bool              `json:"open"`
	Error     string            `json:"error"`
	Board     string            `json:"board"` // how the board introduces itself
	Found     []string          `json:"found"`
	Missing   []string          `json:"missing"`
	Wanted    []string          `json:"wanted"` // empty: the board takes what it recognises
	Settings  map[string]string `json:"settings"`
	Channels  []Live            `json:"channels"`
	Now       float64           `json:"now"`
	Recording *Running          `json:"recording"`
}

// Running describes the recording that is going on.
type Running struct {
	ID      string  `json:"id"`
	Name    string  `json:"name"`
	By      string  `json:"by"`
	Seconds float64 `json:"seconds"`
	Count   int     `json:"count"`
	Marks   []Mark  `json:"marks"`
	Start   float64 `json:"start"` // on the clock of the samples
}

// Lab is the sensor board on the desk together with its recordings.
type Lab struct {
	Dir     string // recordings
	Version string

	mu       sync.Mutex
	base     time.Time
	st       State
	index    map[string]int
	ring     []Sample
	first    int         // number of the first sample in the ring
	out      chan string // lines for the board
	cancel   context.CancelFunc
	done     chan struct{} // closed when the port is free again
	rec      *recorder
	pull     atomic.Uint64
	reading  sync.Mutex // one evaluation of a file at a time
	repaired bool
}

func New(dir, version string) *Lab {
	return &Lab{Dir: dir, Version: version, base: time.Now()}
}

var (
	ErrBusy      = errors.New("a recording is running. Stop it first")
	errNoBoard   = errors.New("no sensor board connected")
	errRecording = errors.New("no recording is running")
)

// Serial connects a board on a USB port.
func (l *Lab) Serial(port string) error {
	open := func() (io.ReadWriteCloser, error) {
		p, err := serial.Open(port, &serial.Mode{BaudRate: 115200})
		if err != nil {
			return nil, err
		}
		p.SetDTR(true) // boards with their own USB wait for it
		return p, nil
	}
	return l.connect(port, false, open)
}

// Pretend connects a simulated board, to try everything without hardware.
func (l *Lab) Pretend() error {
	return l.connect("pretend", true, func() (io.ReadWriteCloser, error) { return newPretender(&l.pull), nil })
}

func (l *Lab) connect(at string, pretend bool, open func() (io.ReadWriteCloser, error)) error {
	if err := l.End(); err != nil { // frees the port
		return err
	}
	p, err := open()
	if err != nil {
		return err
	}
	ctx, cancel := context.WithCancel(context.Background())
	l.mu.Lock()
	n := l.st.Session + 1
	l.st = State{Session: n, At: at, Pretend: pretend, Settings: map[string]string{}}
	done := make(chan struct{})
	l.index, l.ring, l.first, l.cancel, l.done = map[string]int{}, nil, 0, cancel, done
	l.mu.Unlock()
	go func() {
		defer close(done)
		l.run(ctx, n, p, open)
	}()
	return nil
}

// run reads the board until it is disconnected, and opens the port again after the cable was unplugged.
func (l *Lab) run(ctx context.Context, n int, p io.ReadWriteCloser, open func() (io.ReadWriteCloser, error)) {
	for lost := false; ; {
		if p != nil {
			stop := context.AfterFunc(ctx, func() { p.Close() })
			l.opened(n, p, lost)
			in := bufio.NewScanner(p)
			in.Buffer(make([]byte, 512), 4096)
			for in.Scan() {
				l.line(n, strings.TrimSpace(in.Text()), time.Now())
			}
			stop()
			p.Close()
			if ctx.Err() != nil {
				return
			}
			l.closed(n)
			lost = true
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(time.Second):
		}
		var err error
		if p, err = open(); err != nil {
			p = nil
			l.failed(n, err)
		}
	}
}

func (l *Lab) opened(n int, p io.Writer, again bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.st.Session != n {
		return
	}
	l.out = make(chan string, 64)
	go func(lines <-chan string) {
		for s := range lines {
			io.WriteString(p, s) // an unplugged board shows up when reading
		}
	}(l.out)
	l.st.Open, l.st.Error = true, ""
	l.st.Found, l.st.Missing = nil, nil
	// A board that was unplugged has forgotten its settings
	lines := []string{}
	if len(l.st.Wanted) > 0 {
		lines = append(lines, "sensors="+strings.Join(l.st.Wanted, ","))
	}
	for _, k := range slices.Sorted(maps.Keys(l.st.Settings)) {
		lines = append(lines, k+"="+l.st.Settings[k])
	}
	l.tell(append(lines, "?")...)
	if again && l.rec != nil {
		l.rec.mark(time.Now(), "board connected again", true)
	}
}

func (l *Lab) closed(n int) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.st.Session != n {
		return
	}
	l.hush()
	l.st.Open, l.st.Error = false, "the board is unplugged"
	if l.rec != nil {
		l.rec.mark(time.Now(), "connection to the board lost", true)
	}
}

func (l *Lab) failed(n int, err error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.st.Session == n {
		l.st.Error = err.Error()
	}
}

// tell sends lines in their order without waiting for the board. The caller holds the lock.
func (l *Lab) tell(lines ...string) {
	if l.out == nil {
		return // they are sent when the board is back
	}
	select {
	case l.out <- strings.Join(lines, "\n") + "\n":
	default: // the board does not listen
	}
}

// hush ends the sending. The caller holds the lock.
func (l *Lab) hush() {
	if l.out != nil {
		close(l.out)
		l.out = nil
	}
}

// End disconnects the board and waits until its port is free.
func (l *Lab) End() error {
	l.mu.Lock()
	if l.rec != nil {
		l.mu.Unlock()
		return ErrBusy
	}
	done := l.done
	l.done = nil
	if l.cancel != nil {
		l.cancel()
		l.cancel = nil
	}
	l.hush()
	l.st = State{Session: l.st.Session + 1} // a line that was already on its way belongs to no board any more
	l.index, l.ring, l.first = nil, nil, 0
	l.mu.Unlock()
	if done != nil {
		select {
		case <-done:
		case <-time.After(2 * time.Second):
		}
	}
	return nil
}

// Close ends the program: a running recording is completed.
func (l *Lab) Close() {
	l.mu.Lock()
	if l.rec != nil {
		l.rec.finish(time.Now(), "HopLab was closed")
		l.rec = nil
	}
	l.mu.Unlock()
	l.End()
}

// Value is one number of a line.
type Value struct {
	ID     string
	Number float64
	Digits int
}

var (
	pair    = regexp.MustCompile(`^([a-z][a-z0-9_]*(?:\.[a-z0-9_]+)?)=(-?[0-9]+(?:\.([0-9]+))?(?:e[-+]?[0-9]+)?)$`)
	sensor  = regexp.MustCompile(`^# (lost )?([a-z][a-z0-9]*(?:_[0-9]+)?) (?:at 0x[0-9a-f]+|on its own pins)$`)
	missing = regexp.MustCompile(`^# ([a-z][a-z0-9]*) is missing$`)
	setting = regexp.MustCompile(`^([a-z][a-z0-9]*)(?:_[2-9])?\.[a-z]{1,20}$`)
)

const greeting = "# HopLab sensor board "

// Parse reads the values of a line: name=number, several are separated by spaces. Capital letters are accepted.
func Parse(line string) []Value {
	if strings.HasPrefix(line, "#") {
		return nil
	}
	var out []Value
	for _, f := range strings.Fields(strings.ToLower(line)) {
		m := pair.FindStringSubmatch(f)
		if m == nil || len(m[1]) > 60 {
			continue
		}
		if v, err := strconv.ParseFloat(m[2], 64); err == nil {
			out = append(out, Value{m[1], v, min(len(m[3]), 4)})
		}
	}
	return out
}

func (l *Lab) line(n int, line string, now time.Time) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.st.Session != n {
		return
	}
	if strings.HasPrefix(line, "#") {
		l.note(line)
		return
	}
	t := now.Sub(l.base).Seconds()
	for _, v := range Parse(line) {
		i, known := l.index[v.ID]
		if !known {
			if len(l.st.Channels) >= maxChannels {
				continue
			}
			i = len(l.st.Channels)
			l.index[v.ID] = i
			l.st.Channels = append(l.st.Channels, Live{Channel: Describe(v.ID)})
		}
		c := &l.st.Channels[i]
		if known {
			if d := t - c.at; c.Every == 0 {
				c.Every = d
			} else {
				c.Every += (d - c.Every) / 10
			}
		}
		c.Last, c.at, c.Digits = v.Number, t, max(c.Digits, v.Digits)
		l.ring = append(l.ring, Sample{float64(i), t, v.Number})
		if l.rec != nil && !l.rec.add(now, c.Channel, v.Number) {
			l.rec = nil // full or the disk failed, the recording says why
		}
	}
	drop := max(0, len(l.ring)-maxKept)
	for drop < len(l.ring) && t-l.ring[drop][1] > keep.Seconds() {
		drop++
	}
	l.ring, l.first = l.ring[drop:], l.first+drop
}

// note reads the lines the board writes for people.
func (l *Lab) note(line string) {
	if strings.HasPrefix(line, greeting) { // the list of all sensors follows
		l.st.Board = clean(strings.TrimPrefix(line, "# "), 80)
		l.st.Found, l.st.Missing = nil, nil
		return
	}
	if m := sensor.FindStringSubmatch(line); m != nil {
		l.st.Found = slices.DeleteFunc(l.st.Found, func(s string) bool { return s == m[2] })
		if m[1] == "" && len(l.st.Found) < maxSensors*2 {
			l.st.Found = append(l.st.Found, m[2])
			slices.Sort(l.st.Found)
		} else if m[1] != "" && l.rec != nil {
			l.rec.mark(time.Now(), "sensor lost: "+m[2], true)
		}
		kind, _, _ := strings.Cut(m[2], "_")
		l.st.Missing = slices.DeleteFunc(l.st.Missing, func(s string) bool { return s == kind })
		return
	}
	if m := missing.FindStringSubmatch(line); m != nil && !slices.Contains(l.st.Missing, m[1]) && len(l.st.Missing) < maxSensors {
		l.st.Missing = append(l.st.Missing, m[1])
	}
}

// Set changes a setting of a sensor, for example sht4x.interval.
func (l *Lab) Set(id string, value float64) error {
	m := setting.FindStringSubmatch(id)
	if m == nil {
		return errors.New("unknown setting")
	}
	if _, ok := parts.Drivers[m[1]]; !ok {
		return errors.New("unknown sensor")
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.st.At == "" {
		return errNoBoard
	}
	if _, ok := l.st.Settings[id]; !ok && len(l.st.Settings) >= 64 {
		return errors.New("too many settings")
	}
	v := strconv.FormatFloat(value, 'f', -1, 64)
	l.st.Settings[id] = v
	l.tell(id + "=" + v)
	if l.rec != nil {
		l.rec.mark(time.Now(), id+"="+v, true)
	}
	return nil
}

// Sensors tells the board exactly what to read. An empty list lets it take what it recognises.
func (l *Lab) Sensors(list []string) error {
	if len(list) > maxSensors {
		return fmt.Errorf("at most %d sensors", maxSensors)
	}
	for _, id := range list {
		if _, ok := parts.Drivers[id]; !ok {
			return fmt.Errorf("unknown sensor %q", clean(id, 30))
		}
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.st.At == "" {
		return errNoBoard
	}
	l.st.Wanted = slices.Clone(list)
	line := "sensors=" + strings.Join(list, ",")
	l.tell(line, "?")
	if l.rec != nil {
		l.rec.mark(time.Now(), line, true)
	}
	return nil
}

// Pull puts a force in N on the load cell of a simulated board. It changes nothing on a real one.
func (l *Lab) Pull(n float64) { l.pull.Store(math.Float64bits(n)) }

// Force is the latest value of a calibrated load cell in N and its age in s. pretend tells that the board is simulated.
func (l *Lab) Force() (n, age float64, pretend, ok bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	for _, c := range l.st.Channels {
		if c.Unit != "N" || !l.st.Open {
			continue
		}
		if a := time.Since(l.base).Seconds() - c.at; !ok || a < age {
			n, age, ok = c.Last, a, true
		}
	}
	return n, age, l.st.Pretend, ok
}

// Look returns the state and the samples from number after on, if they belong to the same session.
func (l *Lab) Look(session, after int) (State, []Sample, int) {
	l.mu.Lock()
	defer l.mu.Unlock()
	st, now := l.st, time.Now()
	st.Now = now.Sub(l.base).Seconds()
	st.Found, st.Missing, st.Wanted = some(st.Found), some(st.Missing), some(st.Wanted)
	st.Settings = maps.Clone(st.Settings)
	st.Channels = append([]Live{}, st.Channels...)
	for i := range st.Channels {
		st.Channels[i].Age = st.Now - st.Channels[i].at
	}
	if l.rec != nil {
		st.Recording = l.rec.running(now)
		st.Recording.Start = l.rec.Started.Sub(l.base).Seconds()
	}
	if session != st.Session {
		after = 0
	}
	from := min(max(after, l.first), l.first+len(l.ring))
	return st, append([]Sample{}, l.ring[from-l.first:]...), l.first + len(l.ring)
}

func some(l []string) []string { return append([]string{}, l...) }

// Describe finds name and unit of a value in the part library.
func Describe(id string) Channel {
	device, key, ok := strings.Cut(id, ".")
	if !ok {
		return Channel{ID: id, Name: rocket.Text{DE: id, EN: id}}
	}
	c := Channel{ID: id, Device: device, Sensor: device, Name: rocket.Text{DE: key, EN: key}}
	driver, number, second := strings.Cut(device, "_")
	list, _ := parts.Load(parts.Dir())
	var names []string
	for _, p := range list {
		if p.Driver != driver || !p.Library {
			continue
		}
		names = append(names, p.Name.EN)
		for _, s := range p.Signals {
			if s.ID == key {
				c.Name, c.Unit = s.Name, s.Unit
			}
		}
	}
	if len(names) > 0 {
		c.Sensor = strings.Join(names, " / ")
	}
	if second {
		c.Sensor += " (" + number + ")"
	}
	if key == "counts" {
		c.Name = rocket.Text{DE: "Rohwert, nicht kalibriert", EN: "Raw value, not calibrated"}
	}
	return c
}

// clean removes control characters and limits the length.
func clean(s string, most int) string {
	r := []rune(strings.TrimSpace(strings.Map(func(r rune) rune {
		if r < 32 || r == 127 {
			return ' '
		}
		return r
	}, s)))
	return string(r[:min(len(r), most)])
}
