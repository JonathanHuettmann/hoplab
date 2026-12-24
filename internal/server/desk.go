// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"net"
	"net/http"
	"net/netip"
	"os"
	"regexp"
	"runtime"
	"strings"
	"time"
)

// desk is the workplace of one browser: its simulated rocket and its check. Several computers can use one HopLab at
// the same time without disturbing each other. The real rocket exists once and everybody can watch it.
type desk struct {
	session  *session // simulated rocket
	check    *check
	watching bool // looks at the real rocket instead
	streams  int  // open pages
	seen     time.Time
}

// room is what all desks share.
type room struct {
	Rocket    string `json:"rocket"`    // address or port of the connected real rocket
	Watchers  int    `json:"watchers"`  // desks that look at it with an open page
	Saves     int    `json:"saves"`     // grows whenever a project of the team changes
	Recording bool   `json:"recording"` // the sensor board on the desk is being recorded
}

const deskCookie = "hoplab-desk"

var deskID = regexp.MustCompile(`^[0-9a-f]{32}$`)

// welcome gives a browser its desk when it opens the page.
func welcome(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie(deskCookie); err == nil && deskID.MatchString(c.Value) {
		return
	}
	id := make([]byte, 16)
	rand.Read(id)
	http.SetCookie(w, &http.Cookie{Name: deskCookie, Value: hex.EncodeToString(id), Path: "/", MaxAge: 365 * 24 * 3600, HttpOnly: true, SameSite: http.SameSiteStrictMode})
}

// desk returns the workplace of a request. Programs without cookies share one per computer.
func (s *Server) desk(r *http.Request) *desk {
	id, _, _ := net.SplitHostPort(r.RemoteAddr)
	if c, err := r.Cookie(deskCookie); err == nil && deskID.MatchString(c.Value) {
		id = c.Value
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	d := s.desks[id]
	if d == nil {
		s.sweep()
		d = &desk{}
		s.desks[id] = d
	}
	d.seen = time.Now()
	return d
}

// sweep clears up after browsers that have gone. The caller holds the lock.
func (s *Server) sweep() {
	for id, d := range s.desks {
		away := time.Since(d.seen)
		if d.streams > 0 || away < 2*time.Minute {
			continue
		}
		if d.session != nil && d.session.running() {
			d.session.cancel()
			d.session = nil
		}
		if away > 12*time.Hour || len(s.desks) > 200 {
			if d.check != nil {
				d.check.cancel()
			}
			delete(s.desks, id)
		}
	}
}

// current is the rocket a desk looks at.
func (s *Server) current(d *desk) *session {
	s.mu.Lock()
	defer s.mu.Unlock()
	if d.watching {
		return s.rocket
	}
	return d.session
}

// room describes the shared rocket.
func (s *Server) room() room {
	saves, recording := s.Store.changes(), s.lab.Recording()
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.rocket == nil {
		return room{Saves: saves, Recording: recording}
	}
	return room{s.rocketAt, s.watchers(nil), saves, recording}
}

// watchers counts the desks that look at the real rocket with an open page. The caller holds the lock.
func (s *Server) watchers(except *desk) int {
	n := 0
	for _, d := range s.desks {
		if d != except && d.watching && d.streams > 0 {
			n++
		}
	}
	return n
}

// simulating counts the simulated rockets in use. The caller holds the lock.
func (s *Server) simulating(except *desk) int {
	n := 0
	for _, d := range s.desks {
		if d != except && d.session != nil && d.session.running() {
			n++
		}
	}
	return n
}

// leave ends what a desk looks at. The real rocket stays connected while others watch it.
func (s *Server) leave(d *desk) {
	s.mu.Lock()
	old := d.session
	d.session = nil
	if d.watching {
		if d.watching = false; s.watchers(d) == 0 {
			old, s.rocket = s.rocket, nil
			for _, o := range s.desks {
				o.watching = false
			}
		}
	}
	s.mu.Unlock()
	if old != nil {
		old.close()
	}
}

// watch joins the connected real rocket.
func (s *Server) watch(w http.ResponseWriter, r *http.Request) {
	d := s.desk(r)
	s.connecting.Lock()
	defer s.connecting.Unlock()
	if !s.join(d) {
		problem(w, 409, errors.New("no rocket connected"))
		return
	}
	reply(w, true)
}

func (s *Server) join(d *desk) bool {
	s.mu.Lock()
	if s.rocket == nil {
		s.mu.Unlock()
		return false
	}
	old := d.session
	d.session, d.watching = nil, true
	s.mu.Unlock()
	if old != nil {
		old.close()
	}
	return true
}

// turn waits until no other desk runs a check, because each one uses all processors.
func (s *Server) turn(ctx context.Context) (done func(), ok bool) {
	select {
	case s.checking <- struct{}{}:
		return func() { <-s.checking }, true
	case <-ctx.Done():
		return nil, false
	}
}

func maxSims() int { return max(2, runtime.NumCPU()/2) }

// allowed tells whether a request may use HopLab. Without LAN only this computer may. With LAN also computers in the
// same network, but only through an IP address or the name of this computer: other names could belong to a website
// that points its own name to us.
func (s *Server) allowed(host, remote string) error {
	host = strings.Trim(host, "[]")
	ip, err := netip.ParseAddr(host)
	if host == "localhost" || (err == nil && ip.IsLoopback()) {
		host = ""
	}
	if !s.LAN {
		if host != "" {
			return errors.New("open HopLab through localhost. To use it from other computers, start it with -lan")
		}
		return nil
	}
	if name, _ := os.Hostname(); host != "" && err != nil && !strings.EqualFold(host, name) && !strings.EqualFold(host, name+".local") {
		return errors.New("open HopLab through its IP address")
	}
	from, err := netip.ParseAddrPort(remote)
	if err != nil || !local(from.Addr().Unmap()) {
		return errors.New("HopLab only answers computers in the local network")
	}
	return nil
}

var shared = netip.MustParsePrefix("100.64.0.0/10") // Tailscale and similar

// local tells whether an address belongs to a private network or to one this computer is part of.
func local(a netip.Addr) bool {
	if a.IsLoopback() || a.IsPrivate() || a.IsLinkLocalUnicast() || shared.Contains(a) {
		return true
	}
	list, _ := net.InterfaceAddrs()
	for _, i := range list {
		if n, ok := i.(*net.IPNet); ok && n.Contains(net.IP(a.AsSlice())) {
			return true
		}
	}
	return false
}
