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

	"github.com/JonathanHuettmann/hoplab/parts"
	"github.com/JonathanHuettmann/hoplab/rockets"
)

// Store keeps the projects of a team. Every project is a folder with one file per version, so nothing gets lost when
// two people work on the same rocket.
type Store struct {
	Dir string
	mu  sync.Mutex
	n   int // counts changes, so that open pages notice them
}

// Live is the state a project is in right now. Everybody who has it open works on it, and every change is kept at once.
type Live struct {
	ID      string          `json:"id"`
	N       int             `json:"n"`
	By      string          `json:"by"`
	Time    time.Time       `json:"time"`
	Project json.RawMessage `json:"project"`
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

func (s *Store) live(id string) (Live, error) {
	var l Live
	b, err := os.ReadFile(filepath.Join(s.Dir, id, "live.json"))
	if err == nil && json.Unmarshal(b, &l) == nil && len(l.Project) > 0 {
		l.ID = id
		return l, nil
	}
	// Saved by an older HopLab: go on from the last version
	all := s.versions(id)
	if len(all) == 0 {
		return l, errNoProject
	}
	v, err := s.read(id, all[len(all)-1])
	return Live{ID: id, N: 1, By: v.By, Time: v.Time, Project: v.Project}, err
}

// Live returns the current state of a project.
func (s *Store) Live(id string) (Live, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !projectID.MatchString(id) {
		return Live{}, errNoProject
	}
	return s.live(id)
}

// valid checks a project before it is stored.
func valid(raw json.RawMessage) (Project, error) {
	var p Project
	if err := json.Unmarshal(raw, &p); err != nil || p.Rocket.Motor == "" {
		return p, errors.New("this is not a HopLab project")
	}
	return p, nil
}

// Create starts a project.
func (s *Store) Create(project json.RawMessage, by string) (Live, error) {
	if _, err := valid(project); err != nil {
		return Live{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if list, _ := os.ReadDir(s.Dir); len(list) >= maxProjects {
		return Live{}, errors.New("there are too many projects, remove some first")
	}
	b := make([]byte, 6)
	rand.Read(b)
	return s.keep(Live{ID: hex.EncodeToString(b), N: 1, By: by, Project: project})
}

// Change replaces the current state of a project.
func (s *Store) Change(l Live) (Live, error) {
	if _, err := valid(l.Project); err != nil {
		return l, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, err := os.Stat(filepath.Join(s.Dir, l.ID)); err != nil || !projectID.MatchString(l.ID) {
		return l, errNoProject // removed in the meantime
	}
	return s.keep(l)
}

func (s *Store) keep(l Live) (Live, error) {
	l.By, l.Time = clean(l.By, 40), time.Now().UTC().Truncate(time.Second)
	b, err := json.Marshal(l)
	if err != nil {
		return l, err
	}
	dir := filepath.Join(s.Dir, l.ID)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return l, err
	}
	tmp := filepath.Join(dir, "live.new")
	if err := writeSynced(tmp, b); err != nil {
		return l, err
	}
	s.n++
	return l, os.Rename(tmp, filepath.Join(dir, "live.json"))
}

// List returns every project without its content, the most recent first. Rev is the number of its last version, 0 without one.
func (s *Store) List() []Saved {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := []Saved{}
	list, _ := os.ReadDir(s.Dir)
	for _, e := range list {
		if !projectID.MatchString(e.Name()) {
			continue
		}
		l, err := s.live(e.Name())
		p, bad := valid(l.Project)
		if err != nil || bad != nil {
			continue
		}
		v := Saved{ID: l.ID, Name: clean(p.Name, 60), By: l.By, Time: l.Time}
		if r := s.versions(l.ID); len(r) > 0 {
			v.Rev = r[len(r)-1]
		}
		out = append(out, v)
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
		return Saved{}, history, errNoProject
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
	p, err := valid(v.Project)
	if err != nil {
		return v, err
	}
	v.Name, v.By, v.Time = clean(p.Name, 60), clean(v.By, 40), time.Now().UTC().Truncate(time.Second)
	if v.Name == "" {
		return v, errors.New("the project needs a name")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	known := v.ID != ""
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
	if _, err := os.Stat(filepath.Join(s.Dir, v.ID)); last == 0 && (v.Rev != 0 || err != nil && known) {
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
	if !projectID.MatchString(id) {
		return errNoProject
	}
	if _, err := s.live(id); err != nil {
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
	mux.HandleFunc("GET /api/rockets", func(w http.ResponseWriter, r *http.Request) {
		list, err := rockets.All()
		if err != nil {
			problem(w, 500, err)
			return
		}
		type entry struct {
			rockets.Rocket
			Apogee float64 `json:"apogee"` // m, calculated
			Mass   float64 `json:"mass"`   // g
			Motor  string  `json:"motor"`
			Issues int     `json:"issues"` // things to watch out for
		}
		out := []entry{}
		for _, x := range list {
			p := parse(x.Project)
			rep, _ := p.plan(false)
			e := entry{Rocket: x, Apogee: rep.Apogee, Mass: rep.Mass}
			for _, i := range rep.Issues {
				if i.Level == "warning" {
					e.Issues++
				}
			}
			all, _ := parts.Load(parts.Dir())
			if m := parts.Find(all, parts.SolidMotor, p.Rocket.Motor); m != nil {
				e.Motor = m.Name.EN
				if n := p.Rocket.Count * max(1, p.Rocket.Stages); n > 1 {
					e.Motor = fmt.Sprintf("%d x %s", n, e.Motor)
				}
			}
			if rep.Engine != nil {
				e.Motor = "hybrid"
			}
			out = append(out, e)
		}
		reply(w, out)
	})
	// Keeps the project as it is now as a version
	mux.HandleFunc("POST /api/projects/save", func(w http.ResponseWriter, r *http.Request) {
		d := s.desk(r)
		s.mu.Lock()
		x, by := d.space, d.name
		var project json.RawMessage
		if x != nil {
			project = x.project
		}
		s.mu.Unlock()
		if x == nil {
			problem(w, 409, errNoSpace)
			return
		}
		v := Saved{ID: x.id, By: by, Project: project}
		if _, history, err := s.Store.Get(x.id, 0); err == nil {
			v.Rev = history[0].Rev
		}
		v, err := s.Store.Save(v)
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
		d := s.desk(r)
		s.mu.Lock()
		x := s.spaces[q.ID]
		used := x != nil && (x.session != nil && x.session.kind == "real" || slices.ContainsFunc(s.people(x, d), func(p person) bool { return !p.You }))
		s.mu.Unlock()
		if used {
			problem(w, 409, errors.New("somebody is working on this project"))
			return
		}
		if err := s.Store.Remove(q.ID); err != nil {
			problem(w, 400, err)
			return
		}
		s.mu.Lock()
		delete(s.spaces, q.ID)
		for _, o := range s.desks {
			if o.space == x {
				o.space = nil
			}
		}
		s.mu.Unlock()
		reply(w, true)
	})
}
