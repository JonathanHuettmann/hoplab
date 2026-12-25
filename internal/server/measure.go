// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"errors"
	"io"
	"net/http"
	"slices"
	"strconv"

	"go.bug.st/serial"

	"github.com/JonathanHuettmann/hoplab/internal/measure"
)

// measuring adds everything around the sensor board on the desk. Like the real rocket it exists once and everybody sees it.
func (s *Server) measuring(mux *http.ServeMux) {
	answer := func(w http.ResponseWriter, v any, err error) {
		switch {
		case errors.Is(err, measure.ErrBusy):
			problem(w, 409, err)
		case errors.Is(err, measure.ErrUnknown):
			problem(w, 404, err)
		case err != nil:
			problem(w, 400, err)
		default:
			reply(w, v)
		}
	}
	number := func(r *http.Request, name string) float64 {
		v, _ := strconv.ParseFloat(r.URL.Query().Get(name), 64)
		return v
	}
	mux.HandleFunc("GET /api/measure", func(w http.ResponseWriter, r *http.Request) {
		st, samples, next := s.lab.Look(int(number(r, "session")), int(number(r, "after")))
		reply(w, map[string]any{"state": st, "samples": samples, "next": next})
	})
	mux.HandleFunc("POST /api/measure/connect", func(w http.ResponseWriter, r *http.Request) {
		var q struct {
			Port    string `json:"port"`
			Pretend bool   `json:"pretend"`
		}
		if !read(w, r, &q) {
			return
		}
		s.connecting.Lock()
		defer s.connecting.Unlock()
		if q.Pretend {
			answer(w, true, s.lab.Pretend())
			return
		}
		// Only ports the system lists, so a request cannot open arbitrary files
		if ports, _ := serial.GetPortsList(); !slices.Contains(ports, q.Port) {
			problem(w, 400, errors.New("unknown port"))
			return
		}
		answer(w, true, s.lab.Serial(q.Port))
	})
	mux.HandleFunc("POST /api/measure/end", func(w http.ResponseWriter, r *http.Request) {
		s.connecting.Lock()
		defer s.connecting.Unlock()
		answer(w, true, s.lab.End())
	})
	mux.HandleFunc("POST /api/measure/set", func(w http.ResponseWriter, r *http.Request) {
		var q struct {
			ID    string  `json:"id"`
			Value float64 `json:"value"`
		}
		if read(w, r, &q) {
			answer(w, true, s.lab.Set(q.ID, q.Value))
		}
	})
	mux.HandleFunc("POST /api/measure/sensors", func(w http.ResponseWriter, r *http.Request) {
		var q struct {
			List []string `json:"list"`
		}
		if read(w, r, &q) {
			answer(w, true, s.lab.Sensors(q.List))
		}
	})
	mux.HandleFunc("POST /api/measure/record", func(w http.ResponseWriter, r *http.Request) {
		var q struct{ Name, By, Note string }
		if read(w, r, &q) {
			answer(w, true, s.lab.Record(q.Name, q.By, q.Note))
		}
	})
	mux.HandleFunc("POST /api/measure/mark", func(w http.ResponseWriter, r *http.Request) {
		var q struct{ Text string }
		if read(w, r, &q) {
			answer(w, true, s.lab.Mark(q.Text))
		}
	})
	mux.HandleFunc("POST /api/measure/stop", func(w http.ResponseWriter, r *http.Request) {
		id, err := s.lab.Stop()
		answer(w, id, err)
	})

	mux.HandleFunc("GET /api/measurements", func(w http.ResponseWriter, r *http.Request) { reply(w, s.lab.List()) })
	mux.HandleFunc("GET /api/measurements/{id}", func(w http.ResponseWriter, r *http.Request) {
		m, curves, err := s.lab.Curves(r.PathValue("id"), number(r, "from"), number(r, "to"), int(number(r, "steps")))
		answer(w, map[string]any{"meta": m, "curves": curves}, err)
	})
	mux.HandleFunc("GET /api/measurements/{id}/{file}", func(w http.ResponseWriter, r *http.Request) {
		id, german, kind := r.PathValue("id"), r.URL.Query().Get("lang") == "de", "text/csv; charset=utf-8"
		var send func(io.Writer) error
		var end string
		switch r.PathValue("file") {
		case "data.csv":
			send, end = func(o io.Writer) error { return s.lab.Data(id, o) }, ".csv"
		case "spreadsheet.csv":
			send, end = func(o io.Writer) error { return s.lab.Sheet(id, german, o) }, "-spreadsheet.csv"
		case "all.zip":
			send, end, kind = func(o io.Writer) error { return s.lab.Package(id, german, o) }, ".zip", "application/zip"
		}
		if send == nil || !s.lab.Has(id) {
			problem(w, 404, measure.ErrUnknown)
			return
		}
		w.Header().Set("Content-Type", kind)
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Disposition", `attachment; filename="`+s.lab.FileName(id)+end+`"`)
		if send(w) != nil {
			panic(http.ErrAbortHandler) // the browser notices that the file is incomplete
		}
	})
	mux.HandleFunc("POST /api/measurements/change", func(w http.ResponseWriter, r *http.Request) {
		var q struct{ ID, Name, Note string }
		if read(w, r, &q) {
			answer(w, true, s.lab.Change(q.ID, q.Name, q.Note))
		}
	})
	mux.HandleFunc("POST /api/measurements/remove", func(w http.ResponseWriter, r *http.Request) {
		var q struct{ ID string }
		if read(w, r, &q) {
			answer(w, true, s.lab.Remove(q.ID))
		}
	})
}
