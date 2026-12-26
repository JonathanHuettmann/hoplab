// SPDX-License-Identifier: GPL-3.0-or-later

package flightlog

import (
	"bufio"
	"bytes"
	"encoding/binary"
	"errors"
	"io"
	"time"

	"github.com/bluenviron/gomavlib/v4/pkg/dialect"
	"github.com/bluenviron/gomavlib/v4/pkg/dialects/ardupilotmega"
	"github.com/bluenviron/gomavlib/v4/pkg/frame"
)

var rw = func() *dialect.ReadWriter {
	d := &dialect.ReadWriter{Dialect: ardupilotmega.Dialect}
	if err := d.Initialize(); err != nil {
		panic(err)
	}
	return d
}()

// ReadTelemetry goes through a telemetry recording (tlog) of any ground station: 8 bytes with the time in microseconds since
// 1970, then the MAVLink message. It skips damaged places and also reads files that end in the middle of a message.
func ReadTelemetry(r io.Reader, each func(f frame.Frame, at time.Time)) error {
	in := bufio.NewReaderSize(r, 1<<16)
	found, last := 0, time.Time{}
	for {
		h, err := in.Peek(11)
		if err != nil {
			break
		}
		at := time.UnixMicro(int64(binary.BigEndian.Uint64(h)))
		n := length(h[8:])
		if n == 0 || at.Year() < 1970 || at.Year() > 2200 || !last.IsZero() && (at.Before(last.Add(-24*time.Hour)) || at.After(last.Add(24*time.Hour))) {
			in.Discard(1)
			continue
		}
		whole, err := in.Peek(8 + n)
		if err != nil {
			in.Discard(1)
			continue
		}
		p := frame.Reader{BufByteReader: bufio.NewReader(bytes.NewReader(whole[8:])), DialectRW: rw}
		p.Initialize()
		f, err := p.Read()
		if err != nil { // damaged: the next message may begin inside it
			in.Discard(1)
			continue
		}
		in.Discard(8 + n)
		found, last = found+1, at
		each(f, at)
	}
	if found == 0 {
		return errors.New("this file contains no MAVLink messages")
	}
	return nil
}

// length of a MAVLink message from its first three bytes, 0 if it is none.
func length(h []byte) int {
	switch h[0] {
	case 0xFE:
		return 8 + int(h[1])
	case 0xFD:
		if h[2]&1 != 0 { // signed
			return 25 + int(h[1])
		}
		return 12 + int(h[1])
	}
	return 0
}
