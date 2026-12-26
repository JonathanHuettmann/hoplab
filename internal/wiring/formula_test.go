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

func known(n string) (string, bool) {
	v, ok := map[string]string{"height": "12.5", "speed": "(-3.0)", "m1.temp": "21.25", "gone": "NONE"}[n]
	return v, ok
}

// lua finds an interpreter, texlua is one as well.
func lua(t *testing.T) string {
	for _, n := range []string{"lua5.3", "lua5.4", "texlua", "lua"} {
		if p, err := exec.LookPath(n); err == nil {
			return p
		}
	}
	t.Skip("no Lua on this computer")
	return ""
}

func TestFormulaValues(t *testing.T) {
	exe := lua(t)
	nan := math.NaN()
	want := map[string]float64{
		"1 + 2 * 3": 7, "(1 + 2) * 3": 9, "-2 ^ 2": -4, "2 ^ 3 ^ 2": 512, "10 - 4 - 3": 3, "7 % 4": 3, "-height": -12.5, "2 * -3": -6, "1.5e": nan,
		"abs(speed)": 3, "round(2.345; 2)": 2.35, "round(2.5)": 3, "floor(-1.2)": -2, "ceil(1.2)": 2, "trunc(-1.9)": -1,
		"min(3; 1; gone)": 1, "max(height, speed)": 12.5, "average(1; 2; gone; 6)": 3, "sum(1;2;3)": 6, "median(5; 1; 3)": 3, "median(1;2;3;4)": 2.5,
		"sqrt(16)": 4, "pow(2; 10)": 1024, "ln(exp(2))": 2, "log10(1000)": 3, "sin(30)": .5, "cos(60)": .5, "tan(45)": 1, "atan2(1; 1)": 45,
		"clamp(12; 0; 10)": 10, "scale(5; 0; 10; 1000; 2000)": 1500, "if(height > 10; 1; 2)": 1, "if(not (height > 10); 1; 2)": 2, "ifempty(gone; 9)": 9, "ifempty(4; 9)": 4,
		"if(exists(gone); 1; 0)": 0, "if(between(height; 10; 13) and speed < 0; 1; 0)": 1, "if(1 = 1 or 1 != 1; 1; 0)": 1, "m1.temp-speed": 24.25,
		"if(gone > 1 or gone < 1 or gone = 1 or gone != 1; 1; 0)": 0, "5 % 0 + 1": nan, "gone + 1": nan, "sqrt(-1)": nan, "ln(0)": nan, "round(gone)": nan, "min(gone)": nan, "average(gone)": nan, "ROUND(PI; 2)": 3.14,
	}
	delete(want, "1.5e")
	var b strings.Builder
	b.WriteString(helpers)
	var names []string
	for f := range want {
		l, err := Formula(f, number, known)
		if err != nil {
			t.Errorf("%s: %v", f, err)
			continue
		}
		names = append(names, f)
		fmt.Fprintf(&b, "print(%s)\n", l)
	}
	file := t.TempDir() + "/f.lua"
	os.WriteFile(file, []byte(b.String()), 0o644)
	out, err := exec.Command(exe, file).CombinedOutput()
	if err != nil {
		t.Fatal(err, string(out))
	}
	for i, line := range strings.Fields(string(out)) {
		got, err := strconv.ParseFloat(strings.TrimPrefix(line, "-nan"), 64)
		if strings.Contains(line, "nan") {
			got, err = math.NaN(), nil
		}
		if w := want[names[i]]; err != nil || math.Abs(got-w) > 1e-9 || math.IsNaN(got) != math.IsNaN(w) {
			t.Errorf("%s = %s, want %g", names[i], line, w)
		}
	}
}

func TestFormulaErrors(t *testing.T) {
	for f, want := range map[string]string{
		"": "empty", "1 +": "end", "1 2": "operator", "(1": "bracket", "min(1": "bracket", "height > 1": "a number is needed", "os.exit()": "Unknown function", "os": "Unknown value", "x.y": "Unknown value",
		"round()": "Wrong number", "round(1;2;3)": "Wrong number", "1 < 2 < 3": "chained", "not 1": "condition", "1 and 2": "condition", "if(1; 2; 3)": "condition", "\"a\"": "character", "1.2.3": "Not a number", "2x": "Not a number",
		"a[1]": "character", "1;2": "operator", "ü": "character", "1 .. 2": "character", "9999999999999": "too large", ")": "missing", "* 2": "missing", "height speed": "operator",
		strings.Repeat("(", 60) + "1" + strings.Repeat(")", 60): "nested", strings.Repeat("-", 100) + "1": "nested", strings.Repeat("1+", 150) + "1": "longer",
	} {
		if l, err := Formula(f, number, known); err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("%q: %v (%s)", f, err, l)
		}
	}
	if _, err := Formula("height > 10", truth, known); err != nil {
		t.Error(err)
	}
	if _, err := Formula("height", truth, known); err == nil {
		t.Error("a number is no condition")
	}
}

func FuzzFormula(f *testing.F) {
	for _, s := range []string{"1 + 2", "if(height > 10; 1; 2)", "min(1,2)", "os.exit()", "]]--", "\\"} {
		f.Add(s)
	}
	f.Fuzz(func(t *testing.T, s string) {
		l, err := Formula(s, number, known)
		if err == nil && strings.ContainsAny(l, "{}\\'#:~\n;") { // nothing but numbers, operators and our own functions
			t.Errorf("%q became %q", s, l)
		}
	})
}
