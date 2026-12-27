// SPDX-License-Identifier: GPL-3.0-or-later

package sim

import (
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"math"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"sync"
	"time"

	"github.com/JonathanHuettmann/hoplab/internal/link"
	"github.com/JonathanHuettmann/hoplab/internal/onboard"
	"github.com/JonathanHuettmann/hoplab/internal/rocket"
)

// Lamp is the lamp test of the igniter circuit, see docs/ignition.md. The flight controller is the real ArduPilot program in the
// simulator, which Lamp starts itself. The circuit around it, with a lamp in the place of the igniter, is calculated here.
// There is no way to use it with a real flight controller: it opens its own connection, and only to its own simulator.
type Lamp struct {
	ctx  context.Context
	stop context.CancelFunc
	dir  string
	exe  string

	work sync.Mutex // one thing at a time: a press of the button or the whole test

	mu       sync.Mutex
	contacts Contacts
	fault    string
	port     *Flight // network ports, taken again at every start
	link     *link.Link
	halt     func()  // ends the simulator that runs now
	pwm      uint16  // of output S9, 0 without a flight controller
	ready    bool    // the program on board has reported since the last start
	clock    float64 // s, runs on across restarts
	speed    float64 // of the simulator, 1: like the wall clock
	since    float64 // clock when the signal came
	lasted   float64 // s, how long the signal was there the last time
	seen     bool    // the lamp was on at some moment since watch
	status   LampStatus
}

// Contacts are the four conditions in the hands of people. True: closed.
type Contacts struct {
	Box    bool `json:"box"`    // safety plug of the launch box
	Button bool `json:"button"` // of the launch box, held
	Cable  bool `json:"cable"`  // from the ground to the rocket
	Plug   bool `json:"plug"`   // safety plug of the rocket
}

var allClosed = Contacts{true, true, true, true}

// LampFaults are mistakes in the circuit that the test has to find.
var LampFaults = []string{"relay-stuck", "box-bridged", "plug-bridged", "wire-off"}

// LampCheck is one part of the test.
type LampCheck struct {
	ID    string  `json:"id"`
	Total int     `json:"total"`
	Done  int     `json:"done"`
	Bad   int     `json:"bad"`
	Most  float64 `json:"most,omitempty"` // s, longest signal or slowest stop
}

// LampTry is one line of the record.
type LampTry struct {
	Check    string   `json:"check"`
	Contacts Contacts `json:"contacts"`
	Signal   bool     `json:"signal"` // S9 told the relay to close
	Want     bool     `json:"want"`   // the lamp should be on
	Seen     bool     `json:"seen"`   // the lamp was on
	OK       bool     `json:"ok"`
}

type LampStatus struct {
	Contacts Contacts    `json:"contacts"`
	Fault    string      `json:"fault"`
	Ready    bool        `json:"ready"` // the flight controller is awake
	Signal   bool        `json:"signal"`
	Relay    bool        `json:"relay"`
	Lamp     bool        `json:"lamp"`
	Busy     bool        `json:"busy"`    // the whole test is running
	Verdict  string      `json:"verdict"` // passed, failed, stopped or empty
	Error    string      `json:"error"`
	Checks   []LampCheck `json:"checks"`
	Tries    []LampTry   `json:"tries"`
}

// NewLamp starts a flight controller in the simulator, all contacts open.
func NewLamp(ctx context.Context) (*Lamp, error) {
	exe, err := Simulator(ctx)
	if err != nil {
		return nil, err
	}
	dir, err := os.MkdirTemp("", "hoplab-lamp-")
	if err != nil {
		return nil, err
	}
	l := &Lamp{dir: dir, exe: exe, speed: 1, halt: func() {}}
	l.ctx, l.stop = context.WithCancel(ctx)
	err = os.Mkdir(filepath.Join(dir, "scripts"), 0o755)
	for name, text := range map[string]string{"copter.parm": onboard.CopterParams, "flight.parm": onboard.Params, "scripts/lamp.lua": onboard.Lamp} {
		if err == nil {
			err = os.WriteFile(filepath.Join(dir, name), []byte(text), 0o644)
		}
	}
	if err == nil {
		err = l.boot()
	}
	if err != nil {
		l.Close()
		return nil, err
	}
	return l, nil
}

// Close ends the simulator.
func (l *Lamp) Close() {
	l.stop()
	l.off()
	os.RemoveAll(l.dir)
}

// off takes the flight controller its power.
func (l *Lamp) off() {
	l.mu.Lock()
	halt, old := l.halt, l.link
	l.halt, l.link = func() {}, nil
	l.mu.Unlock()
	if old != nil {
		old.Close()
	}
	halt()
	l.mu.Lock()
	l.ready = false
	l.signal(0)
	l.mu.Unlock()
}

func (l *Lamp) boot() error {
	port := &Flight{}
	if err := port.Reserve(); err != nil {
		return err
	}
	ctx, cancel := context.WithCancel(l.ctx)
	cmd := exec.CommandContext(ctx, l.exe, "--model", "JSON:127.0.0.1", "--speedup", "100", "--defaults", "copter.parm,flight.parm",
		"--home", "51.0,7.4,200,0", fmt.Sprintf("-I%d", port.instance), "--serial0", "none:")
	cmd.Dir = l.dir
	if err := cmd.Start(); err != nil {
		cancel()
		port.conn.Close()
		return fmt.Errorf("simulator: %w", err)
	}
	over := make(chan struct{})
	go func() { l.run(port.conn); close(over) }()
	l.mu.Lock()
	l.port = port
	l.halt = func() { cancel(); cmd.Wait(); port.conn.Close(); <-over }
	l.mu.Unlock()
	return l.connect()
}

// connect opens the data connection, like plugging in the USB cable.
func (l *Lamp) connect() error {
	n, err := link.TCP(fmt.Sprintf("127.0.0.1:%d", l.port.TelemetryPort()), link.Hooks{Event: func(e link.Event) {
		if e.Text == "lamp ready" {
			l.mu.Lock()
			l.ready = true
			l.mu.Unlock()
		}
	}})
	if err != nil {
		return err
	}
	l.mu.Lock()
	l.link = n
	l.mu.Unlock()
	return nil
}

// run gives the flight controller a rocket that stands still, and watches output S9.
func (l *Lamp) run(conn *net.UDPConn) {
	b := newBody(NewCase(rocket.Config{Motor: "d9", Count: 1}, rocket.Report{Mass: 1100, CG: 410}))
	buf := make([]byte, 512)
	begin, simulated, speed := time.Now(), 0., 0.
	for {
		n, from, err := conn.ReadFromUDP(buf)
		if err != nil {
			return
		}
		if n != 40 || binary.LittleEndian.Uint16(buf) != 18458 {
			continue
		}
		dt := 1 / math.Max(400, float64(binary.LittleEndian.Uint16(buf[2:])))
		b.t += dt // nothing moves
		conn.WriteToUDP(b.message(), from)
		l.mu.Lock()
		l.clock += dt
		l.signal(binary.LittleEndian.Uint16(buf[8+2*8:]))
		if l.speed != speed {
			begin, simulated, speed = time.Now(), 0, l.speed
		}
		l.mu.Unlock()
		simulated += dt
		if ahead := time.Duration(simulated/speed*1e9) - time.Since(begin); ahead > 2*time.Millisecond {
			time.Sleep(ahead)
		} else if ahead < -time.Second { // computer too slow
			begin, simulated = time.Now(), 0
		}
	}
}

// signal takes the pulse length on S9. The caller holds the lock.
func (l *Lamp) signal(pwm uint16) {
	was := l.pwm > 1700 // where the relay switch closes
	l.pwm = pwm
	if is := pwm > 1700; is && !was {
		l.since = l.clock
	} else if was && !is {
		l.lasted = l.clock - l.since
	}
	_, _, lamp := l.circuit()
	l.seen = l.seen || lamp
}

// circuit is the line from the battery to the lamp. The caller holds the lock.
func (l *Lamp) circuit() (signal, relay, lamp bool) {
	signal = l.pwm > 1700
	relay = signal && l.fault != "wire-off" || l.fault == "relay-stuck"
	c := l.contacts
	return signal, relay, relay && (c.Box || l.fault == "box-bridged") && c.Button && c.Cable && (c.Plug || l.fault == "plug-bridged")
}

func (l *Lamp) Status() LampStatus {
	l.mu.Lock()
	defer l.mu.Unlock()
	s := l.status
	s.Contacts, s.Fault, s.Ready = l.contacts, l.fault, l.ready
	s.Signal, s.Relay, s.Lamp = l.circuit()
	s.Checks, s.Tries = slices.Clone(s.Checks), slices.Clone(s.Tries)
	return s
}

var errLampBusy = errors.New("the test is running")

// Set opens and closes the contacts by hand and chooses a mistake in the circuit.
func (l *Lamp) Set(c Contacts, fault string) error {
	if fault != "" && !slices.Contains(LampFaults, fault) {
		return errors.New("unknown fault")
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.status.Busy {
		return errLampBusy
	}
	if fault != l.fault { // the last result belongs to another circuit
		l.status = LampStatus{}
	}
	l.contacts, l.fault = c, fault
	l.signal(l.pwm)
	return nil
}

// Press asks for the signal once, Cut ends it at once.
func (l *Lamp) Press() error {
	if !l.work.TryLock() {
		return errLampBusy
	}
	defer l.work.Unlock()
	return l.press(l.ctx)
}

func (l *Lamp) Cut() error {
	l.mu.Lock()
	n := l.link
	l.mu.Unlock()
	if n == nil {
		return errors.New("not connected")
	}
	return n.Abort()
}

// until waits for something the simulator does. most is measured by the wall clock.
func (l *Lamp) until(ctx context.Context, what string, most time.Duration, ok func() bool) error {
	for end := time.Now().Add(most); ; {
		l.mu.Lock()
		done := ok()
		l.mu.Unlock()
		switch {
		case done:
			return nil
		case ctx.Err() != nil:
			return ctx.Err()
		case time.Now().After(end):
			return errors.New(what + " did not happen")
		}
		time.Sleep(500 * time.Microsecond)
	}
}

func (l *Lamp) pause(ctx context.Context, seconds float64) error {
	l.mu.Lock()
	end := l.clock + seconds
	l.mu.Unlock()
	return l.until(ctx, "simulated time", 20*time.Second, func() bool { return l.clock >= end })
}

// press sends the command until the signal is there. A second one while it lasts changes nothing.
func (l *Lamp) press(ctx context.Context) error {
	if err := l.until(ctx, "start of the flight controller", 30*time.Second, func() bool { return l.ready }); err != nil {
		return err
	}
	var err error
	for range 5 {
		l.mu.Lock()
		n, before := l.link, l.since
		l.mu.Unlock()
		if n == nil {
			return errors.New("not connected")
		}
		if err = n.Launch(); err == nil {
			if err = l.until(ctx, "signal on S9", time.Second, func() bool { return l.pwm > 1700 || l.since > before }); err == nil {
				return nil
			}
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
		time.Sleep(50 * time.Millisecond)
	}
	return err
}

// watch forgets whether the lamp was on.
func (l *Lamp) watch() {
	l.mu.Lock()
	_, _, l.seen = l.circuit()
	l.mu.Unlock()
}

const (
	lampRepeats  = 20  // restarts, USB and settings
	lampLongest  = 1.6 // s, limit in the program and a little for measuring
	lampSlowest  = .3  // s from "Stop" to dark
	lampMidways  = 5
	lampSpeed    = 20
	lampHalfSpan = .4 // s into the signal
)

// Test goes through everything the test plan asks for with a lamp. It ends early only if ctx ends or the simulator fails.
func (l *Lamp) Test(ctx context.Context) error {
	if !l.work.TryLock() {
		return errLampBusy
	}
	defer l.work.Unlock()
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	defer context.AfterFunc(l.ctx, cancel)()
	l.mu.Lock()
	l.speed = lampSpeed
	l.status = LampStatus{Busy: true, Tries: []LampTry{}, Checks: []LampCheck{{ID: "combinations", Total: 32}, {ID: "longest", Total: 16}, {ID: "stop", Total: lampMidways},
		{ID: "restart", Total: lampRepeats}, {ID: "midway", Total: lampMidways}, {ID: "usb", Total: lampRepeats}, {ID: "settings", Total: lampRepeats}}}
	l.mu.Unlock()
	err := l.test(ctx)
	l.mu.Lock()
	defer l.mu.Unlock()
	l.speed, l.contacts = 1, Contacts{}
	l.status.Busy = false
	switch {
	case ctx.Err() != nil:
		l.status.Verdict = "stopped"
	case err != nil:
		l.status.Verdict, l.status.Error = "stopped", err.Error()
	default:
		l.status.Verdict = "passed"
		for _, c := range l.status.Checks {
			if c.Bad > 0 || c.Done < c.Total {
				l.status.Verdict = "failed"
			}
		}
	}
	return err
}

// note writes down one attempt. most is a duration that belongs to it, 0 without one.
func (l *Lamp) note(id string, signal, want bool, most float64, ok bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	try := LampTry{id, l.contacts, signal, want, l.seen, ok && l.seen == want}
	l.status.Tries = append(l.status.Tries, try)
	c := &l.status.Checks[slices.IndexFunc(l.status.Checks, func(c LampCheck) bool { return c.ID == id })]
	c.Done++
	c.Most = math.Max(c.Most, math.Round(most*100)/100)
	if !try.OK {
		c.Bad++
	}
}

func (l *Lamp) close(c Contacts) {
	l.mu.Lock()
	l.contacts = c
	l.mu.Unlock()
	l.watch()
}

func (l *Lamp) dark() bool { return l.pwm <= 1700 }

func (l *Lamp) test(ctx context.Context) error {
	if err := l.until(ctx, "start of the flight controller", 30*time.Second, func() bool { return l.ready && l.dark() }); err != nil {
		return err
	}
	// All 16 positions of the four contacts, each without and with the signal
	for i := range 16 {
		c := Contacts{i&1 > 0, i&2 > 0, i&4 > 0, i&8 > 0}
		l.close(c)
		if err := l.pause(ctx, .3); err != nil {
			return err
		}
		l.note("combinations", false, false, 0, true)
		l.watch()
		if err := l.press(ctx); err != nil {
			return err
		}
		if err := l.until(ctx, "end of the signal", 10*time.Second, l.dark); err != nil {
			return err
		}
		l.note("combinations", true, c == allClosed, 0, true)
		l.mu.Lock()
		lasted := l.lasted
		l.mu.Unlock()
		l.note("longest", true, l.sawLamp(), lasted, lasted <= lampLongest && lasted > .5)
	}
	l.close(allClosed)

	// Stop. At normal speed, because the way of the command takes time
	l.pace(1)
	for range lampMidways {
		if err := l.press(ctx); err != nil {
			return err
		}
		if err := l.pause(ctx, lampHalfSpan); err != nil {
			return err
		}
		l.mu.Lock()
		at := l.clock
		l.mu.Unlock()
		if err := l.Cut(); err != nil {
			return err
		}
		if err := l.until(ctx, "end of the signal", 10*time.Second, l.dark); err != nil {
			return err
		}
		l.mu.Lock()
		took := l.since + l.lasted - at
		l.mu.Unlock()
		l.watch()
		if err := l.pause(ctx, .3); err != nil {
			return err
		}
		l.note("stop", false, false, took, took <= lampSlowest)
	}
	l.pace(lampSpeed)

	// From here on everything is closed but the relay: the lamp must never flash
	quiet := func(id string, do func() error) error {
		if err := do(); err != nil {
			return err
		}
		if err := l.until(ctx, "start of the flight controller", 30*time.Second, func() bool { return l.ready }); err != nil {
			return err
		}
		if err := l.pause(ctx, 1); err != nil {
			return err
		}
		l.note(id, false, false, 0, true)
		return nil
	}
	for range lampRepeats {
		l.watch()
		if err := quiet("restart", func() error { l.off(); return l.boot() }); err != nil {
			return err
		}
	}
	for range lampMidways {
		if err := l.press(ctx); err != nil {
			return err
		}
		if err := l.pause(ctx, lampHalfSpan); err != nil {
			return err
		}
		if err := quiet("midway", func() error { l.off(); l.watch(); return l.boot() }); err != nil {
			return err
		}
	}
	for range lampRepeats {
		l.watch()
		err := quiet("usb", func() error {
			l.mu.Lock()
			old := l.link
			l.link, l.ready = nil, false
			l.mu.Unlock()
			old.Close()
			return l.connect()
		})
		if err != nil {
			return err
		}
	}
	if err := l.until(ctx, "connection", 10*time.Second, func() bool { return l.link.Ready() == nil }); err != nil {
		return err
	}
	if err := l.link.ReadSettings(); err != nil {
		return err
	}
	if err := l.until(ctx, "reading the settings", 60*time.Second, func() bool { return !l.link.Settings().Reading }); err != nil {
		return err
	}
	for range lampRepeats {
		l.watch()
		err := quiet("settings", func() error { // as when a file is loaded, output switched off and on again
			for _, v := range []struct {
				name  string
				value float64
			}{{"SERVO9_FUNCTION", 0}, {"SERVO9_MIN", 1000}, {"SERVO9_TRIM", 1000}, {"SERVO9_MAX", 2000}, {"SERVO9_FUNCTION", 94}} {
				if err := l.link.Set(v.name, v.value); err != nil {
					return err
				}
			}
			return nil
		})
		if err != nil {
			return err
		}
	}
	return nil
}

func (l *Lamp) pace(x float64) { l.mu.Lock(); l.speed = x; l.mu.Unlock() }

func (l *Lamp) sawLamp() bool { l.mu.Lock(); defer l.mu.Unlock(); return l.seen }
