// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"context"
	"encoding/json"
	"math"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
)

func do(t *testing.T, method, path, body string, header map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	h := New(context.Background(), "test").Handler(fstest.MapFS{"index.html": {Data: []byte("ok")}})
	r := httptest.NewRequest(method, "http://localhost:8711"+path, strings.NewReader(body))
	for k, v := range header {
		if k == "Host" {
			r.Host = v
		} else {
			r.Header.Set(k, v)
		}
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

func TestGuard(t *testing.T) {
	own := map[string]string{"X-HopLab": "1"}
	for _, c := range []struct {
		name, method, path string
		header             map[string]string
		want               int
	}{
		{"page", "GET", "/", nil, 200},
		{"info", "GET", "/api/info", nil, 200},
		{"rebinding", "GET", "/api/info", map[string]string{"Host": "evil.example:8711"}, 403},
		{"other site", "GET", "/api/info", map[string]string{"Origin": "http://evil.example"}, 403},
		{"no header", "POST", "/api/session/launch", nil, 403},
		{"no rocket", "POST", "/api/session/launch", own, 409},
		{"unknown port", "POST", "/api/connect", own, 400},
	} {
		body := `{"via":"serial","baud":115200,"port":"/etc/passwd"}`
		if w := do(t, c.method, c.path, body, c.header); w.Code != c.want {
			t.Errorf("%s: %d, want %d: %s", c.name, w.Code, c.want, w.Body)
		}
	}
}

func TestPlan(t *testing.T) {
	w := do(t, "POST", "/api/plan", `{"rocket":{"motor":"d9","count":1,"fins":true,"assist":1.3},"payload":[{"uid":"m1","module":"camera"}],"wiring":{"nodes":[],"edges":[]}}`, map[string]string{"X-HopLab": "1"})
	var p struct {
		Report  struct{ Mass float64 }
		Program struct {
			Lua    string
			Issues []any
		}
	}
	if err := json.Unmarshal(w.Body.Bytes(), &p); err != nil || w.Code != http.StatusOK {
		t.Fatal(w.Code, err)
	}
	if math.Abs(p.Report.Mass-1052) > .2 || p.Program.Lua == "" || p.Program.Issues == nil {
		t.Errorf("mass %v, issues %v", p.Report.Mass, p.Program.Issues)
	}
}

func TestMissingPart(t *testing.T) {
	w := do(t, "POST", "/api/plan", `{"rocket":{"motor":"nope","count":1,"fins":true,"assist":1.3},"payload":[{"uid":"m1","module":"gone"}],"wiring":{"nodes":[],"edges":[]}}`, map[string]string{"X-HopLab": "1"})
	if n := strings.Count(w.Body.String(), "is missing"); n != 3 { // motor, payload, wiring
		t.Errorf("%d messages: %s", n, w.Body)
	}
}
