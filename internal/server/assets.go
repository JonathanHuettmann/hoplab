// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"bytes"
	"compress/gzip"
	"io/fs"
	"mime"
	"net/http"
	"path"
	"strings"
	"sync"
)

// asset answers with a compressed file of the user interface. Their names change with their content, so browsers may keep them.
// It returns false if the file has to be sent as it is.
func asset(w http.ResponseWriter, r *http.Request, ui fs.FS, packed *sync.Map) bool {
	name := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
	if info, err := fs.Stat(ui, name); err != nil || info.IsDir() {
		return false
	}
	h := w.Header()
	h.Set("Cache-Control", "public, max-age=31536000, immutable")
	h.Set("Vary", "Accept-Encoding")
	kind := map[string]string{".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".wasm": "application/wasm"}[path.Ext(name)]
	if kind == "" || !accepts(r, "gzip") {
		if kind == "" {
			kind = mime.TypeByExtension(path.Ext(name))
		}
		if kind != "" {
			h.Set("Content-Type", kind)
		}
		return false
	}
	body, ok := packed.Load(name)
	if !ok {
		raw, err := fs.ReadFile(ui, name)
		if err != nil {
			return false
		}
		var b bytes.Buffer
		z := gzip.NewWriter(&b)
		z.Write(raw)
		z.Close()
		body, _ = packed.LoadOrStore(name, b.Bytes())
	}
	h.Set("Content-Type", kind)
	h.Set("Content-Encoding", "gzip")
	w.Write(body.([]byte))
	return true
}

func accepts(r *http.Request, encoding string) bool {
	for _, e := range strings.Split(r.Header.Get("Accept-Encoding"), ",") {
		name, q, _ := strings.Cut(e, ";")
		if strings.EqualFold(strings.TrimSpace(name), encoding) {
			return strings.ReplaceAll(q, " ", "") != "q=0"
		}
	}
	return false
}
