// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/JonathanHuettmann/hoplab/internal/flightlog"
)

// The page reads files that are still being written: only whole lines count.
func TestPart(t *testing.T) {
	p := filepath.Join(t.TempDir(), "x")
	if s, at := part(p, 0); s != "" || at != 0 {
		t.Error(s, at)
	}
	os.WriteFile(p, []byte("one\ntw"), 0o644)
	s, at := part(p, 0)
	if s != "one\n" || at != 4 {
		t.Errorf("%q %d", s, at)
	}
	os.WriteFile(p, []byte("one\ntwo\n"), 0o644)
	if s, at = part(p, at); s != "two\n" || at != 8 {
		t.Errorf("%q %d", s, at)
	}
	if s, at = part(p, at); s != "" || at != 8 {
		t.Errorf("%q %d", s, at)
	}
	if s, at = part(p, 99); s != "" || at != 99 {
		t.Errorf("%q %d", s, at)
	}
}

// A flight in real time shows what its payload does while it flies, and the recording shows the same later.
func TestStepsLive(t *testing.T) {
	if os.Getenv("HOPLAB_FLY") == "" {
		t.Skip("set HOPLAB_FLY=1 to fly")
	}
	s, url := serve(t)
	s.Flights = &flightlog.Store{Dir: filepath.Join(t.TempDir(), "flights")}
	a := open(t, url)
	p, _ := json.Marshal(ready(t, "first-hop"))
	a.post("space/open", `{"by":"Ada","project":`+string(p)+`}`, 200)
	a.post("sim/start", `{"conditions":{"wind":2,"seed":3}}`, 200)
	status := func() (v Status) {
		a.mu.Lock()
		defer a.mu.Unlock()
		json.Unmarshal([]byte(a.last["status"]), &v)
		return v
	}
	wait := func(stage string, most time.Duration) Status {
		t.Helper()
		for end := time.Now().Add(most); time.Now().Before(end); time.Sleep(100 * time.Millisecond) {
			if v := status(); v.Stage == stage {
				return v
			} else if v.Stage == "failed" {
				t.Fatal(v.Error)
			}
		}
		t.Fatalf("not %s: %+v", stage, status())
		return Status{}
	}
	get := func(path string) (v Steps) {
		t.Helper()
		r, err := a.http.Get(url + "/api/" + path)
		if err != nil {
			t.Fatal(err)
		}
		defer r.Body.Close()
		b, _ := io.ReadAll(r.Body)
		if r.StatusCode != 200 {
			t.Fatalf("%s: %d %s", path, r.StatusCode, b)
		}
		if err := json.Unmarshal(b, &v); err != nil {
			t.Fatal(err)
		}
		return v
	}
	id := wait("ready", 3*time.Minute).Flight
	if v := get("flights/" + id + "/steps"); !v.Live || len(v.Project) == 0 || len(v.Curve) != 0 {
		t.Errorf("on the pad: %+v", v)
	}
	a.post("session/launch", "", 200)
	var all Steps
	parts, flying := 0, 0
	for end := time.Now().Add(4 * time.Minute); ; time.Sleep(200 * time.Millisecond) {
		if time.Now().After(end) {
			t.Fatal("the flight does not end")
		}
		v := get(fmt.Sprintf("flights/%s/steps?steps=%d&curve=%d", id, all.At[0], all.At[1]))
		if len(v.Curve) > 0 {
			if parts++; v.Live {
				flying++
			}
		}
		all.Ran, all.Curve, all.At, all.Result = append(all.Ran, v.Ran...), append(all.Curve, v.Curve...), v.At, v.Result
		if !v.Live {
			break
		}
	}
	if flying < 20 || len(all.Ran) == 0 || !strings.Contains(string(all.Result), `"outcome"`) {
		t.Errorf("%d parts, %d while flying, %d steps, result %s", parts, flying, len(all.Ran), all.Result)
	}
	whole := get("flights/" + id + "/steps")
	if whole.Live || !reflect.DeepEqual(whole.Ran, all.Ran) || !reflect.DeepEqual(whole.Curve, all.Curve) {
		t.Errorf("the recording differs: %d and %d steps, %d and %d points", len(whole.Ran), len(all.Ran), len(whole.Curve), len(all.Curve))
	}
	if m, err := s.Flights.Get(id); err != nil || !m.Steps {
		t.Error(m, err)
	}
	t.Logf("%d steps and %d points in %d parts, result %s", len(all.Ran), len(all.Curve), parts, all.Result)
}
