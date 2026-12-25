// SPDX-License-Identifier: GPL-3.0-or-later

// Package wind reads a wind sensor at the launch site. The sensor sends one text line a second, over USB or as a small web
// page in the local network. The format is described in docs/wind-sensor.md.
package wind

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"go.bug.st/serial"

	"github.com/JonathanHuettmann/hoplab/internal/link"
	"github.com/JonathanHuettmann/hoplab/internal/sim"
)

// Reading is one line of the sensor.
type Reading struct {
	Speed float64 // m/s
	From  float64 // degrees, where the wind comes from, NaN if the sensor has no vane
}

var pair = regexp.MustCompile(`([a-z]+)\s*=\s*(-?[0-9]+(?:\.[0-9]+)?)`)

// Parse reads "wind=3.4 dir=270" or the NMEA sentence MWV of commercial sensors.
func Parse(line string) (Reading, bool) {
	r := Reading{Speed: math.NaN(), From: math.NaN()}
	line = strings.TrimSpace(line)
	if strings.HasPrefix(line, "$") {
		return r, parseNMEA(line, &r)
	}
	for _, m := range pair.FindAllStringSubmatch(strings.ToLower(line), -1) {
		v, _ := strconv.ParseFloat(m[2], 64)
		switch m[1] {
		case "wind":
			r.Speed = v
		case "dir":
			r.From = math.Mod(math.Mod(v, 360)+360, 360)
		}
	}
	return r, r.Speed >= 0 && r.Speed < 100
}

// parseNMEA reads $--MWV,angle,reference,speed,unit,A*checksum
func parseNMEA(line string, r *Reading) bool {
	body, sum, ok := strings.Cut(line[1:], "*")
	if ok {
		var x byte
		for i := range len(body) {
			x ^= body[i]
		}
		if want, err := strconv.ParseUint(strings.TrimSpace(sum), 16, 8); err != nil || byte(want) != x {
			return false
		}
	}
	f := strings.Split(body, ",")
	if len(f) < 6 || len(f[0]) != 5 || f[0][2:] != "MWV" || f[5] != "A" {
		return false
	}
	v, err := strconv.ParseFloat(f[3], 64)
	unit := map[string]float64{"M": 1, "K": 1 / 3.6, "N": 1852. / 3600}[f[4]]
	if err != nil || unit == 0 || v < 0 || v*unit >= 100 {
		return false
	}
	r.Speed = v * unit
	if a, err := strconv.ParseFloat(f[1], 64); err == nil && a >= 0 && a <= 360 {
		r.From = math.Mod(a, 360)
	}
	return true
}

// State is what the browser shows. All speeds in m/s.
type State struct {
	At        string   `json:"at"` // port or address, empty without a sensor
	Connected bool     `json:"connected"`
	Now       float64  `json:"now"`
	Mean      float64  `json:"mean"`    // over the last minute
	Gust      float64  `json:"gust"`    // highest of the last minute
	From      *float64 `json:"from"`    // mean direction, nil without a vane
	Aloft     float64  `json:"aloft"`   // estimate for the flight, comparable to the wind of test flights
	Level     string   `json:"level"`   // good, warn or bad
	Seconds   int      `json:"seconds"` // how much of the minute is covered
	Error     string   `json:"error"`
}

const (
	Height = 2. // where the sensor should stand, in metres
	Tested = 6. // up to this wind at flight height the standard rocket landed in all test flights
	Limit  = 8. // more than Check can test
)

type entry struct {
	at time.Time
	Reading
}

// Sensor is an open connection.
type Sensor struct {
	at     string
	cancel context.CancelFunc
	mu     sync.Mutex
	list   []entry
	err    string
}

func open(at string, run func(context.Context, *Sensor)) *Sensor {
	ctx, cancel := context.WithCancel(context.Background())
	s := &Sensor{at: at, cancel: cancel}
	go run(ctx, s)
	return s
}

// Serial reads a sensor on a USB port. It opens the port again if the sensor was unplugged.
func Serial(port string) (*Sensor, error) {
	mode := &serial.Mode{BaudRate: 115200}
	p, err := serial.Open(port, mode)
	if err != nil {
		return nil, err
	}
	return open(port, func(ctx context.Context, s *Sensor) {
		for {
			if p != nil {
				stop := context.AfterFunc(ctx, func() { p.Close() })
				s.lines(p)
				stop()
				p.Close()
			}
			if !rest(ctx, 2*time.Second) {
				return
			}
			if p, err = serial.Open(port, mode); err != nil {
				p = nil
				s.fail(err)
			}
		}
	}), nil
}

// HTTP asks a sensor in the local network once a second for http://address/wind.
func HTTP(address string) (*Sensor, error) {
	to, err := link.LocalAddress(address, 80)
	if err != nil {
		return nil, err
	}
	client := &http.Client{Timeout: 3 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		Transport: &http.Transport{Proxy: nil, MaxIdleConns: 1}}
	return open(to.String(), func(ctx context.Context, s *Sensor) {
		for {
			if err := s.ask(ctx, client, "http://"+to.String()+"/wind"); err != nil {
				s.fail(err)
			}
			if !rest(ctx, time.Second) {
				return
			}
		}
	}), nil
}

func (s *Sensor) ask(ctx context.Context, c *http.Client, url string) error {
	q, err := http.NewRequestWithContext(ctx, "GET", url, nil)
	if err != nil {
		return err
	}
	r, err := c.Do(q)
	if err != nil {
		return errors.New("the sensor does not answer")
	}
	defer r.Body.Close()
	if r.StatusCode != 200 {
		return fmt.Errorf("the sensor answers with %s", r.Status)
	}
	b, err := io.ReadAll(io.LimitReader(r.Body, 500))
	if err != nil {
		return err
	}
	v, ok := Parse(string(b))
	if !ok {
		return errors.New("the answer contains no wind=")
	}
	s.add(v)
	return nil
}

func rest(ctx context.Context, d time.Duration) bool {
	select {
	case <-ctx.Done():
		return false
	case <-time.After(d):
		return true
	}
}

func (s *Sensor) lines(r io.Reader) {
	in := bufio.NewScanner(r)
	in.Buffer(make([]byte, 256), 1024)
	for in.Scan() {
		if v, ok := Parse(in.Text()); ok {
			s.add(v)
		}
	}
}

func (s *Sensor) fail(err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.err = err.Error()
}

func (s *Sensor) add(r Reading) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.err = ""
	s.list = append(s.list, entry{time.Now(), r})
	for len(s.list) > 0 && (time.Since(s.list[0].at) > time.Minute || len(s.list) > 3000) {
		s.list = s.list[1:]
	}
}

func (s *Sensor) Close() { s.cancel() }

// At is the port or address.
func (s *Sensor) At() string { return s.at }

// State sums up the last minute.
func (s *Sensor) State() State {
	s.mu.Lock()
	defer s.mu.Unlock()
	st := State{At: s.at, Error: s.err}
	var n, x, y float64
	vane := false
	for _, e := range s.list {
		if time.Since(e.at) > time.Minute {
			continue
		}
		if n == 0 {
			st.Seconds = int(time.Since(e.at).Seconds())
		}
		n++
		st.Now = e.Speed
		st.Mean += e.Speed
		st.Gust = math.Max(st.Gust, e.Speed)
		if !math.IsNaN(e.From) { // average as vectors, so that 350 and 10 degrees give north
			vane = true
			x += e.Speed * math.Cos(e.From*math.Pi/180)
			y += e.Speed * math.Sin(e.From*math.Pi/180)
		}
	}
	if n == 0 {
		return st
	}
	st.Mean /= n
	st.Connected = time.Since(s.list[len(s.list)-1].at) < 5*time.Second
	if vane && math.Hypot(x, y) > 0 {
		d := math.Mod(math.Atan2(y, x)*180/math.Pi+360, 360)
		st.From = &d
	}
	// Test flights have gusts of about 1.5 times the mean. Stronger gusts count like more wind.
	st.Aloft = max(st.Mean, st.Gust/1.5) / sim.WindShare(Height)
	switch {
	case st.Aloft > Limit:
		st.Level = "bad"
	case st.Aloft > Tested:
		st.Level = "warn"
	default:
		st.Level = "good"
	}
	return st
}
