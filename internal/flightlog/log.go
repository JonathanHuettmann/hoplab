// SPDX-License-Identifier: GPL-3.0-or-later

// Package flightlog keeps every value a flight controller sends, records it in the usual telemetry format (tlog)
// and opens recordings again, also the ones from the memory card of the flight controller.
package flightlog

import (
	"math"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"sync"
	"unicode"

	"github.com/bluenviron/gomavlib/v4/pkg/message"
)

// Table holds one kind of message. All its fields share the times.
type Table struct {
	Name  string
	Names []string
	Texts map[string]string // last values that are no numbers
	Units []string          // only recordings of the flight controller say them
	T     []float64         // s since the start of the recording
	V     [][]float64       // one column per field
}

// Log is a flight in memory. It may grow while others read it.
type Log struct {
	mu     sync.RWMutex
	tables map[string]*Table
	rows   int
	Full   bool // no more room, only the recording on disk goes on

	reception reception // only used by the one who adds messages
}

// maxRows is roughly four hours of a talkative flight controller, or 200 MB.
const maxRows = 2_000_000

func New() *Log { return &Log{tables: map[string]*Table{}} }

// Add appends a row. The names must be the same every time.
func (l *Log) Add(name string, t float64, names []string, values []float64) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.rows >= maxRows {
		l.Full = true
		return
	}
	b := l.tables[name]
	if b == nil {
		if len(l.tables) >= 1000 {
			return
		}
		b = &Table{Name: name, Names: slices.Clone(names), V: make([][]float64, len(names)), Texts: map[string]string{}}
		l.tables[name] = b
	}
	if len(b.Names) != len(names) || len(values) != len(names) {
		return
	}
	if n := len(b.T); n > 0 && t < b.T[n-1] { // the clock went back
		t = b.T[n-1]
	}
	b.T = append(b.T, t)
	for i, v := range values {
		b.V[i] = append(b.V[i], v)
	}
	l.rows++
}

func (l *Log) text(name, field, value string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if b := l.tables[name]; b != nil {
		b.Texts[field] = value
	}
}

// Message adds a MAVLink message. Messages about one of several things, for example of the second battery, get their own table.
func (l *Log) Message(t float64, m message.Message) {
	name := nameOf(m)
	if name == "" {
		return
	}
	k := kindOf(reflect.TypeOf(m).Elem())
	v := reflect.ValueOf(m).Elem()
	if k.which >= 0 {
		if f := v.Field(k.which); f.Kind() == reflect.String {
			name += " " + f.String()
		} else {
			name += " " + strconv.FormatUint(f.Uint(), 10)
		}
	}
	values := make([]float64, 0, len(k.names))
	for _, f := range k.fields {
		x := v.Field(f.index)
		if f.at >= 0 {
			x = x.Index(f.at)
		}
		values = append(values, number(x))
	}
	if len(values) > 0 {
		l.Add(name, t, k.names, values)
	}
	for _, f := range k.texts {
		l.text(name, f.name, v.Field(f.index).String())
	}
}

func number(x reflect.Value) float64 {
	switch {
	case x.CanInt():
		return float64(x.Int())
	case x.CanUint():
		return float64(x.Uint())
	case x.CanFloat():
		return x.Float()
	}
	return math.NaN()
}

type field struct {
	index, at int
	name      string
}

// kind is the layout of a message.
type kind struct {
	fields []field
	names  []string
	texts  []field
	which  int // field that says which battery, sensor or value the message is about
}

var kinds sync.Map

// These say what a message is about if a message has them first. A plain "id" counts only where several senders of one
// kind are usual.
var which = map[string]string{"NAMED_VALUE_FLOAT": "name", "NAMED_VALUE_INT": "name", "DEBUG_VECT": "name", "BATTERY_STATUS": "id", "DISTANCE_SENSOR": "id",
	"RANGEFINDER": "", "ESC_INFO": "index", "ESC_STATUS": "index", "EFI_STATUS": "", "MAG_CAL_PROGRESS": "compass_id", "MAG_CAL_REPORT": "compass_id", "PARAM_VALUE": "-", "DEBUG": "ind", "SERVO_OUTPUT_RAW": "port"}

func kindOf(t reflect.Type) kind {
	if k, ok := kinds.Load(t); ok {
		return k.(kind)
	}
	k := kind{which: -1}
	name := snake(strings.TrimPrefix(t.Name(), "Message"))
	for i := range t.NumField() {
		f := t.Field(i)
		n := strings.ToLower(snake(f.Name))
		if s := f.Tag.Get("mavname"); s != "" {
			n = s
		}
		switch {
		case n == which[name]:
			k.which = i
		case f.Type.Kind() == reflect.String:
			k.texts = append(k.texts, field{i, -1, n})
		case f.Type.Kind() == reflect.Array:
			if f.Type.Len() > 20 { // raw bytes
				continue
			}
			for j := range f.Type.Len() {
				k.fields = append(k.fields, field{i, j, n + "[" + strconv.Itoa(j) + "]"})
			}
		default:
			k.fields = append(k.fields, field{i, -1, n})
		}
	}
	for _, f := range k.fields {
		k.names = append(k.names, f.name)
	}
	kinds.Store(t, k)
	return k
}

// nameOf is the MAVLink name of a message, empty for ones that are no measurements.
func nameOf(m message.Message) string {
	n := snake(strings.TrimPrefix(reflect.TypeOf(m).Elem().Name(), "Message"))
	if which[n] == "-" || n == "RAW" || strings.HasPrefix(n, "LOG_") || strings.HasPrefix(n, "FILE_TRANSFER") {
		return ""
	}
	return n
}

// snake turns GpsRawInt into GPS_RAW_INT and Imu2 into IMU2, like the definition of MAVLink.
func snake(s string) string {
	var b strings.Builder
	r := []rune(s)
	for i, c := range r {
		if i > 0 && unicode.IsUpper(c) {
			b.WriteByte('_')
		}
		b.WriteRune(unicode.ToUpper(c))
	}
	return b.String()
}

// Latest is one value as it is now.
type Latest struct {
	Key   string  `json:"key"` // table and field, for example ATTITUDE.roll
	Value float64 `json:"value"`
	Age   float64 `json:"age"`  // s before now
	Rate  float64 `json:"rate"` // values per second, over the last ones
	Text  string  `json:"text,omitempty"`
	Unit  string  `json:"unit,omitempty"`
}

// At lists every value as it was at that time, sorted by name.
func (l *Log) At(now float64) []Latest {
	l.mu.RLock()
	defer l.mu.RUnlock()
	out := []Latest{}
	for name, b := range l.tables {
		n, _ := slices.BinarySearch(b.T, math.Nextafter(now, math.Inf(1)))
		if n == 0 {
			continue
		}
		rate := 0.
		if m := min(n, 20); m > 1 && b.T[n-1] > b.T[n-m] {
			rate = float64(m-1) / (b.T[n-1] - b.T[n-m])
		}
		age := max(0, now-b.T[n-1])
		for i, f := range b.Names {
			if v := b.V[i][n-1]; !math.IsNaN(v) && !math.IsInf(v, 0) {
				x := Latest{Key: name + "." + f, Value: v, Age: age, Rate: rate}
				if i < len(b.Units) {
					x.Unit = b.Units[i]
				}
				out = append(out, x)
			}
		}
		for f, t := range b.Texts {
			out = append(out, Latest{Key: name + "." + f, Text: t, Age: age, Rate: rate})
		}
	}
	slices.SortFunc(out, func(a, b Latest) int { return strings.Compare(a.Key, b.Key) })
	return out
}

// Curve is a section of one value: at most the lowest and highest of each step, so no peak gets lost.
func (l *Log) Curve(key string, from, to float64, steps int) [][2]float64 {
	out := [][2]float64{}
	at := strings.LastIndex(key, ".")
	if at < 0 || to < from {
		return out
	}
	l.mu.RLock()
	defer l.mu.RUnlock()
	b := l.tables[key[:at]]
	if b == nil {
		return out
	}
	c := slices.Index(b.Names, key[at+1:])
	if c < 0 {
		return out
	}
	i, _ := slices.BinarySearch(b.T, from)
	j, _ := slices.BinarySearch(b.T, math.Nextafter(to, math.Inf(1)))
	if steps < 1 {
		steps = 600
	}
	steps = min(steps, 5000)
	bad := func(v float64) bool { return math.IsNaN(v) || math.IsInf(v, 0) }
	if j-i <= 2*steps {
		for ; i < j; i++ {
			if v := b.V[c][i]; !bad(v) {
				out = append(out, [2]float64{b.T[i], v})
			}
		}
		return out
	}
	// Steps lie on a fixed raster, so a live curve does not flicker
	w := (to - from) / float64(steps)
	for i < j {
		slot, lo, hi := math.Floor(b.T[i]/w), -1, -1
		for ; i < j && math.Floor(b.T[i]/w) == slot; i++ {
			v := b.V[c][i]
			if bad(v) {
				continue
			}
			if lo < 0 || v < b.V[c][lo] {
				lo = i
			}
			if hi < 0 || v > b.V[c][hi] {
				hi = i
			}
		}
		if lo < 0 {
			continue
		}
		p, q := min(lo, hi), max(lo, hi)
		out = append(out, [2]float64{b.T[p], b.V[c][p]})
		if p != q {
			out = append(out, [2]float64{b.T[q], b.V[c][q]})
		}
	}
	return out
}

func (l *Log) Has(name string) bool {
	l.mu.RLock()
	defer l.mu.RUnlock()
	return l.tables[name] != nil
}

// Columns returns the times and the wanted columns of a table, or nil if one is missing. Only for logs that do not grow.
func (l *Log) Columns(name string, fields ...string) [][]float64 {
	l.mu.RLock()
	defer l.mu.RUnlock()
	b := l.tables[name]
	if b == nil {
		return nil
	}
	out := [][]float64{b.T}
	for _, f := range fields {
		i := slices.Index(b.Names, f)
		if i < 0 {
			return nil
		}
		out = append(out, b.V[i])
	}
	return out
}

// Follow returns a function for the values at growing times, 0 as long as there are none.
func (l *Log) Follow(name string, fields ...string) func(t float64) []float64 {
	c, now, i := l.Columns(name, fields...), make([]float64, len(fields)), 0
	return func(t float64) []float64 {
		for ; c != nil && i < len(c[0]) && c[0][i] <= t; i++ {
			for k := range now {
				if v := c[k+1][i]; !math.IsNaN(v) {
					now[k] = v
				}
			}
		}
		return now
	}
}

// End is the time of the last value.
func (l *Log) End() float64 {
	l.mu.RLock()
	defer l.mu.RUnlock()
	end := 0.
	for _, b := range l.tables {
		end = max(end, b.T[len(b.T)-1])
	}
	return end
}
