// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"cmp"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Store keeps the projects of a team. Every project is a folder with one file per version, so nothing gets lost when
// two people work on the same rocket.
type Store struct {
	Dir string
	mu  sync.Mutex
	n   int // counts changes, so that open pages notice them
}

// Saved is one version of a project.
type Saved struct {
	ID      string          `json:"id"`
	Rev     int             `json:"rev"`
	Name    string          `json:"name"`
	By      string          `json:"by"`
	Time    time.Time       `json:"time"`
	Project json.RawMessage `json:"project,omitempty"`
}

const (
	keepVersions = 30
	maxProjects  = 1000
)

var projectID = regexp.MustCompile(`^[0-9a-f]{12}$`)

var errNoProject = errors.New("this project does not exist")

// conflict says that somebody else has saved in the meantime.
type conflict struct{ latest Saved }

func (c conflict) Error() string { return "somebody has saved a newer version" }

// versions returns the version numbers of a project, oldest first.
func (s *Store) versions(id string) []int {
	list, _ := os.ReadDir(filepath.Join(s.Dir, id))
	var out []int
	for _, e := range list {
		if n, err := strconv.Atoi(strings.TrimSuffix(e.Name(), ".json")); err == nil && n > 0 && strings.HasSuffix(e.Name(), ".json") {
			out = append(out, n)
		}
	}
	slices.Sort(out)
	return out
}

func (s *Store) file(id string, rev int) string {
	return filepath.Join(s.Dir, id, strconv.Itoa(rev)+".json")
}

func (s *Store) read(id string, rev int) (Saved, error) {
	var v Saved
	b, err := os.ReadFile(s.file(id, rev))
	if errors.Is(err, fs.ErrNotExist) {
		return v, errNoProject
	}
	if err == nil {
		err = json.Unmarshal(b, &v)
	}
	v.ID, v.Rev = id, rev
	return v, err
}

// List returns the latest version of every project without its content, the most recent first.
func (s *Store) List() []Saved {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := []Saved{}
	list, _ := os.ReadDir(s.Dir)
	for _, e := range list {
		if !projectID.MatchString(e.Name()) {
			continue
		}
		if r := s.versions(e.Name()); len(r) > 0 {
			if v, err := s.read(e.Name(), r[len(r)-1]); err == nil {
				v.Project = nil
				out = append(out, v)
			}
		}
	}
	slices.SortFunc(out, func(a, b Saved) int { return cmp.Or(b.Time.Compare(a.Time), cmp.Compare(a.ID, b.ID)) })
	return out
}

// Get returns a version, 0 is the latest, and what older ones there are.
func (s *Store) Get(id string, rev int) (Saved, []Saved, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !projectID.MatchString(id) {
		return Saved{}, nil, errNoProject
	}
	all, history := s.versions(id), []Saved{}
	if len(all) == 0 {
		return Saved{}, nil, errNoProject
	}
	if rev == 0 {
		rev = all[len(all)-1]
	}
	for _, n := range slices.Backward(all) {
		if v, err := s.read(id, n); err == nil {
			v.Project = nil
			history = append(history, v)
		}
	}
	v, err := s.read(id, rev)
	return v, history, err
}

// Save adds a version. Without an id it starts a new project. The version the change is based on has to be the latest.
func (s *Store) Save(v Saved) (Saved, error) {
	var p Project
	if err := json.Unmarshal(v.Project, &p); err != nil || p.Rocket.Motor == "" {
		return v, errors.New("this is not a HopLab project")
	}
	v.Name, v.By, v.Time = clean(p.Name, 60), clean(v.By, 40), time.Now().UTC().Truncate(time.Second)
	if v.Name == "" {
		return v, errors.New("the project needs a name")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if v.ID == "" {
		if list, _ := os.ReadDir(s.Dir); len(list) >= maxProjects {
			return v, errors.New("there are too many projects, remove some first")
		}
		b := make([]byte, 6)
		rand.Read(b)
		v.ID, v.Rev = hex.EncodeToString(b), 0
	} else if !projectID.MatchString(v.ID) {
		return v, errNoProject
	}
	all, last := s.versions(v.ID), 0
	if len(all) > 0 {
		last = all[len(all)-1]
	}
	if last == 0 && v.Rev != 0 {
		return v, errNoProject
	}
	if last != v.Rev {
		l, _ := s.read(v.ID, last)
		l.Project = nil
		return v, conflict{l}
	}
	v.Rev = last + 1
	b, err := json.Marshal(v)
	if err != nil {
		return v, err
	}
	dir := filepath.Join(s.Dir, v.ID)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return v, err
	}
	tmp := filepath.Join(dir, "new")
	if err := writeSynced(tmp, b); err != nil {
		return v, err
	}
	if err := os.Rename(tmp, s.file(v.ID, v.Rev)); err != nil {
		return v, err
	}
	for i := 0; i < len(all)-keepVersions+1; i++ {
		os.Remove(s.file(v.ID, all[i]))
	}
	s.n++
	v.Project = nil
	return v, nil
}

// Remove moves a project to the folder "removed", from where it can be brought back by hand.
func (s *Store) Remove(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !projectID.MatchString(id) || len(s.versions(id)) == 0 {
		return errNoProject
	}
	bin := filepath.Join(filepath.Dir(s.Dir), "removed-projects")
	if err := os.MkdirAll(bin, 0o700); err != nil {
		return err
	}
	s.n++
	return os.Rename(filepath.Join(s.Dir, id), filepath.Join(bin, fmt.Sprintf("%s-%d", id, time.Now().Unix())))
}

func (s *Store) changes() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.n
}

// writeSynced makes sure the content is on the disk before the file gets its name.
func writeSynced(name string, b []byte) error {
	f, err := os.OpenFile(name, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o600)
	if err != nil {
		return err
	}
	_, err = f.Write(b)
	return errors.Join(err, f.Sync(), f.Close())
}

// clean removes control characters and limits the length.
func clean(s string, most int) string {
	r := []rune(strings.TrimSpace(strings.Map(func(r rune) rune {
		if r < 32 || r == 127 {
			return -1
		}
		return r
	}, s)))
	return string(r[:min(len(r), most)])
}

func (s *Server) projects(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/projects", func(w http.ResponseWriter, r *http.Request) { reply(w, s.Store.List()) })
	mux.HandleFunc("GET /api/projects/{id}", func(w http.ResponseWriter, r *http.Request) {
		rev, _ := strconv.Atoi(r.URL.Query().Get("rev"))
		v, history, err := s.Store.Get(r.PathValue("id"), rev)
		if err != nil {
			problem(w, 404, err)
			return
		}
		reply(w, map[string]any{"saved": v, "history": history})
	})
	mux.HandleFunc("POST /api/projects/save", func(w http.ResponseWriter, r *http.Request) {
		var v Saved
		if !read(w, r, &v) {
			return
		}
		v, err := s.Store.Save(v)
		var c conflict
		if errors.As(err, &c) {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(409)
			json.NewEncoder(w).Encode(map[string]any{"error": err.Error(), "latest": c.latest})
			return
		}
		if err != nil {
			problem(w, 400, err)
			return
		}
		reply(w, v)
	})
	mux.HandleFunc("POST /api/projects/remove", func(w http.ResponseWriter, r *http.Request) {
		var q struct {
			ID string `json:"id"`
		}
		if !read(w, r, &q) {
			return
		}
		if err := s.Store.Remove(q.ID); err != nil {
			problem(w, 400, err)
			return
		}
		reply(w, true)
	})
}
