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
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"testing/fstest"
	"time"

	"github.com/JonathanHuettmann/hoplab/internal/link"
)

func TestLAN(t *testing.T) {
	ui := fstest.MapFS{"index.html": {Data: []byte("ok")}}
	for _, c := range []struct {
		name, host, remote string
		lan                bool
		want               int
	}{
		{"local only", "192.168.1.24:8711", "192.168.1.50:1000", false, 403},
		{"by address", "192.168.1.24:8711", "192.168.1.50:1000", true, 200},
		{"by Tailscale address", "100.92.1.2:8711", "100.92.1.3:1000", true, 200},
		{"still local", "localhost:8711", "127.0.0.1:1000", true, 200},
		{"from the internet", "192.168.1.24:8711", "8.8.8.8:1000", true, 403},
		{"rebinding", "evil.example:8711", "192.168.1.50:1000", true, 403},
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

// computer is a browser with an open page. It keeps the last message of every kind.
type computer struct {
	t    *testing.T
	url  string
	http *http.Client
	mu   sync.Mutex
	last map[string]string
}

func open(t *testing.T, url string) *computer {
	jar, _ := cookiejar.New(nil)
	c := &computer{t: t, url: url, http: &http.Client{Jar: jar}, last: map[string]string{}}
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
			} else if d, ok := strings.CutPrefix(in.Text(), "data: "); ok {
				c.mu.Lock()
				c.last[kind] = d
				c.mu.Unlock()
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

// sees waits until the last message of a kind contains all these texts.
func (c *computer) sees(kind string, want ...string) {
	c.t.Helper()
	var got string
	for range 100 {
		c.mu.Lock()
		got = c.last[kind]
		c.mu.Unlock()
		if got != "" && !slices.ContainsFunc(want, func(w string) bool { return !strings.Contains(got, w) }) {
			return
		}
		time.Sleep(50 * time.Millisecond)
	}
	c.t.Fatalf("never saw %q in %s: %s", want, kind, got)
}

func serve(t *testing.T) (*Server, string) {
	ctx, stop := context.WithCancel(context.Background())
	s := New(ctx, "test")
	s.Store = &Store{Dir: filepath.Join(t.TempDir(), "projects")}
	web := httptest.NewServer(s.Handler(fstest.MapFS{"index.html": {Data: []byte("ok")}}))
	t.Cleanup(func() { stop(); web.Close() }) // Close waits for the open pages, so stop them first
	return s, web.URL
}

func rocketNamed(name string) string {
	return `{"name":"` + name + `","rocket":{"motor":"d9","count":1,"fins":true,"assist":1.3},"payload":[],"wiring":{"nodes":[],"edges":[]}}`
}

func begin(c *computer, name, by string) string {
	c.t.Helper()
	var x struct{ ID string }
	json.Unmarshal([]byte(c.post("space/open", `{"by":"`+by+`","project":`+rocketNamed(name)+`}`, 200)), &x)
	return x.ID
}

// Everybody who has a project open sees and changes the same one.
func TestSpace(t *testing.T) {
	s, url := serve(t)
	a, b, c := open(t, url), open(t, url), open(t, url)
	a.post("check/start", `{}`, 409) // no project yet
	id := begin(a, "Hopper", "Ada")
	b.post("space/open", `{"id":"nothere00000"}`, 404)
	b.post("space/open", `{"id":"`+id+`","by":"Ben"}`, 200)
	other := begin(c, "Other", "Cem")
	a.sees("space", "Ada", "Ben", `"id":"`+id+`"`)

	// A change arrives everywhere, one that is based on an old state is refused
	change := func(id, name string, n string) string {
		return `{"id":"` + id + `","n":` + n + `,"project":` + rocketNamed(name) + `}`
	}
	b.post("space/change", change(id, "Hopper 2", "1"), 200)
	a.sees("project", "Hopper 2", `"n":2`, `"by":"Ben"`)
	if got := a.post("space/change", change(id, "Lost?", "1"), 409); !strings.Contains(got, "Hopper 2") {
		t.Error("the newest state is missing:", got)
	}
	a.post("space/change", change(other, "Not mine", "1"), 409)
	a.post("space/change", `{"id":"`+id+`","n":2,"project":{}}`, 400)
	c.sees("project", "Other", `"n":1`)

	// It survives a restart, versions are kept on demand
	if l, err := s.Store.Live(id); err != nil || !strings.Contains(string(l.Project), "Hopper 2") {
		t.Error(l, err)
	}
	if got := a.post("projects/save", "", 200); !strings.Contains(got, `"rev":1`) || !strings.Contains(got, "Ada") {
		t.Error(got)
	}
	c.post("projects/remove", `{"id":"`+id+`"}`, 409) // Ada and Ben are working on it
}

// The simulated rocket stands on one pad for the whole project. One person launches, everybody may abort.
func TestPad(t *testing.T) {
	s, url := serve(t)
	a, b, c := open(t, url), open(t, url), open(t, url)
	id := begin(a, "Hopper", "Ada")
	b.post("space/open", `{"id":"`+id+`","by":"Ben"}`, 200)
	begin(c, "Other", "Cem")
	stand := func() *session { return &session{kind: "sim", stage: "ready", cancel: func() {}} }
	s.mu.Lock()
	x, ada := s.spaces[id], (*desk)(nil)
	for _, d := range s.desks {
		if d.name == "Ada" {
			ada = d
		}
	}
	s.mu.Unlock()
	s.put(x, ada, stand(), "")
	a.sees("status", `"stage":"ready"`)
	b.sees("status", `"stage":"ready"`)
	b.sees("space", `"name":"Ada","you":false,"control":true`)
	if got := b.post("session/launch", "", 409); !strings.Contains(got, "Ada has launch control") {
		t.Error(got)
	}
	b.post("session/end", "", 409)
	if got := b.post("session/abort", "", 409); !strings.Contains(got, "not connected") { // allowed, but there is no link in this test
		t.Error(got)
	}
	c.post("session/launch", "", 409)
	b.post("space/control", "", 200)
	a.sees("space", `"name":"Ben","you":false,"control":true`)
	a.post("session/end", "", 409)
	b.post("session/end", "", 200)
	a.sees("status", "null")

	// Launch control is free when that computer is gone
	s.put(x, ada, stand(), "")
	s.mu.Lock()
	ada.streams, ada.seen = 0, time.Now().Add(-time.Minute)
	s.mu.Unlock()
	b.post("session/end", "", 200)
}

// The real rocket exists once. It belongs to the project that connected it.
func TestRealRocket(t *testing.T) {
	esp, err := link.NewBridge(0, net.IPv4(127, 0, 0, 1))
	if err != nil {
		t.Fatal(err)
	}
	defer esp.Close()
	s, url := serve(t)
	a, b, c := open(t, url), open(t, url), open(t, url)
	id := begin(a, "Hopper", "Ada")
	b.post("space/open", `{"id":"`+id+`","by":"Ben"}`, 200)
	begin(c, "Other", "Cem")
	at := esp.Addr().String()
	connect := `{"via":"wifi","address":"` + at + `"}`
	a.post("connect", connect, 200)
	b.sees("status", `"kind":"real"`)
	c.sees("space", `"real":{"at":"`+at+`","project":"`+id+`","name":"Hopper"}`)
	if got := c.post("connect", connect, 409); !strings.Contains(got, "Hopper") {
		t.Error(got)
	}
	b.post("session/end", "", 409)
	b.post("sim/start", `{}`, 409)
	a.post("sim/start", `{}`, 409) // disconnect first
	a.post("session/launch", "", 409)

	// It stays connected when everybody leaves
	s.mu.Lock()
	for _, d := range s.desks {
		d.streams, d.seen = 0, time.Now().Add(-13*time.Hour)
	}
	s.sweep()
	left := s.spaces[id]
	s.mu.Unlock()
	if left == nil || left.session == nil {
		t.Fatal("the rocket was disconnected")
	}
	left.session.close()
}
