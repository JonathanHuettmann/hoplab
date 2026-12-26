// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"compress/gzip"
	"encoding/json"
	"strings"
	"testing"

	"github.com/JonathanHuettmann/hoplab/internal/link"
)

func TestController(t *testing.T) {
	r := do(t, "GET", "/api/controller/about", "", nil)
	z, err := gzip.NewReader(r.Body)
	if err != nil {
		t.Fatal(err)
	}
	about := map[string]struct {
		N string `json:"n"`
	}{}
	if err := json.NewDecoder(z).Decode(&about); err != nil || about["BATT_CAPACITY"].N == "" || len(about) < 3000 {
		t.Error(err, len(about))
	}
	// Without a rocket nothing happens
	for _, q := range [][2]string{{"POST", "set"}, {"POST", "do/gyro"}, {"POST", "read"}, {"POST", "fetch"}, {"GET", "logs"}, {"GET", "settings"}, {"GET", "settings.param"}} {
		if r := do(t, q[0], "/api/controller/"+q[1], `{"name":"BATT_CAPACITY","value":1,"id":1,"size":1}`, map[string]string{"X-HopLab": "1", "Content-Type": "application/json"}); r.Code != 409 {
			t.Error(q, r.Code, r.Body)
		}
	}
	for _, p := range []string{"3/8/0", "20/1/1", "-1/0/0", "a/b/c", "2/-1/0"} {
		if r := do(t, "GET", "/api/map/"+p, "", nil); r.Code != 400 {
			t.Error("map", p, r.Code)
		}
	}
}

func TestSettingsFile(t *testing.T) {
	var b strings.Builder
	writeSettings(&b, map[string]link.Param{"B": {Value: float64(float32(.1))}, "A": {Value: 1500}, "C": {Value: -3e-9}})
	if b.String() != "A,1500\nB,0.1\nC,-3e-09\n" {
		t.Error(b.String())
	}
}
