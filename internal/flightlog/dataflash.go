// SPDX-License-Identifier: GPL-3.0-or-later

package flightlog

import (
	"bufio"
	"encoding/binary"
	"errors"
	"io"
	"math"
	"slices"
	"strconv"
	"strings"
)

// The flight controller records on its memory card in a format that describes itself: FMT messages say how the others are
// built, FMTU, UNIT and MULT say what the numbers mean. See https://ardupilot.org/dev/docs/code-overview-adding-a-new-log-message.html

type shape struct {
	name   string
	size   int
	format string
	labels []string
	units  string
	mults  string

	names    []string // numbers only
	unit     []string
	factor   []float64
	which    int // column that says which sensor
	prepared bool
}

var sizes = map[byte]int{'a': 64, 'b': 1, 'B': 1, 'h': 2, 'H': 2, 'i': 4, 'I': 4, 'f': 4, 'd': 8, 'n': 4, 'N': 16, 'Z': 64, 'c': 2, 'C': 2, 'e': 4, 'E': 4, 'L': 4, 'M': 1, 'q': 8, 'Q': 8, 'g': 2}

// Remark is a text in a recording.
type Remark struct {
	T    float64
	Text string
}

// ReadOnBoard reads a recording of the flight controller (.bin). It returns the texts the flight controller wrote and
// its settings at the start.
func ReadOnBoard(r io.Reader) (log *Log, remarks []Remark, settings map[string]float64, err error) {
	log, settings = New(), map[string]float64{}
	in := bufio.NewReaderSize(r, 1<<16)
	shapes := map[byte]*shape{0x80: {name: "FMT", size: 89}}
	units, mults := map[byte]string{}, map[byte]float64{}
	start, now := math.NaN(), 0.
	for {
		h, err := in.Peek(3)
		if err != nil {
			break
		}
		kind := h[2] // the next Peek may move the buffer
		s := shapes[kind]
		if h[0] != 0xA3 || h[1] != 0x95 || s == nil {
			in.Discard(1)
			continue
		}
		b, err := in.Peek(s.size)
		if err != nil {
			in.Discard(1)
			continue
		}
		b = slices.Clone(b[3:])
		in.Discard(s.size)
		if kind == 0x80 {
			n := &shape{name: word(b[2:6]), size: int(b[1]), format: word(b[6:22]), labels: strings.Split(word(b[22:86]), ","), which: -1}
			want := 3
			for i := range n.format {
				want += sizes[n.format[i]]
			}
			if b[0] != 0x80 && want == n.size && len(n.labels) == len(n.format) && n.name != "" {
				shapes[b[0]] = n
			}
			continue
		}
		numbers, texts := s.values(b)
		at := func(label string) float64 { // of a column, NaN if there is none
			if i := slices.Index(s.labels, label); i >= 0 {
				return numbers[i]
			}
			return math.NaN()
		}
		if t := at("TimeUS") / 1e6; !math.IsNaN(t) {
			if math.IsNaN(start) {
				start = t
			}
			if t -= start; t >= 0 && t < 1e6 {
				now = t
			}
		}
		switch s.name {
		case "UNIT":
			units[byte(at("Id"))] = texts["Label"]
			continue
		case "MULT":
			mults[byte(at("Id"))] = at("Mult")
			continue
		case "FMTU":
			if o := shapes[byte(at("FmtType"))]; o != nil {
				o.units, o.mults = texts["UnitIds"], texts["MultIds"]
			}
			continue
		case "PARM":
			if v := at("Value"); texts["Name"] != "" && !math.IsNaN(v) {
				settings[texts["Name"]] = v
			}
			continue
		case "MSG":
			if len(remarks) < 20000 {
				remarks = append(remarks, Remark{now, texts["Message"]})
			}
			continue
		}
		if !s.prepared {
			s.prepare(units, mults)
		}
		name, row, k := s.name, make([]float64, 0, len(s.names)), 0
		if s.which >= 0 {
			name += " " + strconv.Itoa(int(numbers[s.which]))
		}
		for i, v := range numbers {
			if s.number(i) {
				row = append(row, v*s.factor[k])
				k++
			}
		}
		if len(row) == 0 {
			continue
		}
		log.Add(name, now, s.names, row)
		log.unit(name, s.unit)
	}
	if len(log.tables) == 0 {
		return nil, nil, nil, errors.New("this is not a recording of a flight controller")
	}
	return log, remarks, settings, nil
}

func (l *Log) unit(name string, units []string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if b := l.tables[name]; b != nil {
		b.Units = units
	}
}

// number tells whether a column holds a measured number.
func (s *shape) number(i int) bool {
	return i != s.which && s.labels[i] != "TimeUS" && !strings.ContainsRune("nNZa", rune(s.format[i]))
}

func (s *shape) prepare(units map[byte]string, mults map[byte]float64) {
	s.prepared = true
	for i := range s.format {
		if i < len(s.units) && s.units[i] == '#' {
			s.which = i
		}
	}
	for i, l := range s.labels {
		if !s.number(i) {
			continue
		}
		unit, factor := "", 1.
		if i < len(s.units) && s.units[i] != '-' && s.units[i] != '?' {
			unit = units[s.units[i]]
		}
		// The formats c, C, e, E and L contain their factor already
		if i < len(s.mults) && !strings.ContainsRune("cCeELfdg", rune(s.format[i])) {
			if m := mults[s.mults[i]]; m != 0 && !math.IsNaN(m) {
				factor = m
			}
		}
		s.names, s.unit, s.factor = append(s.names, l), append(s.unit, unit), append(s.factor, factor)
	}
}

func word(b []byte) string {
	if i := slices.Index(b, 0); i >= 0 {
		b = b[:i]
	}
	return strings.ToValidUTF8(string(b), "?")
}

func (s *shape) values(b []byte) ([]float64, map[string]string) {
	numbers, texts := make([]float64, len(s.format)), map[string]string{}
	le := binary.LittleEndian
	for i := range s.format {
		v, f := math.NaN(), s.format[i]
		switch f {
		case 'b':
			v = float64(int8(b[0]))
		case 'B', 'M':
			v = float64(b[0])
		case 'h':
			v = float64(int16(le.Uint16(b)))
		case 'H':
			v = float64(le.Uint16(b))
		case 'c':
			v = float64(int16(le.Uint16(b))) / 100
		case 'C':
			v = float64(le.Uint16(b)) / 100
		case 'g':
			v = half(le.Uint16(b))
		case 'i':
			v = float64(int32(le.Uint32(b)))
		case 'I':
			v = float64(le.Uint32(b))
		case 'e':
			v = float64(int32(le.Uint32(b))) / 100
		case 'E':
			v = float64(le.Uint32(b)) / 100
		case 'L':
			v = float64(int32(le.Uint32(b))) / 1e7
		case 'f':
			v = float64(math.Float32frombits(le.Uint32(b)))
		case 'd':
			v = math.Float64frombits(le.Uint64(b))
		case 'q':
			v = float64(int64(le.Uint64(b)))
		case 'Q':
			v = float64(le.Uint64(b))
		case 'n', 'N', 'Z':
			texts[s.labels[i]] = word(b[:sizes[f]])
		}
		numbers[i] = v
		b = b[sizes[f]:]
	}
	return numbers, texts
}

// half converts a number of 16 bits.
func half(x uint16) float64 {
	sign, e, m := 1., int(x>>10&31), float64(x&1023)
	if x>>15 == 1 {
		sign = -1
	}
	switch e {
	case 0:
		return sign * m * math.Pow(2, -24)
	case 31:
		if m != 0 {
			return math.NaN()
		}
		return sign * math.Inf(1)
	}
	return sign * (1 + m/1024) * math.Pow(2, float64(e-15))
}
