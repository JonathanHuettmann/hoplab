// SPDX-License-Identifier: GPL-3.0-or-later

package pilot

import (
	_ "embed"
	"encoding/binary"
	"math"
	"path/filepath"
	"strings"

	lua "github.com/yuin/gopher-lua"
)

//go:embed api.lua
var api string

// program is one onboard script. Like in ArduPilot it returns the function to call next and when, in ms.
type program struct {
	p    *pilot
	l    *lua.LState
	next lua.LValue
	at   float64
	box  []string // commands from the ground that it has not read yet
}

func (p *pilot) start(file string) *program {
	r := &program{p: p, l: lua.NewState(lua.Options{RegistrySize: 4096, RegistryGrowStep: 1024, RegistryMaxSize: 1 << 18}), at: 1}
	r.l.SetGlobal("pilot", r.functions())
	if err := r.l.DoString(api); err != nil {
		panic(err) // our own file
	}
	f, err := r.l.LoadFile(file)
	if err != nil {
		p.say(3, "Lua: "+err.Error())
		return r
	}
	r.next = f
	return r
}

func (r *program) close() { r.l.Close() }

func (r *program) run(now float64) {
	if r.next == nil || now < r.at {
		return
	}
	if err := r.l.CallByParam(lua.P{Fn: r.next, NRet: 2, Protect: true}); err != nil {
		text, _, _ := strings.Cut(err.Error(), "\n")
		r.p.say(3, "Lua: "+text)
		r.next = nil
		return
	}
	f, wait := r.l.Get(-2), r.l.Get(-1)
	r.l.Pop(2)
	if r.next = nil; f.Type() == lua.LTFunction {
		r.next = f
	}
	ms, _ := wait.(lua.LNumber)
	r.at = now + float64(ms)/1000
}

func (r *program) functions() *lua.LTable {
	p := r.p
	numbers := func(l *lua.LState, v ...float64) int {
		for _, x := range v {
			l.Push(lua.LNumber(x))
		}
		return len(v)
	}
	one := func(l *lua.LState, i int) float64 { return float64(l.CheckNumber(i)) }
	return r.l.SetFuncs(r.l.NewTable(), map[string]lua.LGFunction{
		"time":  func(l *lua.LState) int { return numbers(l, p.s.Time) },
		"accel": func(l *lua.LState) int { a := p.s.IMU.Accel; return numbers(l, a[0], a[1], a[2]) },
		"gyro":  func(l *lua.LState) int { return numbers(l, p.gyro[0], p.gyro[1], p.gyro[2]) },
		"velocity": func(l *lua.LState) int {
			if !p.ready() {
				return 0
			}
			return numbers(l, p.s.Velocity[0], p.s.Velocity[1], p.s.Velocity[2])
		},
		"position": func(l *lua.LState) int {
			if !p.ready() {
				return 0
			}
			return numbers(l, p.s.Position[0], p.s.Position[1], -p.height())
		},
		"height": func(l *lua.LState) int { return numbers(l, p.height()) },
		"baro":   func(l *lua.LState) int { return numbers(l, -p.s.Position[2]+p.glitch) },
		"angles": func(l *lua.LState) int { a, b, c := p.angles(); return numbers(l, a, b, c) },
		"source": func(l *lua.LState) int { p.source = l.CheckInt(1); return 0 },
		"mode": func(l *lua.LState) int {
			if l.GetTop() == 0 {
				return numbers(l, float64(p.mode))
			}
			m := l.CheckInt(1)
			if m != p.mode && p.ready() {
				p.mode, p.still = m, 0
			}
			l.Push(lua.LBool(p.mode == m))
			return 1
		},
		"attitude": func(l *lua.LState) int {
			p.direct, p.roll, p.pitch, p.yaw, p.throttle = true, one(l, 1)*math.Pi/180, one(l, 2)*math.Pi/180, one(l, 3)*math.Pi/180, one(l, 4)
			return 0
		},
		"speed": func(l *lua.LState) int {
			if p.direct {
				p.sum = vec{}
				roll, pitch, _ := p.angles()
				p.lean = [2]float64{}
				s, c := math.Sincos(p.yaw)
				p.lean[0], p.lean[1] = -c*pitch*g-s*roll*g, -s*pitch*g+c*roll*g
			}
			p.direct, p.want, p.ff, p.yaw = false, vec{one(l, 1), one(l, 2), one(l, 3)}, vec{one(l, 4), one(l, 5), one(l, 6)}, one(l, 7)*math.Pi/180
			return 0
		},
		"arm": func(l *lua.LState) int {
			if l.GetTop() > 0 {
				if l.CheckBool(1) {
					l.Push(lua.LBool(p.arm()))
					return 1
				}
				p.armed = false
			}
			l.Push(lua.LBool(p.armed))
			return 1
		},
		"ready": func(l *lua.LState) int { l.Push(lua.LBool(p.ready())); return 1 },
		"fix":   func(l *lua.LState) int { l.Push(lua.LBool(p.fix())); return 1 },
		"stop":  func(l *lua.LState) int { p.stop = l.CheckBool(1); return 0 },
		"output": func(l *lua.LState) int {
			f := l.CheckInt(1)
			if l.GetTop() > 1 {
				p.output(f, one(l, 2))
				return 0
			}
			for i := range p.pwm {
				if p.function(i) == f {
					return numbers(l, float64(p.pwm[i]))
				}
			}
			return 0
		},
		"range": func(l *lua.LState) int {
			x := p.s.Range
			if l.CheckInt(1) == 24 {
				if p.s.Switches == nil {
					return 0
				}
				x = *p.s.Switches
			}
			if x < .02 || x > 8 {
				return 0
			}
			return numbers(l, x)
		},
		"battery": func(l *lua.LState) int { return numbers(l, p.s.Battery.Voltage, p.s.Battery.Current, p.used) },
		"param": func(l *lua.LState) int {
			name := l.CheckString(1)
			if l.GetTop() > 1 {
				p.set(name, one(l, 2))
			}
			if v, ok := p.params[name]; ok {
				return numbers(l, v)
			}
			return 0
		},
		"text":  func(l *lua.LState) int { p.say(l.CheckInt(1), l.CheckString(2)); return 0 },
		"value": func(l *lua.LState) int { p.link.value(l.CheckString(1), one(l, 2)); return 0 },
		"path": func(l *lua.LState) int {
			l.Push(lua.LString(filepath.Join(p.dir, filepath.Base(l.CheckString(1)))))
			return 1
		},
		"command": func(l *lua.LState) int {
			if len(r.box) == 0 {
				return 0
			}
			l.Push(lua.LString(r.box[0]))
			r.box = r.box[1:]
			return 1
		},
		"unpack": unpack,
	})
}

// unpack is string.unpack of Lua 5.3 for little-endian floats (f) and unsigned numbers (I and their size).
func unpack(l *lua.LState) int {
	format, s, at := strings.TrimPrefix(l.CheckString(1), "<"), l.CheckString(2), l.OptInt(3, 1)-1
	n := 0
	for i := 0; i < len(format); i++ {
		size := 4
		if format[i] == 'I' && i+1 < len(format) {
			i++
			size = int(format[i] - '0')
		} else if format[i] != 'f' {
			l.RaiseError("unpack: unknown format")
		}
		if size < 1 || size > 4 || at < 0 || at+size > len(s) {
			l.RaiseError("unpack: data string too short")
		}
		b := make([]byte, 4)
		copy(b, s[at:at+size])
		at += size
		if v := binary.LittleEndian.Uint32(b); format[i] == 'f' {
			l.Push(lua.LNumber(math.Float32frombits(v)))
		} else {
			l.Push(lua.LNumber(v))
		}
		n++
	}
	l.Push(lua.LNumber(at + 1))
	return n + 1
}
