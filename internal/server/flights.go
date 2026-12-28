// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"encoding/json"
	"errors"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/bluenviron/gomavlib/v4/pkg/frame"

	"github.com/JonathanHuettmann/hoplab/internal/flightlog"
	"github.com/JonathanHuettmann/hoplab/internal/link"
	"github.com/JonathanHuettmann/hoplab/internal/onboard"
	"github.com/JonathanHuettmann/hoplab/internal/sim"
)

// opened is a recorded flight that somebody looks at.
type opened struct {
	log      *flightlog.Log
	track    []Sample
	events   []link.Event
	settings map[string]float64
	origin   *[2]float64
	seconds  float64
	used     time.Time
}

// shelf keeps the flights looked at last, because reading a long one takes a moment.
type shelf struct {
	mu   sync.Mutex
	list map[string]*opened
}

// keepOpened flights at most, each can take 200 MB.
const keepOpened = 3

func (s *Server) openFlight(id string) (*opened, error) {
	m, err := s.Flights.Get(id)
	if err != nil {
		return nil, err
	}
	s.shelf.mu.Lock() // one at a time, also so that a flight is not read twice
	defer s.shelf.mu.Unlock()
	if o := s.shelf.list[id]; o != nil {
		o.used = time.Now()
		return o, nil
	}
	path, _, err := s.Flights.File(id)
	if err != nil {
		return nil, err
	}
	o, err := readFlight(path, m.Board)
	if err != nil {
		return nil, err
	}
	o.used = time.Now()
	if m.Kind == "file" && m.Seconds == 0 { // imported: now we know more about it
		m.Seconds = o.seconds
		for _, p := range o.track {
			m.Height = math.Max(m.Height, p.Height)
		}
		s.Flights.Update(m)
	}
	if s.shelf.list == nil {
		s.shelf.list = map[string]*opened{}
	}
	for len(s.shelf.list) >= keepOpened {
		oldest := ""
		for k, x := range s.shelf.list {
			if oldest == "" || x.used.Before(s.shelf.list[oldest].used) {
				oldest = k
			}
		}
		delete(s.shelf.list, oldest)
	}
	s.shelf.list[id] = o
	return o, nil
}

func readFlight(path string, board bool) (*opened, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	o := &opened{log: flightlog.New(), settings: map[string]float64{}}
	if board {
		var remarks []flightlog.Remark
		if o.log, remarks, o.settings, err = flightlog.ReadOnBoard(f); err != nil {
			return nil, err
		}
		o.seconds = o.log.End()
		o.track, o.events = fromBoard(o.log, remarks)
		for _, n := range []string{"ORGN 0", "ORGN"} { // 0 is the origin of the position estimate
			if c := o.log.Columns(n, "Lat", "Lng"); c != nil {
				o.origin = &[2]float64{c[1][len(c[1])-1], c[2][len(c[2])-1]}
				break
			}
		}
		return o, nil
	}
	var p pace
	var start time.Time
	now, before := time.Time{}, 0. // the first sample comes a moment after the start
	feed := link.Replay(link.Hooks{
		Event: func(e link.Event) {
			if len(o.track) == 0 {
				e.Time = now.Sub(start).Seconds()
			} else {
				e.Time = before + p.end
			}
			if e.At = e.Time; len(o.events) < 20000 {
				o.events = append(o.events, e)
			}
		},
		Sample: func(st link.State) {
			if st.Origin != nil {
				o.origin = st.Origin
			}
			if len(o.track) == 0 {
				before = now.Sub(start).Seconds()
			}
			if t := before + p.next(st.Time, now); len(o.track) == 0 || t > o.track[len(o.track)-1].T {
				x := sampleOf(t, st)
				if _, ok := st.Values["ENG_THRUST"]; ok {
					x.Engine = &sim.Point{Legs: 1}
					for name, v := range engineValues(x.Engine) {
						if now, ok := st.Values[name]; ok {
							*v = now
						}
					}
				}
				o.track = append(o.track, x)
			}
		},
		Frame: func(f frame.Frame, ours bool) {
			if ours {
				o.log.Message(now.Sub(start).Seconds(), f.GetMessage())
				o.log.Heard(now.Sub(start).Seconds(), f)
			}
		},
	})
	err = flightlog.ReadTelemetry(f, func(f frame.Frame, at time.Time) {
		if start.IsZero() {
			start = at
		}
		if now = at; now.Before(start) {
			now = start
		}
		o.seconds = now.Sub(start).Seconds()
		feed(f, now)
	})
	return o, err
}

// engineValues are the names under which the state of a throttled engine is recorded, see docs/ground-station.md.
func engineValues(p *sim.Point) map[string]*float64 {
	return map[string]*float64{"ENG_THRUST": &p.Thrust, "ENG_TANK": &p.Tank, "ENG_CHAMBR": &p.Chamber, "ENG_VALVE": &p.Valve, "ENG_SWING": &p.Swing, "ENG_X": &p.X, "ENG_Y": &p.Y,
		"RKT_LEGS": &p.Legs, "RKT_ARMS": &p.Arms, "RKT_TILT": &p.Tilt}
}

func sampleOf(t float64, st link.State) Sample {
	return Sample{T: t, Phase: st.Phase, Height: st.Height, Climb: st.Climb, North: st.North, East: st.East, Roll: st.Roll, Pitch: st.Pitch, Yaw: st.Yaw, Volts: st.Volts, Amps: st.Amps, Values: st.Values}
}

// fromBoard builds the picture of a flight from the recording of the flight controller.
func fromBoard(l *flightlog.Log, remarks []flightlog.Remark) ([]Sample, []link.Event) {
	att := l.Columns("ATT", "Roll", "Pitch", "Yaw")
	if att == nil {
		return nil, nil
	}
	first := func(names ...string) string {
		for _, n := range names {
			if l.Has(n) {
				return n
			}
		}
		return names[0]
	}
	pos, move, bat := l.Follow("POS", "RelHomeAlt"), l.Follow(first("XKF1 0", "NKF1 0", "XKF1", "NKF1"), "PN", "PE", "VD"), l.Follow(first("BAT 0", "BAT"), "Volt", "Curr")
	events, phase, i := []link.Event{}, "", 0
	track := make([]Sample, 0, len(att[0]))
	last := math.Inf(-1)
	for k, t := range att[0] {
		if t-last < .02 { // 50 a second are plenty for a picture
			continue
		}
		last = t
		p := pos(t)
		for ; i < len(remarks) && remarks[i].T <= t; i++ {
			w, kind := remarks[i].Text, "message"
			if s, ok := strings.CutPrefix(w, "HOP "); ok {
				if w, kind = s, "warning"; onboard.IsPhase(s) {
					phase, kind = s, "phase"
				}
			}
			events = append(events, link.Event{Time: remarks[i].T, At: remarks[i].T, Kind: kind, Text: w, Height: p[0]})
		}
		m, b := move(t), bat(t)
		rad := func(c int) float64 { return att[c][k] * math.Pi / 180 }
		yaw := rad(3)
		if yaw > math.Pi {
			yaw -= 2 * math.Pi
		}
		track = append(track, Sample{T: t, Phase: phase, Height: p[0], Climb: -m[2], North: m[0], East: m[1], Roll: rad(1), Pitch: rad(2), Yaw: yaw, Volts: b[0], Amps: b[1]})
	}
	return track, events
}

// maxFlight is the largest recording that can be imported.
const maxFlight = 500 << 20

func (s *Server) flightRoutes(mux *http.ServeMux) {
	number := func(r *http.Request, name string, otherwise float64) float64 {
		if v, err := strconv.ParseFloat(r.URL.Query().Get(name), 64); err == nil && !math.IsNaN(v) && !math.IsInf(v, 0) {
			return v
		}
		return otherwise
	}
	fail := func(w http.ResponseWriter, err error) {
		if errors.Is(err, flightlog.ErrUnknown) {
			problem(w, 404, err)
			return
		}
		problem(w, 400, err)
	}
	// log of a flight that goes on or was recorded, and its time now
	find := func(id string) (*flightlog.Log, float64, error) {
		if r := s.Flights.Live(id); r != nil {
			return r.Log, r.Now(), nil
		}
		o, err := s.openFlight(id)
		if err != nil {
			return nil, 0, err
		}
		return o.log, o.seconds, nil
	}
	mux.HandleFunc("GET /api/flights", func(w http.ResponseWriter, r *http.Request) { reply(w, s.Flights.List()) })
	mux.HandleFunc("GET /api/flights/{id}", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		o, err := s.openFlight(id)
		if err != nil {
			fail(w, err)
			return
		}
		m, _ := s.Flights.Get(id)
		project, err := os.ReadFile(filepath.Join(s.Flights.Dir, id, "project.json"))
		if err != nil || !json.Valid(project) {
			project = []byte("null")
		}
		reply(w, map[string]any{"meta": m, "track": append([]Sample{}, o.track...), "events": append([]link.Event{}, o.events...), "seconds": o.seconds, "settings": o.settings, "origin": o.origin, "project": json.RawMessage(project)})
	})
	mux.HandleFunc("GET /api/flights/{id}/values", func(w http.ResponseWriter, r *http.Request) {
		l, now, err := find(r.PathValue("id"))
		if err != nil {
			fail(w, err)
			return
		}
		at := number(r, "at", now)
		reply(w, map[string]any{"now": now, "values": l.At(at)})
	})
	mux.HandleFunc("GET /api/flights/{id}/curves", func(w http.ResponseWriter, r *http.Request) {
		l, now, err := find(r.PathValue("id"))
		if err != nil {
			fail(w, err)
			return
		}
		to := number(r, "to", now)
		from := number(r, "from", 0)
		if last := number(r, "last", 0); last > 0 {
			from = math.Max(0, to-last)
		}
		curves := map[string][][2]float64{}
		for _, k := range r.URL.Query()["key"] {
			if len(curves) < 40 {
				curves[k] = l.Curve(k, from, to, int(number(r, "steps", 600)))
			}
		}
		reply(w, map[string]any{"now": now, "from": from, "to": to, "curves": curves})
	})
	mux.HandleFunc("GET /api/flights/{id}/steps", func(w http.ResponseWriter, r *http.Request) {
		v, err := s.steps(r.PathValue("id"), [2]int64{int64(number(r, "steps", 0)), int64(number(r, "curve", 0))})
		if err != nil {
			fail(w, err)
			return
		}
		reply(w, v)
	})
	mux.HandleFunc("GET /api/flights/{id}/file", func(w http.ResponseWriter, r *http.Request) {
		path, name, err := s.Flights.File(r.PathValue("id"))
		if err != nil {
			fail(w, err)
			return
		}
		w.Header().Set("Content-Type", "application/octet-stream")
		w.Header().Set("Content-Disposition", `attachment; filename="`+name+`"`)
		http.ServeFile(w, r, path)
	})
	mux.HandleFunc("POST /api/flights/import", func(w http.ResponseWriter, r *http.Request) {
		by := s.desk(r).name
		m, err := s.Flights.Import(clean(r.URL.Query().Get("name"), 80), "", by, http.MaxBytesReader(w, r.Body, maxFlight+1), maxFlight)
		if err == nil {
			if _, err = s.openFlight(m.ID); err != nil {
				s.Flights.Remove(m.ID)
			}
		}
		if err != nil {
			fail(w, err)
			return
		}
		m, _ = s.Flights.Get(m.ID)
		reply(w, m)
	})
	mux.HandleFunc("POST /api/flights/change", func(w http.ResponseWriter, r *http.Request) {
		var q struct{ ID, Name, Note string }
		if !read(w, r, &q) {
			return
		}
		if err := s.Flights.Change(q.ID, clean(q.Name, 80), strings.TrimSpace(cut(q.Note, 4000))); err != nil {
			fail(w, err)
			return
		}
		reply(w, true)
	})
	mux.HandleFunc("POST /api/flights/remove", func(w http.ResponseWriter, r *http.Request) {
		var q struct{ ID string }
		if !read(w, r, &q) {
			return
		}
		s.shelf.mu.Lock()
		delete(s.shelf.list, q.ID)
		s.shelf.mu.Unlock()
		if err := s.Flights.Remove(q.ID); err != nil {
			fail(w, err)
			return
		}
		reply(w, true)
	})
}

func cut(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return string(r[:n])
	}
	return s
}

// record starts the recording of a session. The project comes along, so that the rocket still looks right later.
func (s *Server) record(n *session, x *space, by string) {
	p := parse(n.project)
	if s.Verbose != nil {
		n.verbose = func(e link.Event) { s.Verbose.event(p.Name, e) }
	}
	n.rec = s.Flights.Record(flightlog.Meta{Name: clean(p.Name, 80), Project: x.id, Kind: n.kind, By: by})
	os.WriteFile(filepath.Join(s.Flights.Dir, n.rec.ID, "project.json"), n.project, 0o644)
}
