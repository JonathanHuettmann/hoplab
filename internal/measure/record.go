// SPDX-License-Identifier: GPL-3.0-or-later

package measure

import (
	"archive/zip"
	"bufio"
	"bytes"
	"cmp"
	"crypto/rand"
	"encoding/csv"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
)

// Format of a recording: a folder with measurement.json and data.csv, described in docs/measure.md.
const Format = "hoplab-measurement/0.1"

const (
	maxBytes = 300 << 20 // of data in one recording
	maxMarks = 1000
	metaFile = "measurement.json"
	dataFile = "data.csv"
)

var header = []string{"time", "seconds", "channel", "value", "unit"}

// Mark is a remark at one moment of the recording.
type Mark struct {
	T    float64 `json:"t"` // seconds after the start
	Text string  `json:"text"`
	Auto bool    `json:"auto"` // written by HopLab, for example when a setting changed
}

// Stats sums up a channel.
type Stats struct {
	Count int     `json:"count"`
	Min   float64 `json:"min"`
	Max   float64 `json:"max"`
	Mean  float64 `json:"mean"`
	SD    float64 `json:"sd"` // standard deviation
	m2    float64
}

func (s *Stats) add(v float64) {
	if s.Count++; s.Count == 1 {
		s.Min, s.Max = v, v
	}
	s.Min, s.Max = min(s.Min, v), max(s.Max, v)
	d := v - s.Mean
	s.Mean += d / float64(s.Count)
	s.m2 += d * (v - s.Mean)
	if s.Count > 1 {
		s.SD = math.Sqrt(s.m2 / float64(s.Count-1))
	}
}

type Recorded struct {
	Channel
	Stats
}

// Meta says everything about a recording except the numbers themselves.
type Meta struct {
	Format    string            `json:"format"`
	ID        string            `json:"id"`
	Name      string            `json:"name"`
	By        string            `json:"by"`
	Note      string            `json:"note"`
	Started   time.Time         `json:"started"`
	Ended     *time.Time        `json:"ended"`
	Seconds   float64           `json:"seconds"`
	Stopped   string            `json:"stopped,omitempty"` // why it ended, if nobody stopped it
	Simulated bool              `json:"simulated"`         // invented values of the pretend board
	Board     string            `json:"board"`
	HopLab    string            `json:"hoplab"`
	Sensors   []string          `json:"sensors"`
	Settings  map[string]string `json:"settings"` // at the start, changes are marks
	Channels  []Recorded        `json:"channels"`
	Marks     []Mark            `json:"marks"`
}

// Table writes values as rows of the recording format.
type Table struct {
	w     *csv.Writer
	start time.Time
}

func NewTable(w io.Writer, start time.Time) *Table {
	t := &Table{csv.NewWriter(w), start}
	t.w.Write(header)
	return t
}

func (t *Table) Add(now time.Time, c Channel, v float64) error {
	d := now.Sub(t.start) // steps of the computer clock do not disturb it
	return t.w.Write([]string{t.start.Add(d).UTC().Format("2006-01-02T15:04:05.000Z"), strconv.FormatFloat(d.Seconds(), 'f', 3, 64),
		c.ID, strconv.FormatFloat(v, 'f', -1, 64), c.Unit})
}

func (t *Table) Flush() error {
	t.w.Flush()
	return t.w.Error()
}

type recorder struct {
	Meta
	dir     string
	file    *os.File
	table   *Table
	index   map[string]int
	flushed time.Time
	saved   time.Time
	size    int64
	count   int
}

func (r *recorder) Write(b []byte) (int, error) {
	n, err := r.file.Write(b)
	r.size += int64(n)
	return n, err
}

// Record starts a recording.
func (l *Lab) Record(name, by, note string) error {
	name = clean(name, 80)
	if name == "" {
		return errors.New("the recording needs a name")
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.st.At == "" {
		return errNoBoard
	}
	if l.rec != nil {
		return ErrBusy
	}
	b := make([]byte, 6)
	rand.Read(b)
	id, now := hex.EncodeToString(b), time.Now()
	dir := filepath.Join(l.Dir, id)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	f, err := os.OpenFile(filepath.Join(dir, dataFile), os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return err
	}
	r := &recorder{dir: dir, file: f, index: map[string]int{}, flushed: now, Meta: Meta{Format: Format, ID: id, Name: name, By: clean(by, 40), Note: text(note),
		Started: now, Simulated: l.st.Pretend, Board: l.st.Board, HopLab: l.Version, Sensors: some(l.st.Found), Settings: maps.Clone(l.st.Settings), Channels: []Recorded{}, Marks: []Mark{}}}
	r.table = NewTable(r, now)
	if err := r.save(now); err != nil {
		f.Close()
		return err
	}
	l.rec = r
	return nil
}

func text(s string) string {
	var lines []string
	for _, one := range strings.Split(strings.ReplaceAll(s, "\r\n", "\n"), "\n") {
		lines = append(lines, clean(one, 1000))
	}
	return strings.TrimSpace(strings.Join(lines[:min(len(lines), 100)], "\n"))
}

// add stores a value. False ends the recording.
func (r *recorder) add(now time.Time, c Channel, v float64) bool {
	i, ok := r.index[c.ID]
	if !ok {
		i = len(r.Channels)
		r.index[c.ID] = i
		r.Channels = append(r.Channels, Recorded{Channel: c})
	}
	r.Channels[i].Digits = max(r.Channels[i].Digits, c.Digits)
	r.Channels[i].add(v)
	r.count++
	err := r.table.Add(now, c, v)
	if err == nil && now.Sub(r.flushed) > time.Second {
		r.flushed = now
		err = r.table.Flush()
	}
	if err == nil && now.Sub(r.saved) > 30*time.Second {
		err = r.save(now)
	}
	if err != nil {
		r.finish(now, "could not write: "+err.Error())
		return false
	}
	if r.size > maxBytes {
		r.finish(now, "the recording has reached its largest size, 300 MB")
		return false
	}
	return true
}

func (r *recorder) mark(now time.Time, s string, auto bool) {
	if len(r.Marks) < maxMarks {
		r.Marks = append(r.Marks, Mark{math.Round(now.Sub(r.Started).Seconds()*1000) / 1000, clean(s, 200), auto})
		r.save(now)
	}
}

func (r *recorder) save(now time.Time) error {
	r.saved = now
	r.Seconds = math.Round(now.Sub(r.Started).Seconds()*1000) / 1000
	return r.Meta.write(r.dir)
}

func (m Meta) write(dir string) error {
	b, err := json.MarshalIndent(m, "", "  ")
	if err != nil {
		return err
	}
	tmp := filepath.Join(dir, "new")
	f, err := os.OpenFile(tmp, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o600)
	if err != nil {
		return err
	}
	_, err = f.Write(append(b, '\n'))
	if err = errors.Join(err, f.Sync(), f.Close()); err != nil {
		return err
	}
	return os.Rename(tmp, filepath.Join(dir, metaFile))
}

func (r *recorder) finish(now time.Time, why string) error {
	end := r.Started.Add(now.Sub(r.Started))
	r.Ended, r.Stopped = &end, why
	return errors.Join(r.table.Flush(), r.file.Sync(), r.file.Close(), r.save(now))
}

func (r *recorder) running(now time.Time) *Running {
	return &Running{ID: r.ID, Name: r.Name, By: r.By, Seconds: now.Sub(r.Started).Seconds(), Count: r.count, Marks: append([]Mark{}, r.Marks...)}
}

// Stop ends the recording and returns its id.
func (l *Lab) Stop() (string, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.rec == nil {
		return "", errRecording
	}
	r := l.rec
	l.rec = nil
	return r.ID, r.finish(time.Now(), "")
}

// Recording tells whether a recording is running.
func (l *Lab) Recording() bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.rec != nil
}

// Mark adds a remark to the running recording.
func (l *Lab) Mark(s string) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.rec == nil {
		return errRecording
	}
	if s = clean(s, 200); s == "" {
		s = fmt.Sprint(1 + len(slices.DeleteFunc(slices.Clone(l.rec.Marks), func(m Mark) bool { return m.Auto })))
	}
	if len(l.rec.Marks) >= maxMarks {
		return errors.New("too many marks")
	}
	l.rec.mark(time.Now(), s, false)
	return nil
}

// ---- finished recordings ----

var (
	recordingID = regexp.MustCompile(`^[0-9a-f]{12}$`)
	ErrUnknown  = errors.New("this recording does not exist")
)

func (l *Lab) read(id string) (Meta, error) {
	var m Meta
	if !recordingID.MatchString(id) {
		return m, ErrUnknown
	}
	b, err := os.ReadFile(filepath.Join(l.Dir, id, metaFile))
	if errors.Is(err, os.ErrNotExist) {
		return m, ErrUnknown
	}
	if err == nil {
		err = json.Unmarshal(b, &m)
	}
	m.ID = id
	return m, err
}

// current makes the file of a running recording complete and returns its state.
func (l *Lab) current(id string) (Meta, bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.rec == nil || l.rec.ID != id {
		return Meta{}, false
	}
	l.rec.table.Flush()
	m := l.rec.Meta
	m.Channels, m.Marks = slices.Clone(m.Channels), slices.Clone(m.Marks)
	m.Seconds = math.Round(time.Since(m.Started).Seconds()*1000) / 1000
	return m, true
}

// Has tells whether a recording exists.
func (l *Lab) Has(id string) bool {
	_, err := l.read(id)
	return err == nil
}

// List returns all recordings, the most recent first.
func (l *Lab) List() []Meta {
	l.repair()
	out := []Meta{}
	list, _ := os.ReadDir(l.Dir)
	for _, e := range list {
		m, running := l.current(e.Name())
		if !running {
			var err error
			if m, err = l.read(e.Name()); err != nil {
				continue
			}
		}
		out = append(out, m)
	}
	slices.SortFunc(out, func(a, b Meta) int { return cmp.Or(b.Started.Compare(a.Started), cmp.Compare(a.ID, b.ID)) })
	return out
}

// repair completes recordings that were cut off, for example by a power failure.
func (l *Lab) repair() {
	l.reading.Lock()
	defer l.reading.Unlock()
	if l.repaired {
		return
	}
	l.repaired = true
	list, _ := os.ReadDir(l.Dir)
	for _, e := range list {
		m, err := l.read(e.Name())
		if _, running := l.current(e.Name()); err != nil || running || m.Ended != nil {
			continue
		}
		known := map[string]Channel{}
		for _, c := range m.Channels {
			known[c.ID] = c.Channel
		}
		index := map[string]int{}
		m.Channels, m.Seconds = []Recorded{}, 0
		l.rows(m.ID, func(t float64, id string, v float64) {
			i, ok := index[id]
			if !ok {
				c, there := known[id]
				if !there {
					c = Describe(id)
				}
				i = len(m.Channels)
				index[id] = i
				m.Channels = append(m.Channels, Recorded{Channel: c})
			}
			m.Channels[i].add(v)
			m.Seconds = max(m.Seconds, t)
		})
		end := m.Started.Add(time.Duration(m.Seconds * float64(time.Second)))
		m.Ended, m.Stopped = &end, "HopLab was interrupted"
		m.write(filepath.Join(l.Dir, m.ID))
	}
}

// rows reads the data of a recording. An incomplete last line is left out.
func (l *Lab) rows(id string, each func(t float64, channel string, v float64)) error {
	f, err := os.Open(filepath.Join(l.Dir, id, dataFile))
	if err != nil {
		return err
	}
	defer f.Close()
	in := bufio.NewReaderSize(f, 1<<16)
	names := map[string]string{} // saves a copy of the name for every row
	for {
		line, err := in.ReadSlice('\n')
		if err == io.EOF {
			return nil
		}
		if err != nil {
			return err
		}
		_, rest, _ := bytes.Cut(line, []byte{','})
		at, rest, _ := bytes.Cut(rest, []byte{','})
		name, rest, _ := bytes.Cut(rest, []byte{','})
		value, _, ok := bytes.Cut(rest, []byte{','})
		if !ok {
			continue
		}
		t, e1 := strconv.ParseFloat(string(at), 64)
		v, e2 := strconv.ParseFloat(string(value), 64)
		if e1 != nil || e2 != nil {
			continue // the header
		}
		n, known := names[string(name)]
		if !known {
			n = string(name)
			names[n] = n
		}
		each(t, n, v)
	}
}

// Curve is a channel ready to draw, with the statistics of the chosen section.
type Curve struct {
	Recorded
	Points [][2]float64 `json:"points"`
}

type bucket struct {
	low, high [2]float64
	used      bool
}

// Curves reads a section of a recording. Long ones are reduced to the lowest and highest value of each step, so that no peak
// gets lost. The statistics always count every value.
func (l *Lab) Curves(id string, from, to float64, steps int) (Meta, []Curve, error) {
	m, running := l.current(id)
	if !running {
		var err error
		if m, err = l.read(id); err != nil {
			return m, nil, err
		}
	}
	if !(to > from) {
		from, to = 0, max(m.Seconds, .001)
	}
	steps = min(max(steps, 50), 4000)
	index, out, fields := map[string]int{}, []Curve{}, [][]bucket{}
	for i, c := range m.Channels {
		index[c.ID] = i
		out = append(out, Curve{Recorded: Recorded{Channel: c.Channel}, Points: [][2]float64{}})
		fields = append(fields, make([]bucket, steps))
	}
	l.reading.Lock()
	err := l.rows(id, func(t float64, name string, v float64) {
		i, ok := index[name]
		if !ok || t < from || t > to {
			return
		}
		out[i].add(v)
		b := &fields[i][min(int((t-from)/(to-from)*float64(steps)), steps-1)]
		p := [2]float64{t, v}
		if !b.used {
			*b = bucket{p, p, true}
		} else if v < b.low[1] {
			b.low = p
		} else if v >= b.high[1] {
			b.high = p
		}
	})
	l.reading.Unlock()
	for i := range out {
		for _, b := range fields[i] {
			if !b.used {
				continue
			}
			first, second := b.low, b.high
			if second[0] < first[0] {
				first, second = second, first
			}
			if out[i].Points = append(out[i].Points, first); second != first {
				out[i].Points = append(out[i].Points, second)
			}
		}
	}
	return m, out, err
}

// Change corrects name and note of a finished recording.
func (l *Lab) Change(id, name, note string) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.rec != nil && l.rec.ID == id {
		return ErrBusy
	}
	m, err := l.read(id)
	if err != nil {
		return err
	}
	if m.Name, m.Note = clean(name, 80), text(note); m.Name == "" {
		return errors.New("the recording needs a name")
	}
	return m.write(filepath.Join(l.Dir, id))
}

// Remove moves a recording to the folder "removed-measurements", from where it can be brought back by hand.
func (l *Lab) Remove(id string) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.rec != nil && l.rec.ID == id {
		return ErrBusy
	}
	if _, err := l.read(id); errors.Is(err, ErrUnknown) {
		return err
	}
	bin := filepath.Join(filepath.Dir(l.Dir), "removed-measurements")
	if err := os.MkdirAll(bin, 0o700); err != nil {
		return err
	}
	return os.Rename(filepath.Join(l.Dir, id), filepath.Join(bin, fmt.Sprintf("%s-%d", id, time.Now().Unix())))
}

// Data writes the numbers as they were recorded, one row for each value.
func (l *Lab) Data(id string, w io.Writer) error {
	if _, running := l.current(id); !running {
		if _, err := l.read(id); err != nil {
			return err
		}
	}
	f, err := os.Open(filepath.Join(l.Dir, id, dataFile))
	if err != nil {
		return err
	}
	defer f.Close()
	_, err = io.Copy(w, f)
	return err
}

// together is how far values may lie apart to share a row of the spreadsheet.
const together = .02

// Sheet writes one column for each channel, for spreadsheets. German ones expect a decimal comma.
func (l *Lab) Sheet(id string, german bool, w io.Writer) error {
	m, running := l.current(id)
	if !running {
		var err error
		if m, err = l.read(id); err != nil {
			return err
		}
	}
	io.WriteString(w, "\ufeff") // tells Excel that this is UTF-8
	out := csv.NewWriter(w)
	number := func(v float64, digits int) string { return strconv.FormatFloat(v, 'f', digits, 64) }
	if german {
		out.Comma = ';'
		number = func(v float64, digits int) string {
			return strings.Replace(strconv.FormatFloat(v, 'f', digits, 64), ".", ",", 1)
		}
	}
	head, index := []string{"time", "seconds"}, map[string]int{}
	if german {
		head = []string{"Zeit", "Sekunden"}
	}
	for i, c := range m.Channels {
		index[c.ID] = i + 2
		name := c.Name.EN
		if german {
			name = c.Name.DE
		}
		if c.Sensor != "" {
			name = c.Sensor + ": " + name
		}
		if c.Unit != "" {
			name += " (" + c.Unit + ")"
		}
		head = append(head, name)
	}
	out.Write(head)
	row, at := make([]string, len(head)), math.Inf(-1)
	flush := func() {
		if row[1] != "" {
			out.Write(row)
			clear(row)
		}
	}
	err := l.rows(id, func(t float64, name string, v float64) {
		i, ok := index[name]
		if !ok {
			return
		}
		if t-at > together || row[i] != "" {
			flush()
			at = t
			row[0] = m.Started.Add(time.Duration(t * float64(time.Second))).Local().Format("2006-01-02 15:04:05")
			row[1] = number(t, 3)
		}
		row[i] = number(v, -1)
	})
	flush()
	out.Flush()
	return errors.Join(err, out.Error())
}

// Package writes everything about a recording as one zip file.
func (l *Lab) Package(id string, german bool, w io.Writer) error {
	m, running := l.current(id)
	if !running {
		var err error
		if m, err = l.read(id); err != nil {
			return err
		}
	}
	z := zip.NewWriter(w)
	add := func(name string, f func(io.Writer) error) error {
		o, err := z.CreateHeader(&zip.FileHeader{Name: name, Method: zip.Deflate, Modified: m.Started})
		if err != nil {
			return err
		}
		return f(o)
	}
	return errors.Join(
		add(metaFile, func(o io.Writer) error {
			e := json.NewEncoder(o)
			e.SetIndent("", "  ")
			return e.Encode(m)
		}),
		add(dataFile, func(o io.Writer) error { return l.Data(id, o) }),
		add("spreadsheet.csv", func(o io.Writer) error { return l.Sheet(id, german, o) }),
		z.Close())
}

// FileName makes a name for downloads.
func (l *Lab) FileName(id string) string {
	m, running := l.current(id)
	if !running {
		m, _ = l.read(id)
	}
	name := strings.Trim(regexp.MustCompile(`[^A-Za-z0-9]+`).ReplaceAllString(m.Name, "-"), "-")
	if name == "" {
		name = "measurement"
	}
	return name + "-" + m.Started.Local().Format("2006-01-02-1504")
}
