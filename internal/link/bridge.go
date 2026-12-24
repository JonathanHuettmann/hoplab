// SPDX-License-Identifier: GPL-3.0-or-later

package link

import (
	"bufio"
	"context"
	"io"
	"math/rand/v2"
	"net"
	"net/netip"
	"sync"
	"time"
)

// Bridge behaves like an ESP32 with DroneBridge 2.4 between a simulated rocket and the ground: it sends to every
// address that has sent something, up to eight, and puts several messages into one packet.
// It exists to test the Wi-Fi connection without hardware.
type Bridge struct {
	Loss float64 // share of packets that get lost, 0-1

	// Wire, if set, carries the data to a real ESP32, as the serial port of a flight controller does.
	Wire io.ReadWriter

	conns   []*net.UDPConn
	mu      sync.Mutex
	clients []client
	rocket  net.Conn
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

// ReadWire passes on what the ground sends through the real ESP32, until the wire closes.
func (b *Bridge) ReadWire() error {
	buf := make([]byte, 512)
	for {
		n, err := b.Wire.Read(buf)
		if err != nil {
			return err
		}
		b.mu.Lock()
		r := b.rocket
		b.mu.Unlock()
		if r != nil && n > 0 {
			r.Write(buf[:n])
		}
	}
}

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
	in, packet := bufio.NewReaderSize(r, 4096), []byte{}
	for {
		m, err := readMessage(in)
		if err != nil {
			return
		}
		if see != nil {
			see(m)
		}
		if packet = append(packet, m...); in.Buffered() > 0 && len(packet) < 1000 {
			continue
		}
		if rand.Float64() >= b.Loss {
			if b.Wire != nil {
				if _, err := b.Wire.Write(packet); err != nil {
					return
				}
			}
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
