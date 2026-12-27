// SPDX-License-Identifier: GPL-3.0-or-later

package link

import (
	"context"
	"math"
	"net"
	"sync"
	"testing"
	"time"

	mav "github.com/bluenviron/gomavlib/v4"
	"github.com/bluenviron/gomavlib/v4/pkg/dialects/ardupilotmega"
	"github.com/bluenviron/gomavlib/v4/pkg/frame"
)

func TestAddress(t *testing.T) {
	for s, ok := range map[string]bool{"192.168.2.1": true, " 10.0.0.5:14555 ": true, "127.0.0.1": true, "100.92.1.2": true, "169.254.3.4": true,
		"": false, "8.8.8.8": false, "192.168.2.1:0": false, "192.168.2.1:99999": false, "::1": false, "0.0.0.0": false, "239.1.1.1": false, "no.such.host.invalid": false} {
		if a, err := LocalAddress(s, WiFiPort); (err == nil) != ok {
			t.Errorf("%q: %v %v", s, a, err)
		}
	}
}

// controller is a flight controller that sends only what it was asked for.
type controller struct {
	node   *mav.Node
	mu     sync.Mutex
	asked  int
	phase  float32
	silent bool
}

func newController(t *testing.T) (*controller, string) {
	t.Helper()
	l, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	addr := l.Addr().String()
	l.Close()
	n := &mav.Node{Endpoints: []mav.Endpoint{&mav.EndpointTCPServer{Address: addr}}, Dialect: ardupilotmega.Dialect, OutVersion: mav.V2, OutSystemID: 1, HeartbeatDisable: true}
	if err := n.Initialize(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(n.Close)
	c := &controller{node: n, phase: 3}
	go func() {
		for ev := range n.Events() {
			f, ok := ev.(*mav.EventFrame)
			if !ok {
				continue
			}
			c.mu.Lock()
			switch f.Message().(type) {
			case *ardupilotmega.MessageCommandLong:
				c.asked++
			case *ardupilotmega.MessageParamRequestRead:
				n.WriteMessageAll(&ardupilotmega.MessageParamValue{ParamId: "HOP_PHASE", ParamValue: c.phase})
			}
			c.mu.Unlock()
		}
	}()
	go func() {
		for i := uint32(0); ; i++ {
			time.Sleep(20 * time.Millisecond)
			c.mu.Lock()
			on, silent := c.asked >= 6, c.silent
			c.mu.Unlock()
			if silent {
				continue
			}
			if i > 50 && i%25 == 0 && n.WriteMessageAll(&ardupilotmega.MessageHeartbeat{Autopilot: ardupilotmega.MAV_AUTOPILOT_ARDUPILOTMEGA}) != nil {
				return
			}
			if i%10 == 0 { // another ground station, passed on by the flight controller
				h := &frame.V2Frame{SystemID: 254, ComponentID: 190, Message: &ardupilotmega.MessageHeartbeat{Type: ardupilotmega.MAV_TYPE_GCS, Autopilot: ardupilotmega.MAV_AUTOPILOT_GENERIC}}
				if n.FixFrame(h) == nil {
					n.WriteFrameAll(h)
				}
			}
			if on { // three messages at once end up in one packet
				n.WriteMessageAll(&ardupilotmega.MessageAttitude{TimeBootMs: i * 20, Roll: .5})
				n.WriteMessageAll(&ardupilotmega.MessageGlobalPositionInt{TimeBootMs: i * 20, RelativeAlt: 12000})
				n.WriteMessageAll(&ardupilotmega.MessageSysStatus{VoltageBattery: 15800})
			}
		}
	}()
	return c, addr
}

func wait(t *testing.T, what string, l *Link, ok func(State) bool) State {
	t.Helper()
	for range 200 {
		if s := l.State(); ok(s) {
			return s
		}
		time.Sleep(50 * time.Millisecond)
	}
	t.Fatalf("%s: %+v", what, l.State())
	return State{}
}

func TestWiFi(t *testing.T) {
	b, err := NewBridge(0, net.IPv4(127, 0, 0, 1))
	if err != nil {
		t.Fatal(err)
	}
	defer b.Close()
	var mu sync.Mutex
	var events []Event
	var samples []float64
	l, err := WiFi(b.Addr().String(), "", Hooks{Event: func(e Event) { mu.Lock(); events = append(events, e); mu.Unlock() }, Sample: func(s State) { mu.Lock(); samples = append(samples, s.Time); mu.Unlock() }})
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	if s := l.State(); s.Connected || s.Age != -1 {
		t.Errorf("connected without a rocket: %+v", s)
	}
	c, addr := newController(t)
	go b.Serve(t.Context(), addr, nil)
	s := wait(t, "all messages of a packet", l, func(s State) bool {
		return s.Connected && s.Roll > .4 && s.Height == 12 && s.Volts > 15 && s.Phase == "BOOST"
	})
	if s.Loss > 1 {
		t.Errorf("loss %v without losses", s.Loss)
	}
	// A phase whose announcement got lost
	c.mu.Lock()
	c.phase = 7
	c.mu.Unlock()
	wait(t, "missed phase", l, func(s State) bool { return s.Phase == "LAND" })
	// The flight controller restarts and forgets what it was asked for
	c.mu.Lock()
	c.asked = 0
	c.mu.Unlock()
	time.Sleep(2500 * time.Millisecond)
	wait(t, "restart", l, func(s State) bool { c.mu.Lock(); defer c.mu.Unlock(); return c.asked >= 6 })
	// Out of range
	c.mu.Lock()
	c.silent = true
	c.mu.Unlock()
	wait(t, "silence", l, func(s State) bool { return !s.Connected && s.Age > 3 && s.Height == 12 })
	c.mu.Lock()
	c.silent = false
	c.mu.Unlock()
	wait(t, "back in range", l, func(s State) bool { return s.Connected })
	if n := len(b.Clients()); n != 1 {
		t.Errorf("%d receivers, the ESP32 would send everything %d times", n, n)
	}
	mu.Lock()
	defer mu.Unlock()
	if len(events) != 1 || events[0].Text != "LAND" {
		t.Errorf("events %+v", events)
	}
	// Every attitude counts, also when several arrive in one packet
	steps := map[float64]int{}
	for i := 1; i < 20; i++ {
		steps[math.Round((samples[i]-samples[i-1])*100)/100]++
	}
	if len(steps) != 1 {
		t.Errorf("samples are missing: %v", steps)
	}
}

func TestLoss(t *testing.T) {
	b, err := NewBridge(0, net.IPv4(127, 0, 0, 1))
	if err != nil {
		t.Fatal(err)
	}
	defer b.Close()
	b.Loss = .3
	l, err := WiFi(b.Addr().String(), "", Hooks{})
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	_, addr := newController(t)
	ctx, stop := context.WithCancel(t.Context())
	defer stop()
	go b.Serve(ctx, addr, nil)
	wait(t, "loss of 30 %", l, func(s State) bool { return s.Connected && s.Height == 12 && s.Loss > 20 && s.Loss < 40 })
}

// A ground station that only listens gets the data too, when the bridge knows its address.
func TestSend(t *testing.T) {
	_, rocket := newController(t)
	station, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		t.Fatal(err)
	}
	defer station.Close()
	b, err := NewBridge(0, net.IPv4(127, 0, 0, 1))
	if err != nil {
		t.Fatal(err)
	}
	defer b.Close()
	if err := b.Send(station.LocalAddr().String()); err != nil {
		t.Fatal(err)
	}
	if b.Send("192.0.2.1:14550") == nil {
		t.Error("accepted an address that the bridge has no way to")
	}
	ctx, stop := context.WithCancel(t.Context())
	defer stop()
	go b.Serve(ctx, rocket, nil)
	time.Sleep(200 * time.Millisecond)
	station.SetReadDeadline(time.Now().Add(5 * time.Second))
	if n, _, err := station.ReadFromUDP(make([]byte, 2048)); err != nil || n == 0 {
		t.Error("nothing arrived", err)
	}
	station.WriteToUDP(hello, b.Addr().(*net.UDPAddr)) // it answers later and must not get everything twice
	time.Sleep(200 * time.Millisecond)
	if n := len(b.Clients()); n != 1 {
		t.Error("receivers:", n)
	}
}
