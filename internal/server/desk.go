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

// desk is one browser. What it works on is in its project.
type desk struct {
	id      string // short, to tell people with the same name apart
	name    string // of the person, if they told us
	space   *space
	streams int // open pages
	seen    time.Time
}

// room is what all computers share, whatever project they have open.
type room struct {
	Saves     int  `json:"saves"`     // grows whenever a project changes
	Recording bool `json:"recording"` // the sensor board on the desk is being recorded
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
		short := make([]byte, 4)
		rand.Read(short)
		d = &desk{id: hex.EncodeToString(short)}
		s.desks[id] = d
	}
	d.seen = time.Now()
	return d
}

// sweep clears up after browsers that have gone. The caller holds the lock.
func (s *Server) sweep() {
	s.rest()
	for id, d := range s.desks {
		if away := time.Since(d.seen); d.streams == 0 && (away > 12*time.Hour || away > 2*time.Minute && len(s.desks) > 200) {
			delete(s.desks, id)
		}
	}
}

// current is the rocket on the pad of the project a desk has open.
func (s *Server) current(d *desk) *session {
	s.mu.Lock()
	defer s.mu.Unlock()
	if d.space == nil {
		return nil
	}
	return d.space.session
}

func (s *Server) room() room { return room{s.Store.changes(), s.lab.Recording()} }

// simulating counts the simulated rockets in use. The caller holds the lock.
func (s *Server) simulating(except *space) int {
	n := 0
	for _, x := range s.spaces {
		if x != except && x.session != nil && x.session.kind == "sim" && x.session.running() {
			n++
		}
	}
	return n
}

// turn waits until no other project runs a check, because each one uses all processors.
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
