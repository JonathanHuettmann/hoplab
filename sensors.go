// SPDX-License-Identifier: GPL-3.0-or-later

package main

import (
	"bufio"
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"strings"
	"time"

	"go.bug.st/serial"

	"github.com/JonathanHuettmann/hoplab/internal/measure"
)

// sensors reads a sensor board on USB without a rocket: a check on the desk, or a small data logger.
func sensors(ctx context.Context, args []string) int {
	f := flag.NewFlagSet("sensors", flag.ExitOnError)
	name := f.String("port", "", "serial port, for example /dev/ttyACM0 or COM3 (default: look for the board)")
	file := f.String("csv", "", "also write the values to this file")
	set := f.String("set", "", "settings, for example \"sensors=sht4x,adxl375 sht4x.interval=1\"")
	f.Usage = func() {
		fmt.Fprintln(f.Output(), "Shows the values of a sensor board on USB, see docs/sensor-board.md.")
		f.PrintDefaults()
	}
	f.Parse(args)
	fail := func(err error) int { fmt.Fprintln(os.Stderr, "hoplab:", err); return 1 }
	if *name == "" {
		list, err := serial.GetPortsList()
		if err != nil {
			return fail(err)
		}
		if *name = findBoard(list); *name == "" {
			return fail(fmt.Errorf("no sensor board found on USB, or several devices. Name the port with -port: %s", strings.Join(list, " ")))
		}
	}
	port, err := serial.Open(*name, &serial.Mode{BaudRate: 115200})
	if err != nil {
		return fail(err)
	}
	stop := context.AfterFunc(ctx, func() { port.Close() })
	defer stop()
	port.SetDTR(true)
	for _, line := range append(strings.Fields(*set), "?") {
		fmt.Fprintln(port, line)
	}
	var out io.Writer
	if *file != "" {
		o, err := os.Create(*file)
		if err != nil {
			return fail(err)
		}
		defer o.Close()
		out = o
	}
	if err := logSensors(port, out, os.Stdout, time.Now); err != nil && ctx.Err() == nil {
		return fail(err)
	}
	return 0
}

// findBoard picks the only port that can be a board with its own USB. On Windows all ports are called COM.
func findBoard(ports []string) string {
	found := ""
	for _, p := range ports {
		if strings.Contains(p, "ttyACM") || strings.Contains(p, "cu.usbmodem") || strings.HasPrefix(p, "COM") {
			if found != "" {
				return ""
			}
			found = p
		}
	}
	return found
}

// logSensors prints each value and writes it as a row, in the same format as a recording in the browser.
func logSensors(in io.Reader, file, show io.Writer, now func() time.Time) error {
	var table *measure.Table
	if file != nil {
		table = measure.NewTable(file, now())
	}
	known := map[string]measure.Channel{}
	lines := bufio.NewScanner(in)
	for lines.Scan() {
		line := strings.TrimSpace(lines.Text())
		if strings.HasPrefix(line, "#") {
			fmt.Fprintln(show, line)
		}
		for _, v := range measure.Parse(line) {
			c, ok := known[v.ID]
			if !ok {
				c = measure.Describe(v.ID)
				known[v.ID] = c
			}
			fmt.Fprintf(show, "%-24s %.*f %s\n", v.ID, v.Digits, v.Number, c.Unit)
			if table != nil {
				if err := errors.Join(table.Add(now(), c, v.Number), table.Flush()); err != nil {
					return err
				}
			}
		}
	}
	return lines.Err()
}
