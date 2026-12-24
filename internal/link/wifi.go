// SPDX-License-Identifier: GPL-3.0-or-later

package link

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/netip"
	"strconv"
	"strings"
	"time"

	mav "github.com/bluenviron/gomavlib/v4"
)

// WiFiPort is the port DroneBridge for ESP32 uses on both sides.
const WiFiPort = 14550

// WiFi connects to an ESP32 with DroneBridge on the rocket, for example at 192.168.2.1.
func WiFi(address string, event func(Event), sample func(State)) (*Link, error) {
	to, err := LocalAddress(address, WiFiPort)
	if err != nil {
		return nil, err
	}
	d := &dialer{to: to, port: WiFiPort}
	// Not as a datagram endpoint: gomavlib then reads one message per packet, but the ESP32 puts several into one.
	return open(&mav.EndpointCustomClient{Connect: d.dial, Label: "wifi"}, event, sample, true)
}

// LocalAddress accepts devices in the local network only.
func LocalAddress(s string, port int) (netip.AddrPort, error) {
	host := strings.TrimSpace(s)
	if h, p, err := net.SplitHostPort(host); err == nil {
		n, err := strconv.ParseUint(p, 10, 16)
		if err != nil || n == 0 {
			return netip.AddrPort{}, errors.New("invalid port")
		}
		host, port = h, int(n)
	}
	if host == "" {
		return netip.AddrPort{}, errors.New("the address is missing")
	}
	ip, err := netip.ParseAddr(host)
	if err != nil {
		ctx, stop := context.WithTimeout(context.Background(), 3*time.Second)
		defer stop()
		list, err := net.DefaultResolver.LookupNetIP(ctx, "ip4", host)
		if err != nil || len(list) == 0 {
			return netip.AddrPort{}, fmt.Errorf("%q was not found, enter the IP address, usually 192.168.2.1", host)
		}
		ip = list[0]
	}
	ip = ip.Unmap()
	if !ip.Is4() || !(ip.IsPrivate() || ip.IsLoopback() || ip.IsLinkLocalUnicast() || netip.MustParsePrefix("100.64.0.0/10").Contains(ip)) {
		return netip.AddrPort{}, errors.New("this is not an address in the local network")
	}
	return netip.AddrPortFrom(ip, uint16(port)), nil
}

// dialer keeps its local port. The ESP32 adds every new sender port to its list and sends all data to each of them.
type dialer struct {
	to   netip.AddrPort
	port int
}

func (d *dialer) dial(context.Context) (net.Conn, error) {
	c, err := net.ListenUDP("udp4", &net.UDPAddr{Port: d.port})
	if err != nil { // another ground station uses the port
		if c, err = net.ListenUDP("udp4", nil); err != nil {
			return nil, err
		}
	}
	d.port = c.LocalAddr().(*net.UDPAddr).Port
	return &packets{UDPConn: c, to: d.to, buf: make([]byte, 0, 65536)}, nil
}

// packets reads UDP packets of one sender as a stream. It is not tied to a network interface,
// so it keeps working when the computer joins the rocket's Wi-Fi later or changes networks.
type packets struct {
	*net.UDPConn
	to   netip.AddrPort
	buf  []byte
	rest []byte
}

func (p *packets) Read(b []byte) (int, error) {
	for len(p.rest) == 0 {
		n, from, err := p.ReadFromUDPAddrPort(p.buf[:cap(p.buf)])
		if err != nil {
			var t net.Error
			if errors.Is(err, net.ErrClosed) || errors.As(err, &t) && t.Timeout() {
				return 0, err
			}
			time.Sleep(20 * time.Millisecond) // Windows reports unreachable receivers here
			continue
		}
		if from.Port() == p.to.Port() && from.Addr().Unmap() == p.to.Addr() {
			p.rest = p.buf[:n]
		}
	}
	n := copy(b, p.rest)
	p.rest = p.rest[n:]
	return n, nil
}

// Write ignores errors: without the rocket's network, sending fails until the computer joins it.
func (p *packets) Write(b []byte) (int, error) {
	if _, err := p.WriteToUDPAddrPort(b, p.to); errors.Is(err, net.ErrClosed) {
		return 0, err
	}
	return len(b), nil
}

func (p *packets) RemoteAddr() net.Addr { return net.UDPAddrFromAddrPort(p.to) }
