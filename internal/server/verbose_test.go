// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"bytes"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/JonathanHuettmann/hoplab/internal/link"
)

func TestVerbose(t *testing.T) {
	var out bytes.Buffer
	s := &Server{Verbose: &Verbose{Out: &out}}
	h := s.watched(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/login" {
			problem(w, 401, errors.New("wrong"))
		}
	}))
	ask := func(method, path, body string) {
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		r.RemoteAddr = "192.0.2.7:1234"
		h.ServeHTTP(httptest.NewRecorder(), r)
	}
	ask("POST", "/api/login", `{"code":"ABCD-1234"}`)
	ask("GET", "/api/map/1/2/3?code=ABCD-1234", "")
	ask("POST", "/api/session/hold?code=ABCD-1234", "")
	s.Verbose.event("Rocket", link.Event{Kind: "message", Text: "hello\x1b]0;title\a\nworld"})
	got := out.String()
	if n := strings.Count(got, "\n"); n != 3 {
		t.Errorf("%d lines instead of 3:\n%s", n, got)
	}
	for _, want := range []string{"/api/login", " 401 ", "/api/session/hold", "192.0.2.7", "hello?]0;title??world"} {
		if !strings.Contains(got, want) {
			t.Errorf("%q is missing in\n%s", want, got)
		}
	}
	for _, bad := range []string{"ABCD", "\x1b", "/api/map"} {
		if strings.Contains(got, bad) {
			t.Errorf("%q must not be in\n%s", bad, got)
		}
	}
}
