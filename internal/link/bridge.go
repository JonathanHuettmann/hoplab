// SPDX-License-Identifier: GPL-3.0-or-later

package link

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"math/rand/v2"
	"net"
	"net/netip"
	"sync"
	"syscall"
	"time"
)

// Bridge behaves like an ESP32 with DroneBridge 2.4 between a simulated rocket and the ground: it sends to every
// address that has sent something, up to eight, and puts several messages into one packet.
// It exists to test the Wi-Fi connection without hardware.
type Bridge struct {
	Loss float64 // share of packets that get lost, 0-1

	conns   []*net.UDPConn
	mu      sync.Mutex
	clients []client
	rocket  net.Conn
	wire    chan []byte
}

// client is a receiver and the socket it wrote to. A computer with several addresses has to answer from the same one.
type client struct {
	conn *net.UDPConn
	addr netip.AddrPort
}

// NewBridge listens on every given address.
func NewBridge(port int, ips ...net.IP) (*Bridge, error) {
	b := &Bridge{}
	for _, ip := range ips {
		c, err := net.ListenUDP("udp4", &net.UDPAddr{IP: ip, Port: port})
		if err != nil {
			b.Close()
			return nil, err
		}
		b.conns = append(b.conns, c)
		go b.uplink(c)
	}
	return b, nil
}

func (b *Bridge) Close() {
	for _, c := range b.conns {
		c.Close()
	}
}

// Addr is the first address.
func (b *Bridge) Addr() net.Addr { return b.conns[0].LocalAddr() }

// Clients returns the receivers so far.
func (b *Bridge) Clients() []netip.AddrPort {
	b.mu.Lock()
	defer b.mu.Unlock()
	list := []netip.AddrPort{}
	for _, c := range b.clients {
		list = append(list, c.addr)
	}
	return list
}

// Send starts sending to a ground station that only listens, before it has sent anything itself.
func (b *Bridge) Send(address string) error {
	to, err := net.ResolveUDPAddr("udp4", address)
	if err != nil {
		return err
	}
	way, err := net.DialUDP("udp4", nil, to) // sends nothing, only finds the own address on the way there
	if err != nil {
		return err
	}
	own := way.LocalAddr().(*net.UDPAddr).IP
	way.Close()
	for _, c := range b.conns {
		if c.LocalAddr().(*net.UDPAddr).IP.Equal(own) {
			b.mu.Lock()
			b.clients = append(b.clients, client{c, netip.AddrPortFrom(to.AddrPort().Addr().Unmap(), to.AddrPort().Port())}) // the same form as in uplink
			b.mu.Unlock()
			return nil
		}
	}
	return fmt.Errorf("no way to %s", address)
}

func (b *Bridge) uplink(conn *net.UDPConn) {
	buf := make([]byte, 2048)
	for {
		n, from, err := conn.ReadFromUDPAddrPort(buf)
		if err != nil {
			return
		}
		b.mu.Lock()
		known := false
		for _, c := range b.clients {
			known = known || c.addr == from
		}
		if !known && len(b.clients) < 8 {
			b.clients = append(b.clients, client{conn, from})
		}
		r := b.rocket
		b.mu.Unlock()
		if r != nil && rand.Float64() >= b.Loss {
			r.Write(buf[:n])
		}
	}
}

// Wire also sends the data to a real ESP32 through a serial port, until the port closes. Like a flight controller
// it leaves out messages when the port is too slow for all of them.
func (b *Bridge) Wire(port io.ReadWriter, baud int) error {
	wire := make(chan []byte, 20)
	b.mu.Lock()
	b.wire = wire
	b.mu.Unlock()
	failed := make(chan error, 1)
	go func() {
		free := time.Now()
		for m := range wire {
			time.Sleep(time.Until(free))
			if now := time.Now(); free.Before(now) {
				free = now
			}
			free = free.Add(time.Duration(len(m)) * 10 * time.Second / time.Duration(baud)) // 10 bits per byte
			for len(m) > 0 {
				n, err := port.Write(m)
				if err != nil && !errors.Is(err, syscall.EINTR) {
					failed <- err
					return
				}
				m = m[n:]
			}
		}
	}()
	buf := make([]byte, 512)
	for {
		n, err := port.Read(buf)
		if err != nil {
			return err
		}
		select {
		case err := <-failed:
			return err
		default:
		}
		b.mu.Lock()
		r := b.rocket
		b.mu.Unlock()
		if r != nil && n > 0 {
			r.Write(buf[:n])
		}
	}
}

// hello is a heartbeat of a ground station. ArduPilot sends its messages only after it has heard one, and without them
// nobody notices that the start-up is over and the flight has to follow the clock.
var hello = []byte{0xFE, 0x09, 0x00, 0xFE, 0xBE, 0x00, 0x00, 0x00, 0x00, 0x00, 0x06, 0x08, 0x00, 0x04, 0x03, 0xE4, 0x24}

// Serve passes on the data of a rocket at a TCP address until it stops or the context ends.
func (b *Bridge) Serve(ctx context.Context, address string, see func(message []byte)) {
	var r net.Conn
	for r == nil {
		c, err := net.DialTimeout("tcp4", address, time.Second)
		if err == nil {
			r = c
			break
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(200 * time.Millisecond):
		}
	}
	stop := context.AfterFunc(ctx, func() { r.Close() })
	defer stop()
	b.mu.Lock()
	b.rocket = r
	b.mu.Unlock()
	defer func() {
		b.mu.Lock()
		b.rocket = nil
		b.mu.Unlock()
		r.Close()
	}()
	r.Write(hello)
	in, packet := bufio.NewReaderSize(r, 4096), []byte{}
	for {
		m, err := readMessage(in)
		if err != nil {
			return
		}
		if see != nil {
			see(m)
		}
		b.mu.Lock()
		select {
		case b.wire <- m: // never ready without a wire
		default:
		}
		b.mu.Unlock()
		if packet = append(packet, m...); in.Buffered() > 0 && len(packet) < 1000 {
			continue
		}
		if rand.Float64() >= b.Loss {
			b.mu.Lock()
			for _, c := range b.clients {
				c.conn.WriteToUDPAddrPort(packet, c.addr)
			}
			b.mu.Unlock()
		}
		packet = packet[:0]
	}
}

// readMessage returns the next complete MAVLink message.
func readMessage(r *bufio.Reader) ([]byte, error) {
	for {
		h, err := r.Peek(3)
		if err != nil {
			return nil, err
		}
		n := 0
		switch h[0] {
		case 0xFE:
			n = 8 + int(h[1])
		case 0xFD:
			if n = 12 + int(h[1]); h[2]&1 != 0 { // signed
				n += 13
			}
		default:
			r.Discard(1)
			continue
		}
		m := make([]byte, n)
		_, err = io.ReadFull(r, m)
		return m, err
	}
}
