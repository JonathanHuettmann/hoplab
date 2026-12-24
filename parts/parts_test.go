// SPDX-License-Identifier: GPL-3.0-or-later

package parts

import (
	"archive/zip"
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"
)

const example = `{"format":"hoplab-part/0.1","kind":"payload","id":"my-sensor","version":"1","name":"My sensor","mass":18,"height":16}`

func pack(t *testing.T, files map[string]string) []byte {
	t.Helper()
	var b bytes.Buffer
	z := zip.NewWriter(&b)
	for n, s := range files {
		w, err := z.Create(n)
		if err != nil {
			t.Fatal(err)
		}
		w.Write([]byte(s))
	}
	z.Close()
	return b.Bytes()
}

func TestBuiltin(t *testing.T) {
	list, bad := Load("")
	if len(bad) > 0 || len(list) < 180 {
		t.Fatal(len(list), bad)
	}
	if m, ok := Motor(list, "d9"); !ok || m.Diameter != 18 || m.Propellant != 16.1 {
		t.Errorf("%+v", m)
	}
}

func TestImport(t *testing.T) {
	dir := t.TempDir()
	eng := "; comment\r\nF15 29 114 0-4-6-8 0.06 0.102 Estes\r\n 0.148 7.638\r\n 0.4 25.26\r\n 3.45 0.0\r\n;\r\n"
	list, err := Import(dir, "Estes_F15.eng", []byte(eng))
	if err != nil || len(list) != 1 || list[0].ID != "estes-f15" || list[0].Mass != 102 {
		t.Fatal(list, err)
	}
	big := strings.Replace(example, "My sensor", "Renamed", 1)
	for _, f := range []struct {
		name string
		data []byte
	}{
		{"part.json", []byte(example)},
		{"flat.zip", pack(t, map[string]string{"part.json": strings.Replace(example, `"mass"`, `"model":"case.stl","mass"`, 1), "case.stl": "solid", "LICENSE": "x"})},
		{"two.ZIP", pack(t, map[string]string{"kit/a/part.json": big, "kit/a/docs/notes.md": "x", "kit/b/part.json": strings.Replace(example, "my-sensor", "other", 1), "__MACOSX/x": ""})},
	} {
		if _, err := Import(dir, f.name, f.data); err != nil {
			t.Fatal(f.name, err)
		}
	}
	list, bad := Load(dir)
	own := Find(list, Payload, "my-sensor")
	if len(bad) > 0 || len(list) != len(shipped())+3 || own == nil || own.Name.DE != "Renamed" || !own.Own || own.Model != "" {
		t.Fatal(len(list), bad, own)
	}
	if _, err := os.Stat(filepath.Join(dir, "my-sensor", "docs", "notes.md")); err != nil {
		t.Error(err)
	}
	if _, err := os.Stat(filepath.Join(dir, "my-sensor", "case.stl")); err == nil {
		t.Error("the old version was not replaced")
	}
	if Remove(dir, "my-sensor") != nil || Remove(dir, "my-sensor") == nil || Remove(dir, "../x") == nil {
		t.Error("remove")
	}
}

// Files from strangers must not leave the part folder or replace built-in parts.
func TestRefuse(t *testing.T) {
	dir := t.TempDir()
	for name, f := range map[string]struct {
		file string
		data []byte
	}{
		"escape":        {"a.zip", pack(t, map[string]string{"part.json": example, "../evil.txt": "x"})},
		"absolute":      {"a.zip", pack(t, map[string]string{"part.json": example, "/etc/evil.txt": "x"})},
		"backslash":     {"a.zip", pack(t, map[string]string{"part.json": example, `..\evil.txt`: "x"})},
		"program":       {"a.zip", pack(t, map[string]string{"part.json": example, "run.lua": "x"})},
		"builtin":       {"part.json", []byte(strings.Replace(example, "my-sensor", "camera", 1))},
		"format":        {"part.json", []byte(strings.Replace(example, "0.1", "9", 1))},
		"kind":          {"part.json", []byte(strings.Replace(example, "payload", "warp", 1))},
		"id":            {"part.json", []byte(strings.Replace(example, "my-sensor", "../x", 1))},
		"model outside": {"part.json", []byte(strings.Replace(example, `"mass"`, `"model":"../x.stl","mass"`, 1))},
		"color":         {"part.json", []byte(strings.Replace(example, `"mass"`, `"color":"red;}","mass"`, 1))},
		"signal":        {"part.json", []byte(strings.Replace(example, `"mass"`, `"signals":[{"id":"x\"]"}],"mass"`, 1))},
		"mass":          {"part.json", []byte(strings.Replace(example, `18`, `-1`, 1))},
		"link":          {"part.json", []byte(strings.Replace(example, `"mass"`, `"source":"javascript:alert(1)","mass"`, 1))},
		"half good":     {"a.zip", pack(t, map[string]string{"a/part.json": example, "b/part.json": "{}"})},
		"empty":         {"a.zip", pack(t, nil)},
		"no zip":        {"a.zip", []byte("x")},
		"endless":       {"a.eng", []byte("X 18 70 0 0.01 0.02 Y\n 1 5\n")},
		"backwards":     {"a.eng", []byte("X 18 70 0 0.01 0.02 Y\n 1 5\n 0.5 5\n 2 0\n")},
		"nan":           {"a.eng", []byte("X 18 70 0 0.01 0.02 Y\n NaN 5\n 2 0\n")},
		"no thrust":     {"a.eng", []byte("X 18 70 0 0.01 0.02 Y\n 2 0\n")},
	} {
		if p, err := Import(dir, f.file, f.data); err == nil {
			t.Errorf("%s: accepted %+v", name, p)
		}
	}
	if left, _ := os.ReadDir(dir); len(left) > 0 {
		t.Error("files were left behind", left)
	}
}

func TestKitPartsAreChecked(t *testing.T) {
	const head = `{"format":"hoplab-part/0.1","id":"x","version":"1","name":"X","mass":50,"height":70,`
	for name, tc := range map[string]struct {
		json string
		ok   bool
	}{
		"battery":        {`"kind":"battery","battery":{"cells":4,"capacity":1500,"maxCurrent":100,"width":30,"depth":30}}`, true},
		"no section":     {`"kind":"battery"}`, false},
		"wrong section":  {`"kind":"battery","legs":{"radius":270,"clearance":150,"stiffness":900,"damping":14}}`, false},
		"no current":     {`"kind":"battery","battery":{"cells":4,"capacity":1500,"width":30,"depth":30}}`, false},
		"legs":           {`"kind":"legs","legs":{"radius":270,"clearance":150,"stiffness":900,"damping":14}}`, true},
		"drive":          {`"kind":"propeller-drive","drive":{"diameter":129,"pitch":90,"kv":2450,"tests":[{"cells":4,"rows":[[50,500,16,9],[100,1100,15,30]]}]}}`, true},
		"falling thrust": {`"kind":"propeller-drive","drive":{"diameter":129,"pitch":90,"kv":2450,"tests":[{"cells":4,"rows":[[50,500,16,9],[100,400,15,30]]}]}}`, false},
		"no full power":  {`"kind":"propeller-drive","drive":{"diameter":129,"pitch":90,"kv":2450,"tests":[{"cells":4,"rows":[[50,500,16,9]]}]}}`, false},
		"no tests":       {`"kind":"propeller-drive","drive":{"diameter":129,"pitch":90,"kv":2450}}`, false},
	} {
		_, err := Read(fstest.MapFS{"part.json": {Data: []byte(head + tc.json)}}, ".")
		if (err == nil) != tc.ok {
			t.Errorf("%s: %v", name, err)
		}
	}
}
