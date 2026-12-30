// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/JonathanHuettmann/hoplab/internal/link"
	"github.com/JonathanHuettmann/hoplab/internal/rocket"
	"github.com/JonathanHuettmann/hoplab/internal/stand"
	"github.com/JonathanHuettmann/hoplab/parts"
)

// ThrustRun is a finished test on the thrust stand.
type ThrustRun struct {
	Format    string      `json:"format"`
	ID        string      `json:"id"`
	Started   time.Time   `json:"started"`
	By        string      `json:"by"`
	Motor     int         `json:"motor"`
	Drive     string      `json:"drive"` // id of the drive that was chosen in the project
	DriveName rocket.Text `json:"driveName"`
	Cells     int         `json:"cells"`
	Simulated bool        `json:"simulated"` // the load cell was a simulated one
	stand.Run
}

const thrustFormat = "hoplab-thrust-test/0.1"

var thrustID = regexp.MustCompile(`^\d{8}-\d{6}$`)

// bench is the thrust stand. There is one, whatever project is open.
type bench struct {
	mu   sync.Mutex
	test *stand.Test
	desk *desk // whose button is held
	stop context.CancelFunc
	last string // id of the latest run
	err  string // why the latest test could not begin
}

func (s *Server) thrustDir() string { return filepath.Join(Settings(), "thrust-tests") }

func (s *Server) thrustRuns(raw bool) []ThrustRun {
	files, _ := os.ReadDir(s.thrustDir())
	out := []ThrustRun{}
	for _, f := range files {
		b, err := os.ReadFile(filepath.Join(s.thrustDir(), f.Name()))
		var r ThrustRun
		if err != nil || json.Unmarshal(b, &r) != nil || r.Format != thrustFormat || r.ID+".json" != f.Name() || !thrustID.MatchString(r.ID) {
			continue
		}
		if !raw {
			r.Raw = nil
		}
		out = append(out, r)
	}
	slices.SortFunc(out, func(a, b ThrustRun) int { return strings.Compare(b.ID, a.ID) })
	return out
}

// thrustLook reads load cell and flight controller.
func (s *Server) thrustLook(l *link.Link) (stand.Now, bool) {
	force, age, pretend, ok := s.lab.Force()
	if !ok {
		age = 99
	}
	st := l.State()
	return stand.Now{Force: force, ForceAge: age, Volts: st.Volts, Amps: st.Amps, LinkAge: st.Age}, pretend
}

// real returns the link to a real rocket of this desk.
func (s *Server) real(d *desk) (*session, *link.Link, error) {
	c := s.current(d)
	if c == nil || c.kind != "real" {
		return nil, nil, errors.New("connect the flight controller first, in the ground station as a real rocket")
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.link == nil {
		return nil, nil, errors.New("not connected")
	}
	return c, c.link, nil
}

// standRoutes turns one real motor with its propeller, on the thrust stand, while a button is held. The only other part of the control
// centre that turns motors is turnRoutes, without propellers.
func (s *Server) standRoutes(mux *http.ServeMux) {
	b := &s.bench
	type view struct {
		Ready    string        `json:"ready"` // why a test cannot begin, empty if it can
		Force    *float64      `json:"force"`
		Volts    float64       `json:"volts"`
		Pretend  bool          `json:"pretend"`
		Test     *stand.Status `json:"test"`
		Mine     bool          `json:"mine"` // this browser holds the button
		Last     string        `json:"last"`
		Error    string        `json:"error"`
		Runs     []ThrustRun   `json:"runs"`
		Steps    []float64     `json:"steps"`
		Duration float64       `json:"duration"`
	}
	mux.HandleFunc("GET /api/stand", func(w http.ResponseWriter, r *http.Request) {
		d := s.desk(r)
		v := view{Steps: stand.Steps, Duration: stand.Duration().Seconds()}
		force, _, pretend, ok := s.lab.Force()
		if v.Pretend = pretend; ok {
			v.Force = &force
		}
		b.mu.Lock()
		t := b.test
		v.Last, v.Error, v.Mine = b.last, b.err, b.desk == d
		b.mu.Unlock()
		if t != nil {
			st := t.Status()
			v.Test = &st
			reply(w, v)
			return
		}
		v.Runs = s.thrustRuns(false)
		c, l, err := s.real(d)
		if err == nil {
			err = s.mayTurn(d)
		}
		if err == nil {
			err = l.Ready()
		}
		if err == nil {
			now, _ := s.thrustLook(l)
			v.Volts = now.Volts
			if p := parse(c.project); !ok {
				err = errors.New("connect the sensor board and calibrate the load cell")
			} else {
				list, _ := parts.Load(parts.Dir())
				err = stand.Check(now, parts.Kit(list, p.Rocket).Battery.Cells)
			}
		}
		if err != nil {
			v.Ready = err.Error()
		}
		reply(w, v)
	})
	mux.HandleFunc("POST /api/stand/start", func(w http.ResponseWriter, r *http.Request) {
		var q struct {
			Motor int  `json:"motor"`
			Safe  bool `json:"safe"` // the list for safety has been ticked off
		}
		if !read(w, r, &q) {
			return
		}
		if err := s.startThrust(s.desk(r), q.Motor, q.Safe); err != nil {
			problem(w, 409, err)
			return
		}
		reply(w, true)
	})
	mux.HandleFunc("POST /api/stand/hold", func(w http.ResponseWriter, r *http.Request) {
		d := s.desk(r)
		b.mu.Lock()
		defer b.mu.Unlock()
		if b.test == nil || b.desk != d {
			problem(w, 409, errors.New("no test is running"))
			return
		}
		b.test.Hold()
		reply(w, true)
	})
	mux.HandleFunc("POST /api/stand/stop", func(w http.ResponseWriter, r *http.Request) { // for everybody
		b.mu.Lock()
		if b.stop != nil {
			b.stop()
		}
		b.mu.Unlock()
		reply(w, true)
	})
	mux.HandleFunc("GET /api/stand/{id}", func(w http.ResponseWriter, r *http.Request) {
		for _, x := range s.thrustRuns(true) {
			if x.ID == r.PathValue("id") {
				download(w, "thrust-test-"+x.ID+".json")
				json.NewEncoder(w).Encode(x)
				return
			}
		}
		problem(w, 404, errors.New("unknown test"))
	})
	mux.HandleFunc("POST /api/stand/remove", func(w http.ResponseWriter, r *http.Request) {
		var q struct {
			ID string `json:"id"`
		}
		if !read(w, r, &q) {
			return
		}
		if !thrustID.MatchString(q.ID) {
			problem(w, 404, errors.New("unknown test"))
			return
		}
		old := filepath.Join(Settings(), "removed-thrust-tests")
		err := os.MkdirAll(old, 0o755)
		if err == nil {
			err = os.Rename(filepath.Join(s.thrustDir(), q.ID+".json"), filepath.Join(old, q.ID+".json"))
		}
		if err != nil {
			problem(w, 409, err)
			return
		}
		reply(w, true)
	})
	mux.HandleFunc("POST /api/stand/take", func(w http.ResponseWriter, r *http.Request) {
		var q struct {
			IDs []string `json:"ids"`
		}
		if !read(w, r, &q) {
			return
		}
		p, err := s.takeThrust(q.IDs)
		if err != nil {
			problem(w, 409, err)
			return
		}
		reply(w, p)
	})
}

// mayTurn lets only the computer start that connected the flight controller. Launch control passes on by itself when somebody
// leaves, but nobody shall turn a motor from afar while others stand beside it.
func (s *Server) mayTurn(d *desk) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if x := d.space; x == nil || x.control != d {
		return errors.New("only the computer that connected the flight controller can start. Connect it again from here")
	}
	return nil
}

func (s *Server) startThrust(d *desk, motor int, safe bool) error {
	if !safe {
		return errors.New("go through the list for safety first")
	}
	c, l, err := s.real(d)
	if err != nil {
		return err
	}
	if err := s.mayTurn(d); err != nil {
		return err
	}
	p := parse(c.project)
	list, _ := parts.Load(parts.Dir())
	cells := parts.Kit(list, p.Rocket).Battery.Cells
	drive := parts.Find(list, parts.Drive, cmp.Or(p.Rocket.Drive, rocket.StandardDrive))
	now, pretend := s.thrustLook(l)
	if drive == nil {
		return errors.New("the drive of the project is missing")
	}
	if err := stand.Check(now, cells); err != nil {
		return err
	}

	b := &s.bench
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.test != nil {
		return errors.New("a test is already running")
	}
	ctx, stop := context.WithCancel(s.ctx)
	t := &stand.Test{Cells: cells, Look: func() stand.Now { n, _ := s.thrustLook(l); return n }}
	t.Hold()
	b.test, b.desk, b.stop, b.last, b.err = t, d, stop, "", ""
	run := ThrustRun{Format: thrustFormat, Started: time.Now().UTC(), By: d.name, Motor: motor, Drive: drive.ID, DriveName: drive.Name, Cells: cells, Simulated: pretend}
	run.ID = run.Started.Format("20060102-150405")
	go func() {
		defer stop()
		id, why := "", ""
		m, err := l.Motor(motor)
		if err == nil {
			s.Verbose.line("STAND", "motor %d, thrust test %s begins", motor, run.ID)
			var turn stand.Motor = m
			if pretend {
				turn = &pulling{Motor: m, pull: s.lab.Pull, most: parts.Kit(list, p.Rocket).Drive}
			}
			t.Hold() // reading the settings took a moment
			run.Run = t.Run(ctx, turn)
			s.Verbose.line("STAND", "motor stopped, %d of %d steps. %s", len(run.Rows), len(stand.Steps), run.Ended)
			if len(run.Rows) > 0 {
				err = os.MkdirAll(s.thrustDir(), 0o755)
				if err == nil {
					data, _ := json.Marshal(run)
					err = os.WriteFile(filepath.Join(s.thrustDir(), run.ID+".json"), data, 0o644)
				}
				id = run.ID
			} else {
				why = run.Ended
			}
		}
		if err != nil {
			why = err.Error()
		}
		b.mu.Lock()
		b.test, b.desk, b.stop, b.last, b.err = nil, nil, nil, id, why
		b.mu.Unlock()
	}()
	return nil
}

// pulling lets the simulated load cell feel what the motor would pull.
type pulling struct {
	*link.Motor
	pull func(float64)
	most *rocket.Drive
}

func (p *pulling) feel(t float64) {
	rows := p.most.Tests[0].Rows
	u := t / 100
	p.pull(rows[len(rows)-1][1] / 1000 * stand.Gravity * (.35*u + .65*u*u))
}

func (p *pulling) Start(t float64) error    { p.feel(t); return p.Motor.Start(t) }
func (p *pulling) Throttle(t float64) error { p.feel(t); return p.Motor.Throttle(t) }
func (p *pulling) Stop()                    { p.feel(0); p.Motor.Stop() }

// takeThrust makes a part of measured runs, a copy of the drive with a real thrust test.
func (s *Server) takeThrust(ids []string) (*parts.Part, error) {
	var runs []stand.Run
	var first ThrustRun
	for _, r := range s.thrustRuns(false) {
		if !slices.Contains(ids, r.ID) {
			continue
		}
		if r.Simulated {
			return nil, errors.New("this run comes from a simulated load cell")
		}
		if first.ID == "" {
			first = r
		} else if r.Drive != first.Drive || r.Cells != first.Cells {
			return nil, errors.New("the runs belong to different drives or batteries")
		}
		runs = append(runs, r.Run)
	}
	table, err := stand.Table(runs)
	if err != nil {
		return nil, err
	}
	list, _ := parts.Load(parts.Dir())
	base := parts.Find(list, parts.Drive, first.Drive)
	if base == nil {
		return nil, errors.New("the drive of these runs no longer exists")
	}
	day := first.Started.Format("2006-01-02")
	p := parts.Part{Format: parts.Format, Kind: parts.Drive, ID: "measured-" + time.Now().UTC().Format("20060102-150405"), Version: "1", Color: base.Color, Mass: base.Mass, Source: base.Source,
		Name:  rocket.Text{DE: base.Name.DE + ", gemessen " + day, EN: base.Name.EN + ", measured " + day},
		About: rocket.Text{DE: fmt.Sprintf("Schub auf dem Prüfstand gemessen, Mittel aus %d Läufen.", len(runs)), EN: fmt.Sprintf("Thrust measured on the thrust stand, mean of %d runs.", len(runs))}}
	d := *base.Drive
	d.Estimate, d.Tests = false, []rocket.Test{{Cells: first.Cells, Rows: table}}
	p.Drive = &d
	data, err := json.Marshal(p)
	if err != nil {
		return nil, err
	}
	s.files.Lock()
	defer s.files.Unlock()
	got, err := parts.Import(parts.Dir(), "part.json", data)
	if err != nil {
		return nil, err
	}
	return &got[0], nil
}
