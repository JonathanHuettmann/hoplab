// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/mainlydesign/hoplab/internal/link"
)

func TestLAN(t *testing.T) {
	ui := fstest.MapFS{"index.html": {Data: []byte("ok")}}
	for _, c := range []struct {
		name, host, remote string
		lan                bool
		want               int
	}{
		{"local only", "192.168.178.24:8711", "192.168.178.50:1000", false, 403},
		{"by address", "192.168.178.24:8711", "192.168.178.50:1000", true, 200},
		{"by Tailscale address", "100.92.1.2:8711", "100.92.1.3:1000", true, 200},
		{"still local", "localhost:8711", "127.0.0.1:1000", true, 200},
		{"from the internet", "192.168.178.24:8711", "8.8.8.8:1000", true, 403},
		{"rebinding", "evil.example:8711", "192.168.178.50:1000", true, 403},
	} {
		s := New(context.Background(), "test")
		s.LAN = c.lan
		r := httptest.NewRequest("GET", "/api/info", nil)
		r.Host, r.RemoteAddr = c.host, c.remote
		w := httptest.NewRecorder()
		s.Handler(ui).ServeHTTP(w, r)
		if w.Code != c.want {
			t.Errorf("%s: %d, want %d: %s", c.name, w.Code, c.want, w.Body)
		}
	}
}

// computer is a browser with an open page.
type computer struct {
	t    *testing.T
	url  string
	http *http.Client
	room chan room
}

func open(t *testing.T, url string) *computer {
	jar, _ := cookiejar.New(nil)
	c := &computer{t, url, &http.Client{Jar: jar}, make(chan room, 100)}
	r, err := c.http.Get(url)
	if err != nil {
		t.Fatal(err)
	}
	r.Body.Close()
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	q, _ := http.NewRequestWithContext(ctx, "GET", url+"/api/stream", nil)
	st, err := c.http.Do(q)
	if err != nil {
		t.Fatal(err)
	}
	go func() {
		defer st.Body.Close()
		in, kind := bufio.NewScanner(st.Body), ""
		in.Buffer(nil, 1<<20)
		for in.Scan() {
			if k, ok := strings.CutPrefix(in.Text(), "event: "); ok {
				kind = k
			} else if d, ok := strings.CutPrefix(in.Text(), "data: "); ok && kind == "room" {
				var x room
				json.Unmarshal([]byte(d), &x)
				c.room <- x
			}
		}
	}()
	return c
}

func (c *computer) post(path, body string, want int) string {
	c.t.Helper()
	q, _ := http.NewRequest("POST", c.url+"/api/"+path, strings.NewReader(body))
	q.Header.Set("X-HopLab", "1")
	r, err := c.http.Do(q)
	if err != nil {
		c.t.Fatal(err)
	}
	defer r.Body.Close()
	b, _ := io.ReadAll(r.Body)
	if r.StatusCode != want {
		c.t.Fatalf("%s: %d, want %d: %s", path, r.StatusCode, want, b)
	}
	return string(b)
}

func (c *computer) sees(want room) {
	c.t.Helper()
	for {
		select {
		case x := <-c.room:
			if x == want {
				return
			}
		case <-time.After(5 * time.Second):
			c.t.Fatalf("never saw %+v", want)
		}
	}
}

// Several computers use one HopLab: the rocket is shared, everything else is separate.
func TestDesks(t *testing.T) {
	esp, err := link.NewBridge(0, net.IPv4(127, 0, 0, 1))
	if err != nil {
		t.Fatal(err)
	}
	defer esp.Close()
	ctx, stop := context.WithCancel(context.Background())
	s := New(ctx, "test")
	web := httptest.NewServer(s.Handler(fstest.MapFS{"index.html": {Data: []byte("ok")}}))
	defer web.Close() // waits for the open pages, so stop them first
	defer stop()
	a, b, c := open(t, web.URL), open(t, web.URL), open(t, web.URL)

	at := esp.Addr().String()
	connect := `{"via":"wifi","address":"` + at + `"}`
	a.post("watch", "", 409)
	a.post("connect", connect, 200)
	b.sees(room{at, 1, 0, false})
	b.post("session/abort", "", 409) // not watching yet
	b.post("watch", "", 200)
	c.sees(room{at, 2, 0, false})
	c.post("connect", `{"via":"wifi","address":"127.0.0.1:9"}`, 409) // others are watching this one
	c.post("connect", connect, 200)                                  // the same rocket: join
	a.sees(room{at, 3, 0, false})
	first := s.rocket

	a.post("session/end", "", 200)
	b.sees(room{at, 2, 0, false})
	c.post("session/end", "", 200)
	b.sees(room{at, 1, 0, false})
	if s.mu.Lock(); s.rocket != first {
		t.Error("the rocket was disconnected while someone was watching")
	}
	s.mu.Unlock()
	b.post("session/end", "", 200)
	a.sees(room{})
	if s.mu.Lock(); s.rocket != nil || len(s.desks) != 3 {
		t.Errorf("rocket %v, %d desks", s.rocket, len(s.desks))
	}
	s.mu.Unlock()
}
