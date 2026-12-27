// SPDX-License-Identifier: GPL-3.0-or-later

package wiring

import (
	"fmt"
	"math"
	"slices"
	"strconv"
	"strings"

	"github.com/JonathanHuettmann/hoplab/internal/rocket"
)

// Formulas calculate with values, for example
//
//	round(height * 3.281; 1)
//	speed < -5 and height < 100
//	if(exists(m1.temp); m1.temp; 20)
//
// They are read into a tree and written again as Lua from known pieces, so nothing a user types reaches the rocket as code.
// A value that is missing is "empty": calculations with it are empty, comparisons with it are false.

const (
	maxFormula = 200
	maxDepth   = 24
)

type kind int

const (
	number kind = iota
	truth
)

func (k kind) text() rocket.Text {
	if k == truth {
		return rocket.Text{DE: "eine Bedingung", EN: "a condition"}
	}
	return rocket.Text{DE: "eine Zahl", EN: "a number"}
}

// MathFunction is offered in every formula.
type MathFunction struct {
	Name    string      `json:"name"`
	Use     string      `json:"use"`
	Example string      `json:"example"`
	Gives   string      `json:"gives"` // result of the example, empty if it differs every time
	About   rocket.Text `json:"about"`

	args  []kind // of the first arguments
	min   int
	max   int
	gives kind
}

const many = 12

var n1, n2, n3 = []kind{number}, []kind{number, number}, []kind{number, number, number}

// Functions are named like those of spreadsheets and Make.
var Functions = []MathFunction{
	{"abs", "abs(x)", "abs(-3)", "3", rocket.Text{DE: "Betrag, ohne Vorzeichen", EN: "without the sign"}, n1, 1, 1, number},
	{"round", "round(x; digits)", "round(12.345; 1)", "12.3", rocket.Text{DE: "gerundet, ohne zweite Angabe auf ganze Zahlen", EN: "rounded, to whole numbers without a second value"}, n2, 1, 2, number},
	{"floor", "floor(x)", "floor(-1.2)", "-2", rocket.Text{DE: "abgerundet", EN: "rounded down"}, n1, 1, 1, number},
	{"ceil", "ceil(x)", "ceil(1.2)", "2", rocket.Text{DE: "aufgerundet", EN: "rounded up"}, n1, 1, 1, number},
	{"trunc", "trunc(x)", "trunc(-1.9)", "-1", rocket.Text{DE: "Nachkommastellen abgeschnitten", EN: "decimals cut off"}, n1, 1, 1, number},
	{"min", "min(a; b; ...)", "min(4; 2; 9)", "2", rocket.Text{DE: "der kleinste Wert, leere zählen nicht", EN: "the smallest, empty ones do not count"}, nil, 1, many, number},
	{"max", "max(a; b; ...)", "max(4; 2; 9)", "9", rocket.Text{DE: "der größte Wert, leere zählen nicht", EN: "the largest, empty ones do not count"}, nil, 1, many, number},
	{"average", "average(a; b; ...)", "average(1; 2; 6)", "3", rocket.Text{DE: "Mittelwert, leere zählen nicht", EN: "mean, empty ones do not count"}, nil, 1, many, number},
	{"sum", "sum(a; b; ...)", "sum(1; 2; 6)", "9", rocket.Text{DE: "Summe, leere zählen nicht", EN: "sum, empty ones do not count"}, nil, 1, many, number},
	{"median", "median(a; b; ...)", "median(1; 2; 6)", "2", rocket.Text{DE: "der mittlere Wert", EN: "the middle value"}, nil, 1, many, number},
	{"sqrt", "sqrt(x)", "sqrt(16)", "4", rocket.Text{DE: "Wurzel", EN: "square root"}, n1, 1, 1, number},
	{"pow", "pow(x; y)", "pow(2; 10)", "1024", rocket.Text{DE: "x hoch y, auch x ^ y", EN: "x to the power of y, also x ^ y"}, n2, 2, 2, number},
	{"exp", "exp(x)", "round(exp(1); 3)", "2.718", rocket.Text{DE: "e hoch x", EN: "e to the power of x"}, n1, 1, 1, number},
	{"ln", "ln(x)", "round(ln(10); 3)", "2.303", rocket.Text{DE: "natürlicher Logarithmus", EN: "natural logarithm"}, n1, 1, 1, number},
	{"log10", "log10(x)", "log10(1000)", "3", rocket.Text{DE: "Zehnerlogarithmus", EN: "logarithm to base 10"}, n1, 1, 1, number},
	{"sin", "sin(x)", "sin(30)", "0.5", rocket.Text{DE: "Sinus, x in Grad", EN: "sine, x in degrees"}, n1, 1, 1, number},
	{"cos", "cos(x)", "cos(60)", "0.5", rocket.Text{DE: "Kosinus, x in Grad", EN: "cosine, x in degrees"}, n1, 1, 1, number},
	{"tan", "tan(x)", "tan(45)", "1", rocket.Text{DE: "Tangens, x in Grad", EN: "tangent, x in degrees"}, n1, 1, 1, number},
	{"atan2", "atan2(y; x)", "atan2(1; 1)", "45", rocket.Text{DE: "Winkel in Grad", EN: "angle in degrees"}, n2, 2, 2, number},
	{"clamp", "clamp(x; low; high)", "clamp(130; 0; 100)", "100", rocket.Text{DE: "auf einen Bereich begrenzt", EN: "kept within a range"}, n3, 3, 3, number},
	{"scale", "scale(x; a; b; c; d)", "scale(5; 0; 10; 0; 100)", "50", rocket.Text{DE: "rechnet den Bereich a bis b auf c bis d um", EN: "converts the range a to b into c to d"}, []kind{number, number, number, number, number}, 5, 5, number},
	{"random", "random(a; b)", "random(1; 6)", "", rocket.Text{DE: "Zufallszahl zwischen a und b", EN: "random number between a and b"}, n2, 2, 2, number},
	{"if", "if(condition; a; b)", "if(3 > 2; 10; 20)", "10", rocket.Text{DE: "a, wenn die Bedingung stimmt, sonst b", EN: "a if the condition is true, otherwise b"}, []kind{truth, number, number}, 3, 3, number},
	{"ifempty", "ifempty(x; y)", "ifempty(5; 0)", "5", rocket.Text{DE: "x, oder y, wenn x leer ist", EN: "x, or y if x is empty"}, n2, 2, 2, number},
	{"exists", "exists(x)", "exists(5)", "true", rocket.Text{DE: "stimmt, wenn ein Wert da ist", EN: "true if there is a value"}, n1, 1, 1, truth},
	{"between", "between(x; a; b)", "between(5; 1; 10)", "true", rocket.Text{DE: "stimmt von a bis b", EN: "true from a to b"}, n3, 3, 3, truth},
}

// helpers are the Lua side of the functions. All of them return numbers with decimals, so that nothing stops the program.
const helpers = `local NONE = 0/0
local F = {}
local function each(...)
  local out = {}
  for _, x in ipairs({...}) do if x == x then out[#out + 1] = x end end
  return out
end
local function some(l, f) if #l == 0 then return NONE end local r = l[1]; for i = 2, #l do r = f(r, l[i]) end return r + 0.0 end
function F.abs(x) return x < 0 and -x or x end
function F.round(x, d) local p = 10.0 ^ (d or 0); return math.floor(x * p + 0.5) / p end
function F.floor(x) return math.floor(x) + 0.0 end
function F.ceil(x) return math.ceil(x) + 0.0 end
function F.trunc(x) return (x < 0 and math.ceil(x) or math.floor(x)) + 0.0 end
function F.min(...) return some(each(...), math.min) end
function F.max(...) return some(each(...), math.max) end
function F.sum(...) return some(each(...), function(a, b) return a + b end) end
function F.average(...) local l = each(...); return F.sum(...) / #l end
function F.median(...) local l = each(...); if #l == 0 then return NONE end table.sort(l); local m = math.floor(#l / 2); return #l % 2 == 1 and l[m + 1] or (l[m] + l[m + 1]) / 2 end
function F.sqrt(x) return x ^ 0.5 end
function F.pow(x, y) return x ^ y end
function F.exp(x) return math.exp(x) end
function F.ln(x) return x > 0 and math.log(x) or NONE end
function F.log10(x) return x > 0 and math.log(x, 10) or NONE end
function F.sin(x) return math.sin(math.rad(x)) end
function F.cos(x) return math.cos(math.rad(x)) end
function F.tan(x) return math.tan(math.rad(x)) end
function F.atan2(y, x) return math.deg(math.atan(y, x)) end
function F.clamp(x, a, b) if x < a then return a elseif x > b then return b end return x end
function F.scale(x, a, b, c, d) return c + (x - a) * (d - c) / (b - a) end
function F.random(a, b) return a + (b - a) * math.random() end
F["if"] = function(c, a, b) if c then return a end return b end
function F.ifempty(x, y) if x == x then return x end return y end
function F.exists(x) return x == x end
function F.between(x, a, b) return x >= a and x <= b end
function F.differ(a, b) return a < b or a > b end
`

// formulaError tells what is wrong in words.
type formulaError struct{ rocket.Text }

func (e formulaError) Error() string { return e.EN }
func wrong(de, en string) error      { return formulaError{rocket.Text{DE: de, EN: en}} }

type token struct {
	what byte // n number, w word, o operator, 0 end
	text string
}

func split(s string) ([]token, error) {
	if len(s) > maxFormula {
		return nil, wrong(fmt.Sprintf("Die Formel ist länger als %d Zeichen.", maxFormula), fmt.Sprintf("The formula is longer than %d characters.", maxFormula))
	}
	var out []token
	digit := func(c byte) bool { return c >= '0' && c <= '9' }
	letter := func(c byte) bool { return c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c == '_' }
	for i := 0; i < len(s); {
		c := s[i]
		switch {
		case c == ' ' || c == '\t' || c == '\n' || c == '\r':
			i++
		case digit(c) || c == '.' && i+1 < len(s) && digit(s[i+1]):
			j := i
			for j < len(s) && (digit(s[j]) || s[j] == '.') {
				j++
			}
			if _, err := strconv.ParseFloat(s[i:j], 64); err != nil || j < len(s) && letter(s[j]) {
				return nil, wrong("Keine gültige Zahl: "+s[i:j], "Not a number: "+s[i:j])
			}
			out, i = append(out, token{'n', s[i:j]}), j
		case letter(c):
			j := i
			for j < len(s) && (letter(s[j]) || digit(s[j]) || s[j] == '.' && j+1 < len(s) && letter(s[j+1])) {
				j++
			}
			out, i = append(out, token{'w', s[i:j]}), j
		default:
			n := 1
			if i+1 < len(s) && slices.Contains([]string{"<=", ">=", "!=", "==", "<>"}, s[i:i+2]) {
				n = 2
			}
			if !strings.ContainsAny(s[i:i+1], "+-*/%^()=<>;,") && n == 1 {
				r := []rune(s[i:])[0]
				return nil, wrong(fmt.Sprintf("Das Zeichen %q passt nicht in eine Formel.", r), fmt.Sprintf("The character %q does not belong in a formula.", r))
			}
			out, i = append(out, token{'o', s[i : i+n]}), i+n
		}
	}
	return append(out, token{}), nil
}

type reader struct {
	t     []token
	i     int
	depth int
	value func(name string) (lua string, ok bool)
}

func (r *reader) now() token { return r.t[r.i] }
func (r *reader) take(texts ...string) (string, bool) {
	if t := r.now(); t.what != 0 && t.what != 'n' && slices.Contains(texts, strings.ToLower(t.text)) {
		r.i++
		return strings.ToLower(t.text), true
	}
	return "", false
}

// Formula translates a formula into Lua. value knows the names of values and variables.
func Formula(s string, want kind, value func(name string) (lua string, ok bool)) (string, error) {
	t, err := split(s)
	if err != nil {
		return "", err
	}
	if len(t) == 1 {
		return "", wrong("Eine Formel ist leer.", "A formula is empty.")
	}
	r := &reader{t: t, value: value}
	lua, k, err := r.or()
	if err != nil {
		return "", err
	}
	if x := r.now(); x.what != 0 {
		return "", wrong("Hier fehlt ein Rechenzeichen, vor "+x.text, "An operator is missing before "+x.text)
	}
	return lua, need(k, want, s)
}

func need(got, want kind, where string) error {
	if got == want {
		return nil
	}
	a, b := want.text(), got.text()
	return wrong(fmt.Sprintf("%q ergibt %s, gebraucht wird %s.", where, b.DE, a.DE), fmt.Sprintf("%q gives %s, but %s is needed.", where, b.EN, a.EN))
}

func (r *reader) chain(next func() (string, kind, error), word string) (string, kind, error) {
	a, k, err := next()
	for err == nil {
		if _, ok := r.take(word); !ok {
			break
		}
		if err = need(k, truth, word); err != nil {
			break
		}
		var b string
		if b, k, err = next(); err == nil {
			err = need(k, truth, word)
		}
		a = "(" + a + " " + word + " " + b + ")"
	}
	return a, k, err
}
func (r *reader) or() (string, kind, error) {
	if r.depth++; r.depth > maxDepth {
		return "", number, wrong("Die Formel ist zu tief verschachtelt.", "The formula is nested too deeply.")
	}
	defer func() { r.depth-- }()
	return r.chain(func() (string, kind, error) { return r.chain(r.not, "and") }, "or")
}
func (r *reader) not() (string, kind, error) {
	if _, ok := r.take("not"); ok {
		if r.depth++; r.depth > maxDepth {
			return "", number, wrong("Die Formel ist zu tief verschachtelt.", "The formula is nested too deeply.")
		}
		defer func() { r.depth-- }()
		a, k, err := r.not()
		if err == nil {
			err = need(k, truth, "not")
		}
		return "(not " + a + ")", truth, err
	}
	return r.compare()
}
func (r *reader) compare() (string, kind, error) {
	a, k, err := r.plus()
	if err != nil {
		return "", k, err
	}
	op, ok := r.take("<", ">", "<=", ">=", "=", "==", "!=", "<>")
	if !ok {
		return a, k, nil
	}
	b, k2, err := r.plus()
	if err == nil {
		err = need(k, number, op)
	}
	if err == nil {
		err = need(k2, number, op)
	}
	if err == nil {
		if _, again := r.take("<", ">", "<=", ">=", "=", "==", "!=", "<>"); again {
			err = wrong("Vergleiche lassen sich nicht aneinanderhängen. Nimm between(x; a; b).", "Comparisons cannot be chained. Use between(x; a; b).")
		}
	}
	switch op {
	case "=", "==":
		return "(" + a + " == " + b + ")", truth, err
	case "!=", "<>":
		return "F.differ(" + a + ", " + b + ")", truth, err
	}
	return "(" + a + " " + op + " " + b + ")", truth, err
}
func (r *reader) binary(next func() (string, kind, error), ops ...string) (string, kind, error) {
	a, k, err := next()
	for err == nil {
		op, ok := r.take(ops...)
		if !ok {
			break
		}
		if err = need(k, number, op); err != nil {
			break
		}
		var b string
		if b, k, err = next(); err == nil {
			err = need(k, number, op)
		}
		a = "(" + a + " " + op + " " + b + ")"
	}
	return a, k, err
}
func (r *reader) plus() (string, kind, error) {
	return r.binary(func() (string, kind, error) { return r.binary(r.minus, "*", "/", "%") }, "+", "-")
}
func (r *reader) minus() (string, kind, error) {
	if op, ok := r.take("-", "+"); ok {
		if r.depth++; r.depth > maxDepth {
			return "", number, wrong("Die Formel ist zu tief verschachtelt.", "The formula is nested too deeply.")
		}
		defer func() { r.depth-- }()
		a, k, err := r.minus()
		if err == nil {
			err = need(k, number, op)
		}
		if op == "+" {
			return a, k, err
		}
		return "(-" + a + ")", number, err
	}
	a, k, err := r.single()
	if err != nil {
		return "", k, err
	}
	if _, ok := r.take("^"); ok {
		b, k2, err := r.minus()
		if err == nil {
			err = need(k, number, "^")
		}
		if err == nil {
			err = need(k2, number, "^")
		}
		return "(" + a + " ^ " + b + ")", number, err
	}
	return a, k, nil
}

func decimal(v float64) string {
	s := strconv.FormatFloat(v, 'f', -1, 64)
	if !strings.Contains(s, ".") {
		s += ".0" // whole numbers of Lua stop the program when divided by zero
	}
	return s
}

func (r *reader) single() (string, kind, error) {
	t := r.now()
	switch {
	case t.what == 0:
		return "", number, wrong("Am Ende der Formel fehlt etwas.", "Something is missing at the end of the formula.")
	case t.what == 'n':
		r.i++
		v, _ := strconv.ParseFloat(t.text, 64)
		if math.Abs(v) > 1e12 {
			return "", number, wrong("Zu große Zahl: "+t.text, "Number too large: "+t.text)
		}
		return decimal(v), number, nil
	case t.text == "(":
		r.i++
		a, k, err := r.or()
		if err != nil {
			return "", k, err
		}
		if _, ok := r.take(")"); !ok {
			return "", k, wrong("Eine Klammer wird nicht geschlossen.", "A bracket is not closed.")
		}
		return "(" + a + ")", k, nil
	case t.what == 'w':
		r.i++
		if _, call := r.take("("); call {
			return r.call(t.text)
		}
		if strings.EqualFold(t.text, "pi") {
			return "math.pi", number, nil
		}
		if lua, ok := r.value(t.text); ok {
			return lua, number, nil
		}
		return "", number, wrong("Unbekannter Wert: "+t.text, "Unknown value: "+t.text)
	}
	return "", number, wrong("Hier fehlt ein Wert, vor "+t.text, "A value is missing before "+t.text)
}

func (r *reader) call(name string) (string, kind, error) {
	i := slices.IndexFunc(Functions, func(f MathFunction) bool { return strings.EqualFold(f.Name, name) })
	if i < 0 {
		return "", number, wrong("Unbekannte Funktion: "+name, "Unknown function: "+name)
	}
	f := Functions[i]
	var args []string
	if _, done := r.take(")"); !done {
		for {
			a, k, err := r.or()
			if err != nil {
				return "", number, err
			}
			want := number
			if len(args) < len(f.args) {
				want = f.args[len(args)]
			}
			if err := need(k, want, f.Use); err != nil {
				return "", number, err
			}
			args = append(args, a)
			if _, more := r.take(";", ","); more {
				continue
			}
			if _, done := r.take(")"); done {
				break
			}
			return "", number, wrong("Eine Klammer wird nicht geschlossen: "+f.Use, "A bracket is not closed: "+f.Use)
		}
	}
	if len(args) < f.min || len(args) > f.max {
		return "", number, wrong("Falsche Anzahl Werte: "+f.Use, "Wrong number of values: "+f.Use)
	}
	return fmt.Sprintf("F[%q](%s)", f.Name, strings.Join(args, ", ")), f.gives, nil
}
