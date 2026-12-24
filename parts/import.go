// SPDX-License-Identifier: GPL-3.0-or-later

package parts

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing/fstest"
)

// MaxImport is the largest file to import.
const MaxImport = 30 << 20

// Files a part may contain. Nothing here is ever executed.
var allowed = []string{".json", ".eng", ".stl", ".step", ".stp", ".3mf", ".glb", ".pdf", ".md", ".txt", ".csv", ".png", ".jpg", ".jpeg", ".svg"}

// Import reads a .zip with one or more parts, a RASP .eng file or a single part.json and stores the parts in dir.
// Either all parts are stored or none.
func Import(dir, name string, data []byte) ([]Part, error) {
	if dir == "" {
		return nil, errors.New("this computer has no folder for settings")
	}
	if len(data) > MaxImport {
		return nil, errors.New("the file is larger than 30 MB")
	}
	var files fstest.MapFS
	var err error
	switch strings.ToLower(path.Ext(name)) {
	case ".zip":
		files, err = unzip(data)
	case ".eng":
		files, err = fromEng(data)
	case ".json":
		files = fstest.MapFS{"part/part.json": {Data: data}}
	default:
		err = errors.New("choose a .zip, .eng or part.json file")
	}
	if err != nil {
		return nil, err
	}
	var list []Part
	var folders []string
	for n := range files {
		if path.Base(n) == "part.json" {
			folders = append(folders, path.Dir(n))
		}
	}
	slices.Sort(folders)
	if len(folders) == 0 {
		return nil, errors.New("no part.json found")
	}
	builtins, _ := Load("")
	for _, f := range folders {
		p, err := Read(files, f)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", f, err)
		}
		same := func(o Part) bool { return o.ID == p.ID }
		if slices.ContainsFunc(builtins, same) || slices.ContainsFunc(list, same) {
			return nil, fmt.Errorf("id %q is already in use", p.ID)
		}
		p.Own = true
		list = append(list, p)
	}
	for i, p := range list {
		if err := store(dir, p.ID, files, folders[i], folders); err != nil {
			return nil, err
		}
	}
	return list, nil
}

// store writes a part next to its place first, so a failure leaves the old version untouched.
func store(dir, id string, files fstest.MapFS, folder string, folders []string) error {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	tmp, err := os.MkdirTemp(dir, ".import-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(tmp)
	if err := os.Chmod(tmp, 0o755); err != nil {
		return err
	}
	for n, f := range files {
		rel := n
		if folder != "." {
			var in bool
			if rel, in = strings.CutPrefix(n, folder+"/"); !in {
				continue
			}
		}
		// Files of a part inside this folder belong to that part
		if slices.ContainsFunc(folders, func(o string) bool {
			return o != folder && (folder == "." || strings.HasPrefix(o, folder+"/")) && strings.HasPrefix(n, o+"/")
		}) {
			continue
		}
		to := filepath.Join(tmp, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(to), 0o755); err != nil {
			return err
		}
		if err := os.WriteFile(to, f.Data, 0o644); err != nil {
			return err
		}
	}
	to := filepath.Join(dir, id)
	if err := os.RemoveAll(to); err != nil {
		return err
	}
	return os.Rename(tmp, to)
}

// Remove deletes an imported part.
func Remove(dir, id string) error {
	if dir == "" || !okID.MatchString(id) {
		return errors.New("unknown part")
	}
	to := filepath.Join(dir, id)
	if _, err := os.Stat(filepath.Join(to, "part.json")); err != nil {
		return errors.New("unknown part")
	}
	return os.RemoveAll(to)
}

func unzip(data []byte) (fstest.MapFS, error) {
	z, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return nil, errors.New("this is not a readable zip file")
	}
	files, total := fstest.MapFS{}, int64(0)
	for _, f := range z.File {
		n := strings.ReplaceAll(f.Name, `\`, "/")
		base := path.Base(n)
		if f.FileInfo().IsDir() || strings.HasPrefix(n, "__MACOSX/") || strings.HasPrefix(base, ".") {
			continue
		}
		for _, s := range strings.Split(n, "/") {
			if !okFile.MatchString(s) {
				return nil, fmt.Errorf("file name %q is not allowed", f.Name)
			}
		}
		if ext := strings.ToLower(path.Ext(n)); !f.Mode().IsRegular() || base != "LICENSE" && !slices.Contains(allowed, ext) {
			return nil, fmt.Errorf("%s: this kind of file does not belong in a part", n)
		}
		if len(files) >= 500 {
			return nil, errors.New("too many files")
		}
		r, err := f.Open()
		if err != nil {
			return nil, err
		}
		d, err := io.ReadAll(io.LimitReader(r, 4*MaxImport-total+1))
		r.Close()
		if err != nil {
			return nil, err
		}
		if total += int64(len(d)); total > 4*MaxImport {
			return nil, errors.New("the unpacked files are too large")
		}
		files[n] = &fstest.MapFile{Data: d, Mode: 0o644}
	}
	return files, nil
}

var noID = regexp.MustCompile(`[^a-z0-9]+`)

func fromEng(data []byte) (fstest.MapFS, error) {
	list, err := ParseEng(data)
	if err != nil {
		return nil, err
	}
	if len(list) > 1 {
		return nil, fmt.Errorf("the file contains %d motors, import one at a time", len(list))
	}
	id := strings.Trim(noID.ReplaceAllString(strings.ToLower(list[0].Name), "-"), "-")
	if id == "" || id[0] < 'a' || id[0] > 'z' {
		id = "motor-" + id
	}
	id = strings.Trim(id[:min(len(id), 40)], "-")
	d, err := json.MarshalIndent(map[string]string{"format": Format, "kind": SolidMotor, "id": id, "version": "1", "name": list[0].Name, "curve": "motor.eng"}, "", "  ")
	return fstest.MapFS{"motor/part.json": {Data: d}, "motor/motor.eng": {Data: data}}, err
}
