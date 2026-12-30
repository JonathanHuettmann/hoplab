// SPDX-License-Identifier: GPL-3.0-or-later

package sim

import (
	"context"
	"fmt"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/bluenviron/gomavlib/v4/pkg/dialects/ardupilotmega"
	"github.com/bluenviron/gomavlib/v4/pkg/frame"

	"github.com/JonathanHuettmann/hoplab/internal/link"
	"github.com/JonathanHuettmann/hoplab/internal/onboard"
	"github.com/JonathanHuettmann/hoplab/internal/stand"
)

// The thrust stand turns exactly the wanted motor of the real ArduPilot, and it stops when HopLab dies.
func TestMotor(t *testing.T) {
	if os.Getenv("HOPLAB_FLY") == "" {
		t.Skip("set HOPLAB_FLY=1 to test with the simulator")
	}
	exe, err := Simulator(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "a.parm"), []byte(onboard.CopterParams), 0o644)
	free, _ := net.Listen("tcp4", "127.0.0.1:0")
	port := free.Addr().(*net.TCPAddr).Port
	free.Close()
	ctx, stop := context.WithCancel(t.Context())
	c := exec.CommandContext(ctx, exe, "--model", "quad", "--speedup", "1", "--defaults", "a.parm", "--serial0", fmt.Sprintf("tcp:%d", port))
	c.Dir = dir
	if err := c.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() { stop(); c.Wait() }()
	b, err := link.NewBridge(0, net.IPv4(127, 0, 0, 1))
	if err != nil {
		t.Fatal(err)
	}
	defer b.Close()
	b.Loss = .1
	go b.Serve(ctx, fmt.Sprintf("127.0.0.1:%d", port), nil)

	// A second ground station watches what reaches the motors
	var mu sync.Mutex
	var out [4]uint16
	seen := 0
	watcher, err := link.WiFi(b.Addr().String(), "", link.Hooks{Frame: func(f frame.Frame, _ bool) {
		if m, ok := f.GetMessage().(*ardupilotmega.MessageServoOutputRaw); ok {
			mu.Lock()
			out = [4]uint16{m.Servo1Raw, m.Servo2Raw, m.Servo3Raw, m.Servo4Raw}
			seen++
			mu.Unlock()
		}
	}})
	if err != nil {
		t.Fatal(err)
	}
	defer watcher.Close()
	l, err := link.WiFi(b.Addr().String(), "", link.Hooks{})
	if err != nil {
		t.Fatal(err)
	}
	open := l
	defer func() { open.Close() }()
	until := func(what string, most time.Duration, ok func() bool) {
		t.Helper()
		begin := time.Now()
		for time.Since(begin) < most {
			if ok() {
				t.Logf("%s after %.1f s", what, time.Since(begin).Seconds())
				return
			}
			time.Sleep(20 * time.Millisecond)
		}
		mu.Lock()
		defer mu.Unlock()
		t.Fatal(what, "did not happen, motors:", out)
	}
	// only tells whether motor n gets this pulse and the others none. n 0: all stand still
	only := func(n int, pulse uint16) func() bool {
		return func() bool {
			mu.Lock()
			defer mu.Unlock()
			for i, v := range out {
				if i == n-1 && v != pulse || i != n-1 && v > 1000 {
					return false
				}
			}
			return true
		}
	}
	until("connection", 30*time.Second, func() bool { return l.Ready() == nil })
	until("watching", 30*time.Second, func() bool { mu.Lock(); defer mu.Unlock(); return seen > 3 }) // its request may get lost too
	prepare := func(n int) *link.Motor {
		t.Helper()
		var m *link.Motor
		until("ready", 40*time.Second, func() bool {
			if m, err = l.Motor(n); err != nil {
				return false
			}
			if err = m.Start(35); err != nil {
				t.Log("not yet:", err)
				time.Sleep(time.Second)
				return false
			}
			return true
		})
		return m
	}
	for n := 1; n <= 4; n++ {
		m := prepare(n)
		until(fmt.Sprintf("motor %d at 35 %%", n), 3*time.Second, only(n, 1350))
		if err := m.Throttle(80); err != nil {
			t.Error(err)
		}
		until(fmt.Sprintf("motor %d at 80 %%", n), 3*time.Second, only(n, 1800))
		time.Sleep(2 * time.Second) // longer than the flight controller goes on by itself
		if !only(n, 1800)() {
			t.Error("the motor does not keep on turning")
		}
		if l.Set("BATT_CAPACITY", 1300) == nil {
			t.Error("a setting was changed while the motor turned")
		}
		m.Stop()
		until("standstill", 2*time.Second, only(0, 0))
		until("disarmed", 4*time.Second, func() bool { return !l.State().Armed })
	}
	if m, err := l.Motor(5); err == nil {
		m.Stop()
		t.Error("motor 5 does not exist")
	}

	// The motor check without propellers goes through all four at 5 %
	check := &stand.Turn{Cells: 3, Look: func() stand.Now {
		st := l.State()
		return stand.Now{Volts: 12, Amps: st.Amps, LinkAge: 0} // the simulated battery is not what this is about
	}, Motor: func(n int) (stand.Motor, error) {
		m, err := l.Motor(n)
		if err != nil {
			return nil, err
		}
		return m, nil
	}}
	ended, held := make(chan string, 1), make(chan struct{})
	go func() {
		for {
			select {
			case <-held:
				return
			case <-time.After(200 * time.Millisecond):
				check.Hold()
			}
		}
	}()
	go func() { ended <- check.Run(ctx, []int{1, 2, 3, 4}, 5) }()
	for n := 1; n <= 4; n++ {
		until(fmt.Sprintf("motor %d at 5 %%", n), 12*time.Second, only(n, 1050))
		until("standstill", 5*time.Second, only(0, 0))
	}
	if why := <-ended; why != "" || len(check.Status().Rows) != 4 {
		t.Error("motor check:", why, check.Status())
	}
	close(held)
	until("disarmed", 4*time.Second, func() bool { return !l.State().Armed })

	prepare(1)
	until("motor 1 turns", 3*time.Second, only(1, 1350))
	l.Close() // HopLab dies without a word
	until("standstill without HopLab", 2*time.Second, only(0, 0))

	if l, err = link.WiFi(b.Addr().String(), "", link.Hooks{}); err != nil {
		t.Fatal(err)
	}
	open = l
	until("connection", 20*time.Second, func() bool { return l.Ready() == nil })
	if err := l.ReadSettings(); err != nil {
		t.Fatal(err)
	}
	until("settings", 90*time.Second, func() bool { return !l.Settings().Reading })
	until("another frame", 10*time.Second, func() bool { return l.Set("FRAME_TYPE", 1) == nil })
	if m, err := l.Motor(1); err == nil {
		m.Stop()
		t.Error("the wrong motor would turn with this frame")
	}
}
