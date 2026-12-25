// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/netip"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/JonathanHuettmann/hoplab/parts"
)

// Team is the shared code that lets other computers in. The computer HopLab runs on needs none.
type Team struct {
	Code   string `json:"code"`
	Secret string `json:"secret"` // makes the login cookie worthless on another HopLab with the same code

	mu    sync.Mutex
	tries map[string][]time.Time
}

const (
	teamCookie = "hoplab-team"
	letters    = "ABCDEFGHJKMNPQRSTUVWXYZ23456789" // nothing that looks alike
	perMinute  = 8                                 // wrong codes from one computer
	allMinute  = 60                                // and from all together
)

// NewCode returns a code such as KX7M-Q2TB.
func NewCode() string {
	b := make([]byte, 0, 9)
	for r := make([]byte, 1); len(b) < 9; {
		if len(b) == 4 {
			b = append(b, '-')
		}
		if rand.Read(r); int(r[0]) < 256-256%len(letters) {
			b = append(b, letters[int(r[0])%len(letters)])
		}
	}
	return string(b)
}

// plainCode ignores case, spaces and dashes.
func plainCode(s string) string {
	return strings.Map(func(r rune) rune {
		if r == '-' || r == ' ' {
			return -1
		}
		return r
	}, strings.ToUpper(s))
}

// LoadTeam reads the code from the settings folder or makes a new one. A given code replaces the stored one.
func LoadTeam(dir, code string) (*Team, error) {
	t, file := &Team{}, filepath.Join(dir, "team.json")
	if b, err := os.ReadFile(file); err == nil {
		json.Unmarshal(b, t)
	}
	if code != "" && len(plainCode(code)) < 6 {
		return nil, errors.New("the team code needs at least 6 characters")
	}
	if t.Secret != "" && t.Code != "" && (code == "" || code == t.Code) {
		return t, nil
	}
	if t.Code = code; code == "" {
		t.Code = NewCode()
	}
	s := make([]byte, 32)
	rand.Read(s)
	t.Secret = hex.EncodeToString(s)
	b, _ := json.Marshal(t)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	return t, os.WriteFile(file, b, 0o600)
}

// token is what a computer gets after entering the right code. It ends when the code changes.
func (t *Team) token() string {
	m := hmac.New(sha256.New, []byte(t.Secret))
	m.Write([]byte(plainCode(t.Code)))
	return hex.EncodeToString(m.Sum(nil))
}

func (t *Team) member(r *http.Request) bool {
	c, err := r.Cookie(teamCookie)
	return err == nil && subtle.ConstantTimeCompare([]byte(c.Value), []byte(t.token())) == 1
}

// wait tells whether a computer has tried too often. Every wrong code counts for a minute.
func (t *Team) wait(from string) bool {
	t.mu.Lock()
	defer t.mu.Unlock()
	all := 0
	for k, list := range t.tries {
		for len(list) > 0 && time.Since(list[0]) > time.Minute {
			list = list[1:]
		}
		if t.tries[k] = list; len(list) == 0 {
			delete(t.tries, k)
		}
		all += len(list)
	}
	return len(t.tries[from]) >= perMinute || all >= allMinute
}

func (t *Team) wrong(from string) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.tries == nil {
		t.tries = map[string][]time.Time{}
	}
	t.tries[from] = append(t.tries[from], time.Now())
}

// here tells whether a request comes from the computer HopLab runs on. A proxy on this computer, such as tailscale serve,
// passes on requests from others, so it does not count.
func here(r *http.Request) bool {
	a, err := netip.ParseAddrPort(r.RemoteAddr)
	if err != nil || !a.Addr().Unmap().IsLoopback() || r.Header.Get("X-Forwarded-For") != "" || r.Header.Get("Forwarded") != "" {
		return false
	}
	host := r.Host
	if h, _, err := net.SplitHostPort(host); err == nil {
		host = h
	}
	ip, err := netip.ParseAddr(strings.Trim(host, "[]"))
	return strings.EqualFold(host, "localhost") || err == nil && ip.IsLoopback()
}

// inside tells whether a request may use the control centre.
func (s *Server) inside(r *http.Request) bool {
	return s.Team == nil || here(r) || s.Team.member(r)
}

func (s *Server) login(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Code string `json:"code"`
	}
	if !read(w, r, &q) {
		return
	}
	if s.Team == nil {
		reply(w, true)
		return
	}
	from, _, _ := net.SplitHostPort(r.RemoteAddr)
	if s.Team.wait(from) {
		problem(w, 429, errors.New("too many wrong codes, wait a minute"))
		return
	}
	if subtle.ConstantTimeCompare([]byte(plainCode(q.Code)), []byte(plainCode(s.Team.Code))) != 1 {
		s.Team.wrong(from)
		problem(w, 403, errors.New("this team code is not correct"))
		return
	}
	http.SetCookie(w, &http.Cookie{Name: teamCookie, Value: s.Team.token(), Path: "/", MaxAge: 180 * 24 * 3600, HttpOnly: true, SameSite: http.SameSiteStrictMode})
	reply(w, true)
}

// team tells members how to invite others.
func (s *Server) team(w http.ResponseWriter, r *http.Request) {
	if !s.LAN {
		reply(w, nil)
		return
	}
	code := ""
	if s.Team != nil {
		code = s.Team.Code
	}
	reply(w, map[string]any{"code": code, "addresses": Addresses(s.Port)})
}

// Addresses lists where other computers reach HopLab.
func Addresses(port int) []string {
	list, out := []net.Addr{}, []string{}
	all, _ := net.Interfaces()
	for _, i := range all {
		if i.Flags&net.FlagUp != 0 && i.Flags&net.FlagLoopback == 0 {
			a, _ := i.Addrs()
			list = append(list, a...)
		}
	}
	for _, a := range list {
		if n, ok := a.(*net.IPNet); ok && n.IP.To4() != nil && !n.IP.IsLinkLocalUnicast() {
			out = append(out, fmt.Sprintf("http://%s:%d", n.IP, port))
		}
	}
	return out
}

// Settings is the folder for everything HopLab keeps.
func Settings() string { return filepath.Dir(parts.Dir()) }
