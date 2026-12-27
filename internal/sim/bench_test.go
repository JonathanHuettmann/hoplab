// SPDX-License-Identifier: GPL-3.0-or-later

package sim

import (
	"bytes"
	"context"
	"fmt"
	"math"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
	"time"

	"github.com/JonathanHuettmann/hoplab/internal/flightlog"
	"github.com/JonathanHuettmann/hoplab/internal/link"
	"github.com/JonathanHuettmann/hoplab/internal/onboard"
)

// The workbench talks to the real ArduPilot, through a radio link that loses a tenth of the packets.
func TestBench(t *testing.T) {
	if os.Getenv("HOPLAB_FLY") == "" {
		t.Skip("set HOPLAB_FLY=1 to test with the simulator")
	}
	exe, err := Simulator(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "a.parm"), []byte(onboard.CopterParams+"\nLOG_BACKEND_TYPE 1\nLOG_DISARMED 1\n"), 0o644)
	free, _ := net.Listen("tcp4", "127.0.0.1:0")
	port := free.Addr().(*net.TCPAddr).Port
	free.Close()
	ctx, stop := context.WithCancel(t.Context())
	c := exec.CommandContext(ctx, exe, "--model", "quad", "--speedup", "4", "--defaults", "a.parm", "--serial0", fmt.Sprintf("tcp:%d", port))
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
	texts := make(chan string, 1000)
	l, err := link.WiFi(b.Addr().String(), "", link.Hooks{Event: func(e link.Event) {
		select {
		case texts <- e.Text:
		default:
		}
	}})
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	until := func(what string, most time.Duration, ok func() bool) {
		t.Helper()
		for end := time.Now().Add(most); time.Now().Before(end); time.Sleep(50 * time.Millisecond) {
			if ok() {
				return
			}
		}
		t.Fatal(what, "did not happen")
	}
	// Commands may get lost, people press again
	again := func(what string, f func() error) {
		t.Helper()
		var err error
		for range 4 {
			if err = f(); err == nil {
				return
			}
		}
		t.Error(what, err)
	}
	until("connection", 20*time.Second, func() bool { return l.Ready() == nil })

	if err := l.ReadSettings(); err != nil {
		t.Fatal(err)
	}
	until("settings", 60*time.Second, func() bool { return !l.Settings().Reading })
	s := l.Settings()
	if s.Problem != "" || len(s.List) < 1000 || len(s.List) < s.Count {
		t.Fatalf("%d of %d settings: %s", len(s.List), s.Count, s.Problem)
	}
	again("set", func() error { return l.Set("BATT_CAPACITY", 1300) })
	again("set", func() error { return l.Set("ATC_ANG_RLL_P", 5.125) })
	if s = l.Settings(); s.List["BATT_CAPACITY"].Value != 1300 || s.List["ATC_ANG_RLL_P"].Value != 5.125 {
		t.Error("not changed:", s.List["BATT_CAPACITY"], s.List["ATC_ANG_RLL_P"])
	}
	for name, v := range map[string]float64{"NO_SUCH_THING": 1, "BATT_CAPACITY": 1.5, "ATC_ANG_RLL_P": math.NaN()} {
		if l.Set(name, v) == nil {
			t.Error("took", name, v)
		}
	}

	again("check", func() error { return l.Do("check") })
	again("level", func() error { return l.Do("level") })
	again("gyro", func() error { return l.Do("gyro") })
	again("compass", func() error { return l.Do("compass") })
	again("compass stop", func() error { return l.Do("compass-stop") })
	if l.Do("pose") == nil {
		t.Error("confirmed a position nobody asked for")
	}
	again("accelerometer", func() error { return l.Do("accelerometer") })
	until("first position", 20*time.Second, func() bool { return l.Pose() == 1 })
	if l.Do("launch") == nil {
		t.Error("the workbench launches rockets")
	}

	var list []link.StoredLog
	again("list", func() (err error) { list, err = l.StoredLogs(); return })
	if len(list) == 0 || list[0].Size < 10000 {
		t.Fatal("recordings:", list)
	}
	part := list[0]
	part.Size = min(part.Size, 300_000)
	got := make(chan []byte, 1)
	again("fetch", func() error { return l.Fetch(part, func(b []byte) error { got <- b; return nil }) })
	until("download", 90*time.Second, func() bool { return l.Fetching().Done })
	if f := l.Fetching(); f.Problem != "" || f.Have != part.Size {
		t.Fatalf("%+v", f)
	}
	files, _ := filepath.Glob(filepath.Join(dir, "logs", "*.BIN"))
	have := <-got
	original := []byte{}
	for _, f := range files {
		if b, _ := os.ReadFile(f); len(b) >= len(have) && bytes.Equal(b[:len(have)], have) {
			original = b
		}
	}
	if len(original) == 0 {
		t.Error("the download differs from the file on the card")
	}
	if log, _, _, err := flightlog.ReadOnBoard(bytes.NewReader(have)); err != nil || !log.Has("IMU 0") {
		t.Error("cannot read the download:", err)
	}
}
