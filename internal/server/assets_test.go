// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"compress/gzip"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
)

func TestAssets(t *testing.T) {
	code := strings.Repeat("let rocket = 1;", 500)
	h := (&Server{}).Handler(fstest.MapFS{"index.html": {Data: []byte("<p>")}, "assets/a-1.js": {Data: []byte(code)}, "assets/f-1.woff2": {Data: []byte("font")}})
	ask := func(path, encoding string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(http.MethodGet, "http://localhost"+path, nil)
		r.Header.Set("Accept-Encoding", encoding)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w
	}
	for range 2 { // compressed now, then remembered
		w := ask("/assets/a-1.js", "gzip, br")
		if w.Header().Get("Content-Encoding") != "gzip" || w.Body.Len() >= len(code)/5 || !strings.HasPrefix(w.Header().Get("Content-Type"), "text/javascript") || !strings.Contains(w.Header().Get("Cache-Control"), "immutable") {
			t.Fatal(w.Header(), w.Body.Len())
		}
		z, err := gzip.NewReader(w.Body)
		if err != nil {
			t.Fatal(err)
		}
		if b, _ := io.ReadAll(z); string(b) != code {
			t.Fatal("content changed")
		}
	}
	for _, c := range [][2]string{{"/assets/a-1.js", ""}, {"/assets/a-1.js", "gzip;q=0"}, {"/assets/f-1.woff2", "gzip"}} {
		if w := ask(c[0], c[1]); w.Code != 200 || w.Header().Get("Content-Encoding") != "" {
			t.Error(c, w.Code, w.Header())
		}
	}
	if w := ask("/assets/gone.js", "gzip"); w.Code != 404 || strings.Contains(w.Header().Get("Cache-Control"), "immutable") {
		t.Error("missing file", w.Code, w.Header())
	}
	if w := ask("/", "gzip"); w.Header().Get("Cache-Control") != "no-cache" {
		t.Error("start page must stay fresh", w.Header())
	}
}
