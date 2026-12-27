// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"errors"
	"io"
	"net/http"
	"slices"
	"strconv"
	"strings"

	"github.com/JonathanHuettmann/hoplab/internal/openrocket"
	"github.com/JonathanHuettmann/hoplab/internal/wiring"
	"github.com/JonathanHuettmann/hoplab/parts"
	"github.com/JonathanHuettmann/hoplab/rockets"
)

// Import is a design from OpenRocket next to the rockets of HopLab that could do its job.
type Import struct {
	Design  *openrocket.Design `json:"design"`
	Masses  []int              `json:"masses"` // which of its masses fly along as payload
	Fit     openrocket.Fit     `json:"fit"`
	Project *Project           `json:"project,omitempty"` // of the option that was taken
}

// openRocket reads a design. The page sends the file again with every question, so nothing has to be kept here.
// masses are numbers of mass components, take is the id of an option.
func openRocket(data []byte, config string, masses []int, chosen bool, take string) (Import, error) {
	d, err := openrocket.Read(data, config)
	if err != nil {
		return Import{}, err
	}
	out := Import{Design: d, Masses: []int{}}
	payload := []openrocket.Mass{}
	for i, m := range d.Masses {
		if chosen && slices.Contains(masses, i) || !chosen && m.Payload {
			payload, out.Masses = append(payload, m), append(out.Masses, i)
		}
	}
	list, _ := parts.Load(parts.Dir())
	out.Fit = openrocket.Find(d, payload, list)
	if take == "" {
		return out, nil
	}
	i := slices.IndexFunc(out.Fit.Options, func(o openrocket.Option) bool { return o.ID == take })
	if i < 0 {
		return out, errors.New("this rocket is not on offer")
	}
	if err := out.Fit.Options[i].Store(parts.Dir()); err != nil {
		return out, err
	}
	out.Project, err = imported(d, out.Fit, i)
	return out, err
}

// imported is a project with an option. Its payload program records the flight and films it, which works on every rocket.
func imported(d *openrocket.Design, f openrocket.Fit, i int) (*Project, error) {
	all, err := rockets.All()
	if err != nil {
		return nil, err
	}
	p := &Project{Name: d.Name, Rocket: f.Options[i].Rocket, Payload: []wiring.Placed{}}
	if p.Name == "" {
		p.Name = "OpenRocket"
	}
	for _, r := range all {
		if r.ID == "high-flyer" {
			p.Wiring = parse(r.Project).Wiring
		}
	}
	for n, m := range f.Payload {
		p.Payload = append(p.Payload, wiring.Placed{UID: "m" + strconv.Itoa(n+1), Module: openrocket.Any, Name: m.Name, Mass: m.Mass, Height: m.Space()})
	}
	return p, nil
}

func (s *Server) openRocketRoutes(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/openrocket", func(w http.ResponseWriter, r *http.Request) {
		data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, parts.MaxImport))
		if err != nil {
			problem(w, 413, errors.New("the file is larger than 30 MB"))
			return
		}
		q := r.URL.Query()
		var masses []int
		for _, v := range strings.Split(q.Get("masses"), ",") {
			if n, err := strconv.Atoi(v); err == nil {
				masses = append(masses, n)
			}
		}
		s.files.Lock()
		defer s.files.Unlock()
		out, err := openRocket(data, q.Get("config"), masses, q.Has("masses"), q.Get("take"))
		if err != nil {
			problem(w, 400, err)
			return
		}
		reply(w, out)
	})
}
