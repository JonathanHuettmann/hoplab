// SPDX-License-Identifier: GPL-3.0-or-later

package measure

import (
	"fmt"
	"io"
	"math"
	"math/rand/v2"
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/JonathanHuettmann/hoplab/parts"
)

// pretender behaves like the program of the sensor board, with invented values from the part library.
type pretender struct {
	out   *io.PipeReader
	in    *io.PipeWriter
	mu    sync.Mutex
	list  []string
	set   map[string]float64
	last  map[string]time.Time
	start time.Time
	lib   map[string]parts.Part
	stop  chan struct{}
	once  sync.Once
	pull  *atomic.Uint64 // N on a load cell, set by a simulated thrust test
}

var pretended = []string{"bmp3xx", "lis3dh", "scd4x", "sht4x"}

func newPretender(pull *atomic.Uint64) *pretender {
	r, w := io.Pipe()
	p := &pretender{pull: pull, out: r, in: w, list: pretended, set: map[string]float64{}, last: map[string]time.Time{}, start: time.Now(), lib: map[string]parts.Part{}, stop: make(chan struct{})}
	list, _ := parts.Load(parts.Dir())
	for _, one := range list {
		if _, ok := p.lib[one.Driver]; !ok && one.Driver != "" && one.Library {
			p.lib[one.Driver] = one
		}
	}
	go p.run()
	return p
}

func (p *pretender) Read(b []byte) (int, error) { return p.out.Read(b) }

func (p *pretender) Close() error {
	p.once.Do(func() { close(p.stop); p.in.Close(); p.out.Close() })
	return nil
}

func (p *pretender) Write(b []byte) (int, error) {
	p.mu.Lock()
	answer := ""
	for _, line := range strings.Split(string(b), "\n") {
		key, value, ok := strings.Cut(strings.TrimSpace(line), "=")
		switch {
		case key == "?":
			answer += greeting + "(simulated)\n"
			for _, d := range p.list {
				answer += "# " + d + " on its own pins\n"
			}
		case key == "sensors" && ok:
			if p.list = pretended; value != "" {
				p.list = strings.Split(value, ",")
				slices.Sort(p.list)
				p.list = slices.Compact(p.list)
			}
		case ok:
			if v, err := strconv.ParseFloat(value, 64); err == nil {
				p.set[key] = v
			}
		}
	}
	p.mu.Unlock()
	if _, err := io.WriteString(p.in, answer); err != nil {
		return 0, err
	}
	return len(b), nil
}

func (p *pretender) run() {
	tick := time.NewTicker(25 * time.Millisecond)
	defer tick.Stop()
	for {
		select {
		case <-p.stop:
			return
		case now := <-tick.C:
			if _, err := io.WriteString(p.in, p.values(now)); err != nil {
				return
			}
		}
	}
}

func (p *pretender) values(now time.Time) string {
	p.mu.Lock()
	defer p.mu.Unlock()
	out, t := "", now.Sub(p.start).Seconds()
	for _, d := range p.list {
		every := p.set[d+".interval"]
		if every == 0 {
			every = p.standard(d)
		}
		if now.Sub(p.last[d]).Seconds() < min(max(every, .05), 600) {
			continue
		}
		p.last[d] = now
		for i, s := range p.lib[d].Signals {
			v := s.Sim.Base + s.Sim.Noise*(rand.NormFloat64()+6*math.Sin(t/23+float64(i))+3*math.Sin(t/5))
			if s.ID == "force" {
				v += math.Float64frombits(p.pull.Load())
				if scale := p.set[d+".scale"]; scale != 0 {
					v = v * 21500 / scale
				} else {
					out += fmt.Sprintf("%s.counts=%.0f\n", d, v*21500)
					continue
				}
			}
			digits := 2
			if s.Sim.Noise >= 1 {
				digits = 0
			}
			out += fmt.Sprintf("%s.%s=%.*f\n", d, s.ID, digits, v)
		}
	}
	return out
}

func (p *pretender) standard(driver string) float64 {
	for _, s := range p.lib[driver].Settings {
		if v, ok := s.Default.(float64); ok && s.ID == "interval" {
			return v
		}
	}
	return 1
}
