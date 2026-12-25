// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"errors"
	"net/http"
	"slices"

	"go.bug.st/serial"

	"github.com/JonathanHuettmann/hoplab/internal/wind"
)

// connectWind opens the wind sensor of the launch site. Like the real rocket it exists once and everybody sees it.
func (s *Server) connectWind(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Via     string `json:"via"` // serial or network
		Port    string `json:"port"`
		Address string `json:"address"`
	}
	if !read(w, r, &q) {
		return
	}
	s.connecting.Lock()
	defer s.connecting.Unlock()
	s.setWind(nil) // frees the port
	var n *wind.Sensor
	var err error
	switch q.Via {
	case "network":
		n, err = wind.HTTP(q.Address)
	case "serial":
		// Only ports the system lists, so a request cannot open arbitrary files
		if ports, _ := serial.GetPortsList(); !slices.Contains(ports, q.Port) {
			problem(w, 400, errors.New("unknown port"))
			return
		}
		n, err = wind.Serial(q.Port)
	default:
		err = errors.New("unknown connection")
	}
	if err != nil {
		problem(w, 400, err)
		return
	}
	s.setWind(n)
	reply(w, true)
}

func (s *Server) endWind(w http.ResponseWriter, r *http.Request) {
	s.connecting.Lock()
	defer s.connecting.Unlock()
	s.setWind(nil)
	reply(w, true)
}

func (s *Server) setWind(n *wind.Sensor) {
	s.mu.Lock()
	old := s.wind
	s.wind = n
	s.mu.Unlock()
	if old != nil {
		old.Close()
	}
}

func (s *Server) windState() wind.State {
	s.mu.Lock()
	n := s.wind
	s.mu.Unlock()
	if n == nil {
		return wind.State{}
	}
	return n.State()
}
