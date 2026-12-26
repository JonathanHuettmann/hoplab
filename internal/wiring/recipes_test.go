// SPDX-License-Identifier: GPL-3.0-or-later

package wiring

import (
	"fmt"
	"math"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"testing"
)

// The example beside every function gives what it says there.
func TestFunctionExamples(t *testing.T) {
	exe := lua(t)
	var b strings.Builder
	b.WriteString(helpers)
	for _, f := range Functions {
		l, err := Formula(f.Example, f.gives, known)
		if err != nil || !strings.Contains(f.Example, f.Name+"(") {
			t.Fatalf("%s: %v", f.Example, err)
		}
		fmt.Fprintf(&b, "print(%s)\n", l)
	}
	file := t.TempDir() + "/f.lua"
	os.WriteFile(file, []byte(b.String()), 0o644)
	out, err := exec.Command(exe, file).CombinedOutput()
	if err != nil {
		t.Fatal(err, string(out))
	}
	for i, got := range strings.Fields(string(out)) {
		f := Functions[i]
		x, e1 := strconv.ParseFloat(got, 64)
		y, e2 := strconv.ParseFloat(f.Gives, 64)
		if f.Gives != "" && got != f.Gives && (e1 != nil || e2 != nil || math.Abs(x-y) > 1e-9) {
			t.Errorf("%s gives %s, not %s", f.Example, got, f.Gives)
		}
	}
}

// The recipes run in a flight up to 40 m and report what they promise, in both languages.
func TestRecipes(t *testing.T) {
	want := map[string]string{"keep": "Top 39.5 m", "highest": "At most 10 m/s", "third": "Number 6", "smooth": "1 g on average", "hit": "Knock 1 g", "since": "10 m below the top", "spare": "m above the ground"}
	for _, r := range Recipes {
		for _, x := range []string{r.XML.EN, r.XML.DE} {
			b, bad := ReadBlueprint([]byte(x))
			if len(bad) > 0 {
				t.Fatal(r.ID, bad)
			}
			out := play(t, b.Graph)
			if n := strings.Count(out, "text"); n < 1 || n > 20 {
				t.Errorf("%s: %d messages\n%s", r.ID, n, out)
			}
			if x == r.XML.EN && (want[r.ID] == "" || !strings.Contains(out, want[r.ID])) {
				t.Errorf("%s:\n%s", r.ID, out)
			}
			if r.ID == "third" && strings.Contains(out, "4") {
				t.Errorf("not only every third:\n%s", out)
			}
		}
	}
}
