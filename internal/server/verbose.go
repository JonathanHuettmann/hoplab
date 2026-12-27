// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"cmp"
	"context"
	"fmt"
	"io"
	"net"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode"

	"github.com/JonathanHuettmann/hoplab/internal/link"
)

// Verbose writes what happens in the control centre, one line each: who opens a page, every change, the events of the
// rockets and once a second what each rocket sends. It leaves out the content of requests, so no team code gets into it.
type Verbose struct {
	Out io.Writer
	mu  sync.Mutex
}

// plain keeps text from outside, such as names and messages of a rocket, from controlling the terminal.
func plain(s string) string {
	return strings.Map(func(r rune) rune {
		if !unicode.IsPrint(r) {
			return '?'
		}
		return r
	}, s)
}

func (v *Verbose) line(kind, format string, a ...any) {
	if v == nil {
		return
	}
	v.mu.Lock()
	defer v.mu.Unlock()
	fmt.Fprintf(v.Out, "%s  %-7s %s\n", time.Now().Format("15:04:05.000"), kind, plain(fmt.Sprintf(format, a...)))
}

func (v *Verbose) event(name string, e link.Event) {
	v.line("EVENT", "%-16s %-8s %s", name, e.Kind, e.Text)
}

// answer remembers the status of a reply.
type answer struct {
	http.ResponseWriter
	code int
}

func (a *answer) WriteHeader(code int) {
	a.code = code
	a.ResponseWriter.WriteHeader(code)
}

func (a *answer) Unwrap() http.ResponseWriter { return a.ResponseWriter }

// quiet are requests that pages send all the time. They show up only when they fail.
func quiet(r *http.Request) bool {
	p := r.URL.Path
	return r.Method == "GET" && (p == "/api/controller" || p == "/api/check" || p == "/api/lamp" || p == "/api/session/log" || p == "/api/wind" || strings.HasSuffix(p, "/steps") || strings.HasPrefix(p, "/api/map/") || !strings.HasPrefix(p, "/api/") && p != "/")
}

func (s *Server) watched(next http.Handler) http.Handler {
	v := s.Verbose
	if v == nil {
		return next
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		from, _, _ := net.SplitHostPort(r.RemoteAddr)
		if ip := net.ParseIP(from); ip != nil && ip.IsLoopback() {
			from = "this computer"
		}
		if r.URL.Path == "/api/stream" { // stays open as long as the page
			v.line("PAGE", "%-16s opened", from)
			defer v.line("PAGE", "%-16s closed", from)
			next.ServeHTTP(w, r)
			return
		}
		a, began := &answer{w, 200}, time.Now()
		next.ServeHTTP(a, r)
		if a.code >= 400 || !quiet(r) {
			v.line("REQUEST", "%-16s %-4s %-28s %d  %d ms", from, r.Method, r.URL.Path, a.code, time.Since(began).Milliseconds())
		}
	})
}

// watch writes a line per rocket and second until ctx ends.
func (s *Server) watch(ctx context.Context) {
	last := map[*session]int64{} // messages
	tick := time.NewTicker(time.Second)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
		type pad struct {
			name string
			c    *session
		}
		var pads []pad
		s.mu.Lock()
		for _, x := range s.spaces {
			if x.session != nil {
				pads = append(pads, pad{x.read().Name, x.session})
			}
		}
		s.mu.Unlock()
		slices.SortFunc(pads, func(a, b pad) int { return cmp.Compare(a.name, b.name) })
		now := map[*session]int64{}
		for _, p := range pads {
			n, before := p.c.frames.Load(), last[p.c]
			now[p.c] = n
			if n == before { // over, or nothing arrives
				continue
			}
			st := p.c.status()
			v := st.State
			s.Verbose.line("ROCKET", "%-16s %-5s %-8s %7.1f m %6.1f m/s  tilt %3.0f/%3.0f  %5.2f V  %3d msg/s  loss %.0f %%", p.name, p.c.kind, cmp.Or(v.Phase, st.Stage),
				v.Height, v.Climb, v.Roll*57.2958, v.Pitch*57.2958, v.Volts, n-before, v.Loss)
		}
		last = now
	}
}
