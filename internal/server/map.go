// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"time"
)

// The background of the map comes from OpenStreetMap, only when somebody switches it on, because the request tells their
// server where the launch site is. Pictures are kept, so the map also works in a field without internet if somebody has looked
// at the place before. Their rules forbid loading whole areas in advance: https://operations.osmfoundation.org/policies/tiles/

const (
	mapServer = "https://tile.openstreetmap.org/"
	keepTile  = 30 * 24 * time.Hour
)

func (s *Server) mapRoutes(mux *http.ServeMux) {
	dir, _ := os.UserCacheDir()
	dir = filepath.Join(dir, "hoplab", "map")
	two := make(chan struct{}, 2) // connections at once, as their rules ask
	client := &http.Client{Timeout: 10 * time.Second}
	mux.HandleFunc("GET /api/map/{z}/{x}/{y}", func(w http.ResponseWriter, r *http.Request) {
		z, e1 := strconv.Atoi(r.PathValue("z"))
		x, e2 := strconv.Atoi(r.PathValue("x"))
		y, e3 := strconv.Atoi(r.PathValue("y"))
		if errors.Join(e1, e2, e3) != nil || z < 0 || z > 19 || x < 0 || y < 0 || x >= 1<<z || y >= 1<<z {
			problem(w, 400, errors.New("no such part of the map"))
			return
		}
		name := strconv.Itoa(z) + "/" + strconv.Itoa(x) + "/" + strconv.Itoa(y) + ".png"
		file := filepath.Join(dir, filepath.FromSlash(name))
		give := func(b []byte) {
			w.Header().Set("Content-Type", "image/png")
			w.Header().Set("Cache-Control", "max-age=86400")
			w.Write(b)
		}
		i, err := os.Stat(file)
		if err == nil && time.Since(i.ModTime()) < keepTile {
			if b, err := os.ReadFile(file); err == nil {
				give(b)
				return
			}
		}
		select {
		case two <- struct{}{}:
			defer func() { <-two }()
		case <-r.Context().Done():
			return
		}
		b, err := func() ([]byte, error) {
			q, _ := http.NewRequestWithContext(r.Context(), "GET", mapServer+name, nil)
			q.Header.Set("User-Agent", "HopLab/"+s.Version+" (+https://github.com/JonathanHuettmann/hoplab)")
			a, err := client.Do(q)
			if err != nil {
				return nil, err
			}
			defer a.Body.Close()
			b, err := io.ReadAll(io.LimitReader(a.Body, 1<<20))
			if err == nil && (a.StatusCode != 200 || len(b) < 8 || string(b[1:4]) != "PNG") {
				err = errors.New("the map server answered " + a.Status)
			}
			return b, err
		}()
		if err != nil {
			if old, e := os.ReadFile(file); e == nil { // better an old map than none
				give(old)
				return
			}
			problem(w, 502, errors.New("the map cannot be loaded"))
			return
		}
		if os.MkdirAll(filepath.Dir(file), 0o755) == nil {
			os.WriteFile(file, b, 0o644)
		}
		give(b)
	})
}
