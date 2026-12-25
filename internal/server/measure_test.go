// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"encoding/json"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/JonathanHuettmann/hoplab/internal/measure"
)

func TestMeasure(t *testing.T) {
	s := New(t.Context(), "test")
	s.lab = measure.New(filepath.Join(t.TempDir(), "measurements"), "test")
	defer s.lab.Close()
	h := s.Handler(fstest.MapFS{"index.html": {Data: []byte("ok")}})
	ask := func(method, path, body string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		r.Host, r.RemoteAddr = "localhost:8711", "127.0.0.1:1000"
		r.Header.Set("X-HopLab", "1")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w
	}
	for _, c := range []struct {
		path, body string
		code       int
	}{
		{"connect", `{"port":"/etc/passwd"}`, 400},
		{"record", `{"name":"x"}`, 400}, // no board
		{"connect", `{"pretend":true}`, 200},
		{"set", `{"id":"sht4x.interval","value":0.05}`, 200},
		{"set", `{"id":"sensors","value":1}`, 400},
		{"sensors", `{"list":["sht4x","tmp117"]}`, 200},
		{"sensors", `{"list":["rm"]}`, 400},
		{"stop", `{}`, 400},
		{"record", `{"name":"Übung 1","by":"Ada"}`, 200},
		{"end", `{}`, 409},
		{"connect", `{"pretend":true}`, 409},
	} {
		if w := ask("POST", "/api/measure/"+c.path, c.body); w.Code != c.code {
			t.Errorf("%s %s: %d %s", c.path, c.body, w.Code, w.Body)
		}
	}
	var look struct {
		State   measure.State
		Samples [][3]float64
	}
	for i := 0; look.State.Recording == nil || look.State.Recording.Count < 10; i++ {
		time.Sleep(20 * time.Millisecond)
		json.Unmarshal(ask("GET", "/api/measure?session=0&after=0", "").Body.Bytes(), &look)
		if i > 200 {
			t.Fatalf("%+v", look)
		}
	}
	if !s.room().Recording {
		t.Error("the other browsers do not learn about the recording")
	}
	var id string
	json.Unmarshal(ask("POST", "/api/measure/stop", "{}").Body.Bytes(), &id)
	for path, want := range map[string]string{"data.csv": "time,seconds,channel", "spreadsheet.csv?lang=de": "Zeit;Sekunden;", "all.zip": "PK"} {
		w := ask("GET", "/api/measurements/"+id+"/"+path, "")
		if w.Code != 200 || !strings.Contains(w.Body.String(), want) || !strings.Contains(w.Header().Get("Content-Disposition"), `filename="bung-1-20`) {
			t.Errorf("%s: %d %v", path, w.Code, w.Header())
		}
	}
	for _, path := range []string{id + "/measurement.json", "ffffffffffff/data.csv", "ffffffffffff"} {
		if w := ask("GET", "/api/measurements/"+path, ""); w.Code != 404 {
			t.Errorf("%s: %d", path, w.Code)
		}
	}
	if w := ask("GET", "/api/measurements/"+id+"?steps=100", ""); w.Code != 200 || !strings.Contains(w.Body.String(), `"points":[[`) {
		t.Errorf("%d %s", w.Code, w.Body)
	}
	if w := ask("POST", "/api/measurements/remove", `{"id":"`+id+`"}`); w.Code != 200 || len(s.lab.List()) != 0 {
		t.Error("remove")
	}
}
