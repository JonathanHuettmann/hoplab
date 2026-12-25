// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"context"
	"encoding/json"
	"errors"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"testing/fstest"
)

func TestTeamCode(t *testing.T) {
	dir := t.TempDir()
	team, err := LoadTeam(dir, "")
	if err != nil || len(team.Code) != 9 {
		t.Fatalf("%+v %v", team, err)
	}
	if again, _ := LoadTeam(dir, ""); again.token() != team.token() {
		t.Error("the code changed after a restart")
	}
	// Windows has no such bits, there the folder of the user protects the file
	if i, _ := os.Stat(filepath.Join(dir, "team.json")); runtime.GOOS != "windows" && i.Mode().Perm() != 0o600 {
		t.Errorf("others can read the code: %v", i.Mode())
	}
	if _, err := LoadTeam(dir, "a-b-c"); err == nil {
		t.Error("accepted a very short code")
	}

	s := New(context.Background(), "test")
	s.LAN, s.Team, s.Store = true, team, &Store{Dir: t.TempDir()}
	h := s.Handler(fstest.MapFS{"index.html": {Data: []byte("ok")}})
	ask := func(from, host, path, body string, more ...string) *httptest.ResponseRecorder {
		method := "GET"
		if body != "" {
			method = "POST"
		}
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		r.Host, r.RemoteAddr = host, from+":1000"
		r.Header.Set("X-HopLab", "1")
		for i := 0; i+1 < len(more); i += 2 {
			r.Header.Add(more[i], more[i+1])
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w
	}
	want := func(what string, w *httptest.ResponseRecorder, code int) {
		t.Helper()
		if w.Code != code {
			t.Errorf("%s: %d, want %d: %s", what, w.Code, code, w.Body)
		}
	}
	const lan, me = "192.168.1.24:8711", "192.168.1.50"
	want("this computer", ask("127.0.0.1", "localhost:8711", "/api/info", ""), 200)
	want("proxy on this computer", ask("127.0.0.1", "localhost:8711", "/api/info", "", "X-Forwarded-For", me), 401)
	want("page itself", ask(me, lan, "/", ""), 200)
	for _, p := range []string{"/api/info", "/api/stream", "/api/projects", "/api/team", "/api/session/log.csv"} {
		want("without code "+p, ask(me, lan, p, ""), 401)
	}
	want("change without code", ask(me, lan, "/api/connect", "{}"), 401)
	want("forged cookie", ask(me, lan, "/api/info", "", "Cookie", teamCookie+"="+team.Code), 401)

	right, _ := json.Marshal(map[string]string{"code": " " + strings.ToLower(strings.ReplaceAll(team.Code, "-", "")) + " "})
	w := ask(me, lan, "/api/login", string(right))
	want("typed without dash", w, 200)
	cookie := strings.Split(w.Header().Get("Set-Cookie"), ";")[0]
	want("member", ask(me, lan, "/api/info", "", "Cookie", cookie), 200)
	for range perMinute {
		want("wrong code", ask("192.168.1.66", lan, "/api/login", `{"code":"AAAA-AAAA"}`), 403)
	}
	want("guessing", ask("192.168.1.66", lan, "/api/login", string(right)), 429)
	want("others are not affected", ask(me, lan, "/api/login", string(right)), 200)

	s.Team, _ = LoadTeam(dir, "ROCKET-2027")
	want("old cookie after a new code", ask(me, lan, "/api/info", "", "Cookie", cookie), 401)
}

func TestProjects(t *testing.T) {
	s := &Store{Dir: filepath.Join(t.TempDir(), "projects")}
	content := func(name string) json.RawMessage {
		return json.RawMessage(`{"name":"` + name + `","rocket":{"motor":"d9","count":1}}`)
	}
	if len(s.List()) != 0 {
		t.Error("not empty")
	}
	a, err := s.Save(Saved{By: "Ada", Project: content("Hopper")})
	if err != nil || a.Rev != 1 {
		t.Fatalf("%+v %v", a, err)
	}
	b, err := s.Save(Saved{ID: a.ID, Rev: 1, By: "Ben", Project: content("Hopper 2")})
	if err != nil || b.Rev != 2 {
		t.Fatalf("%+v %v", b, err)
	}
	// Ada still has version 1 open
	var c conflict
	if _, err = s.Save(Saved{ID: a.ID, Rev: 1, By: "Ada", Project: content("Lost?")}); !errors.As(err, &c) || c.latest.By != "Ben" || c.latest.Rev != 2 {
		t.Errorf("overwritten: %v", err)
	}
	v, history, err := s.Get(a.ID, 1)
	if err != nil || v.Name != "Hopper" || len(history) != 2 || history[0].Rev != 2 {
		t.Errorf("%+v %+v %v", v, history, err)
	}
	for _, id := range []string{"../x", "..", a.ID + "/..", "zzzzzzzzzzzz"} {
		if _, _, err := s.Get(id, 0); !errors.Is(err, errNoProject) {
			t.Errorf("get %q: %v", id, err)
		}
		if _, err := s.Save(Saved{ID: id, Project: content("x")}); !errors.Is(err, errNoProject) {
			t.Errorf("save %q: %v", id, err)
		}
		if err := s.Remove(id); !errors.Is(err, errNoProject) {
			t.Errorf("remove %q: %v", id, err)
		}
	}
	for _, bad := range []string{`{}`, `[]`, `{"name":"x"}`, `{"name":" ","rocket":{"motor":"d9"}}`} {
		if _, err := s.Save(Saved{Project: json.RawMessage(bad)}); err == nil {
			t.Errorf("saved %s", bad)
		}
	}
	for i := 2; i < 40; i++ {
		if _, err := s.Save(Saved{ID: a.ID, Rev: i, Project: content("Hopper")}); err != nil {
			t.Fatal(err)
		}
	}
	if r := s.versions(a.ID); len(r) != keepVersions || r[len(r)-1] != 40 {
		t.Errorf("%d versions, last %d", len(r), r[len(r)-1])
	}
	n := s.changes()
	if err := s.Remove(a.ID); err != nil || len(s.List()) != 0 || s.changes() == n {
		t.Errorf("remove: %v", err)
	}
	if kept, _ := filepath.Glob(filepath.Join(filepath.Dir(s.Dir), "removed-projects", a.ID+"-*", "40.json")); len(kept) != 1 {
		t.Error("a removed project cannot be brought back")
	}
	if _, err := s.Save(Saved{ID: a.ID, Rev: 40, Project: content("x")}); !errors.Is(err, errNoProject) {
		t.Errorf("saved into a removed project: %v", err)
	}
}
