// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"bytes"
	"cmp"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"

	"github.com/JonathanHuettmann/hoplab/internal/link"
	"github.com/JonathanHuettmann/hoplab/internal/onboard"
)

// radioKey is the phrase that signs our commands to real rockets. Every HopLab makes up its own. To use the same one on
// another computer, copy the file.
func radioKey(dir string) (string, error) {
	file := filepath.Join(dir, "radio-key.txt")
	b, err := os.ReadFile(file)
	if phrase := strings.TrimSpace(string(b)); err == nil && phrase != "" {
		return phrase, nil
	} else if err != nil && !errors.Is(err, os.ErrNotExist) {
		return "", err // a new key would lock us out of our own rocket
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", err
	}
	phrase := link.NewPhrase()
	return phrase, os.WriteFile(file, []byte(phrase+"\n"), 0o600)
}

// controllerRoutes is the workbench for the flight controller: settings, calibration and the recordings on its memory card.
// Nothing here launches a rocket or turns a motor (only standRoutes and turnRoutes do), and the link refuses all of it while the motors are armed.
func (s *Server) controllerRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/controller/about", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Content-Encoding", "gzip")
		w.Header().Set("Cache-Control", "max-age=3600")
		w.Write(onboard.ParamInfo)
	})
	// of returns the connection of a desk. To change something it needs launch control too.
	of := func(w http.ResponseWriter, r *http.Request, change bool) *link.Link {
		d := s.desk(r)
		c := s.current(d)
		if c == nil {
			problem(w, 409, errors.New("no rocket connected"))
			return nil
		}
		if change {
			err := errNoSpace
			s.mu.Lock()
			if x := d.space; x != nil {
				err = x.steer(d)
			}
			s.mu.Unlock()
			if err != nil {
				problem(w, 409, err)
				return nil
			}
		}
		c.mu.Lock()
		l := c.link
		over := c.stage == "finished" || c.stage == "failed"
		c.mu.Unlock()
		if l == nil || over {
			problem(w, 409, errors.New("not connected"))
			return nil
		}
		return l
	}
	done := func(w http.ResponseWriter, err error) {
		if err != nil {
			problem(w, 409, err)
			return
		}
		reply(w, true)
	}
	mux.HandleFunc("GET /api/controller", func(w http.ResponseWriter, r *http.Request) {
		l := of(w, r, false)
		if l == nil {
			return
		}
		p, why := l.Settings(), ""
		if err := l.Ready(); err != nil {
			why = err.Error()
		}
		reply(w, map[string]any{"problem": why, "read": len(p.List), "count": p.Count, "reading": p.Reading, "failed": p.Problem, "pose": l.Pose(), "fetch": l.Fetching()})
	})
	mux.HandleFunc("GET /api/controller/settings", func(w http.ResponseWriter, r *http.Request) {
		if l := of(w, r, false); l != nil {
			reply(w, l.Settings())
		}
	})
	mux.HandleFunc("POST /api/controller/read", func(w http.ResponseWriter, r *http.Request) {
		if l := of(w, r, false); l != nil {
			done(w, l.ReadSettings())
		}
	})
	mux.HandleFunc("POST /api/controller/set", func(w http.ResponseWriter, r *http.Request) {
		var q struct {
			Name  string  `json:"name"`
			Value float64 `json:"value"`
		}
		if !read(w, r, &q) {
			return
		}
		if l := of(w, r, true); l != nil {
			done(w, l.Set(q.Name, q.Value))
		}
	})
	mux.HandleFunc("POST /api/controller/do/{what}", func(w http.ResponseWriter, r *http.Request) {
		if l := of(w, r, true); l != nil {
			done(w, l.Do(r.PathValue("what")))
		}
	})
	// Whom the rocket obeys, see link/trust.go
	mux.HandleFunc("POST /api/controller/protect", func(w http.ResponseWriter, r *http.Request) {
		var q struct {
			On bool `json:"on"`
		}
		if !read(w, r, &q) {
			return
		}
		if l := of(w, r, true); l != nil {
			done(w, l.Protect(q.On))
		}
	})
	mux.HandleFunc("GET /api/controller/key", func(w http.ResponseWriter, r *http.Request) {
		if of(w, r, true) == nil {
			return
		}
		phrase, err := radioKey(Settings())
		if err != nil {
			problem(w, 500, err)
			return
		}
		reply(w, map[string]string{"phrase": phrase})
	})
	mux.HandleFunc("GET /api/controller/logs", func(w http.ResponseWriter, r *http.Request) {
		l := of(w, r, false)
		if l == nil {
			return
		}
		list, err := l.StoredLogs()
		if err != nil {
			problem(w, 409, err)
			return
		}
		reply(w, append([]link.StoredLog{}, list...))
	})
	mux.HandleFunc("POST /api/controller/fetch", func(w http.ResponseWriter, r *http.Request) {
		var q link.StoredLog
		if !read(w, r, &q) {
			return
		}
		l := of(w, r, true)
		if l == nil {
			return
		}
		d := s.desk(r)
		c := s.current(d)
		name, project := parse(c.project).Name, ""
		if c.rec != nil {
			project = c.rec.Project
		}
		done(w, l.Fetch(q, func(b []byte) error {
			m, err := s.Flights.Import(clean(name+" "+strconv.Itoa(q.ID), 80), project, d.name, bytes.NewReader(b), maxFlight)
			if err != nil {
				return err
			}
			if !q.Time.IsZero() {
				m.Started = q.Time
				s.Flights.Update(m)
			}
			_, err = s.openFlight(m.ID)
			return err
		}))
	})
	mux.HandleFunc("POST /api/controller/stop", func(w http.ResponseWriter, r *http.Request) {
		if l := of(w, r, true); l != nil {
			l.StopFetch()
			reply(w, true)
		}
	})
	// The file other ground stations read too
	mux.HandleFunc("GET /api/controller/settings.param", func(w http.ResponseWriter, r *http.Request) {
		l := of(w, r, false)
		if l == nil {
			return
		}
		p := l.Settings()
		if p.Reading || len(p.List) == 0 {
			problem(w, 409, errors.New("the settings are not complete yet"))
			return
		}
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		w.Header().Set("Content-Disposition", `attachment; filename="flight-controller.param"`)
		writeSettings(w, p.List)
	})
}

func writeSettings(w io.Writer, list map[string]link.Param) {
	names := []string{}
	for n := range list {
		names = append(names, n)
	}
	slices.SortFunc(names, cmp.Compare)
	for _, n := range names {
		fmt.Fprintf(w, "%s,%s\n", n, strconv.FormatFloat(float64(float32(list[n].Value)), 'g', -1, 32))
	}
}
