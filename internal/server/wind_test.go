// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"math"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/JonathanHuettmann/hoplab/internal/link"
	"github.com/JonathanHuettmann/hoplab/internal/sim"
	"github.com/JonathanHuettmann/hoplab/internal/wind"
)

func TestWind(t *testing.T) {
	sensor := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.Write([]byte("wind=4 dir=270")) }))
	defer sensor.Close()
	s := New(t.Context(), "test")
	h := s.Handler(fstest.MapFS{"index.html": {Data: []byte("ok")}})
	ask := func(path, body string) int {
		r := httptest.NewRequest("POST", path, strings.NewReader(body))
		r.Host, r.RemoteAddr = "localhost:8711", "127.0.0.1:1000"
		r.Header.Set("X-HopLab", "1")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w.Code
	}
	if c := ask("/api/wind/connect", `{"via":"network","address":"`+strings.TrimPrefix(sensor.URL, "http://")+`"}`); c != 200 {
		t.Fatal(c)
	}
	for i := 0; !s.windState().Connected; i++ {
		if time.Sleep(50 * time.Millisecond); i > 60 {
			t.Fatalf("%+v", s.windState())
		}
	}
	if v := s.windState(); v.Now != 4 || v.Level != "bad" {
		t.Errorf("%+v", v)
	}
	for _, bad := range []string{`{"via":"network","address":"8.8.8.8"}`, `{"via":"serial","port":"/etc/passwd"}`, `{}`} {
		if c := ask("/api/wind/connect", bad); c != 400 {
			t.Errorf("%s: %d", bad, c)
		}
	}
	if c := ask("/api/wind/end", "{}"); c != 200 || s.windState().At != "" {
		t.Errorf("still connected, %d", c)
	}
}

func TestWindInFlight(t *testing.T) {
	from := 270.
	c := conditions(sim.Case{}, Conditions{Wind: 5, From: &from})
	if math.Abs(c.Wind[0]) > .001 || math.Abs(c.Wind[1]-5) > .001 {
		t.Errorf("west wind blows towards %v, want east", c.Wind)
	}
	v := wind.State{Connected: true, Now: 3.5}
	n := &session{kind: "real", wind: func() wind.State { return v }}
	n.onSample(link.State{Time: 1})
	if p := n.track[0]; p.Wind == nil || *p.Wind != 3.5 {
		t.Errorf("wind is missing in the flight data: %+v", p)
	}
	v.Connected, n.windAt = false, time.Time{}
	time.Sleep(20 * time.Millisecond)
	n.onSample(link.State{Time: 1.02})
	if p := n.track[1]; p.Wind != nil {
		t.Errorf("old wind in the flight data: %+v", p)
	}
}
