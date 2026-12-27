// SPDX-License-Identifier: GPL-3.0-or-later

package sim

import (
	"context"
	"fmt"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
	"time"

	"github.com/JonathanHuettmann/hoplab/internal/link"
	"github.com/JonathanHuettmann/hoplab/internal/onboard"
)

// The real ArduPilot takes our key over the cable and then ignores everybody else on the radio.
func TestKey(t *testing.T) {
	if os.Getenv("HOPLAB_FLY") == "" {
		t.Skip("set HOPLAB_FLY=1 to test with the simulator")
	}
	exe, err := Simulator(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	port := func() int {
		l, err := net.Listen("tcp4", "127.0.0.1:0")
		if err != nil {
			t.Fatal(err)
		}
		defer l.Close()
		return l.Addr().(*net.TCPAddr).Port
	}
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "a.parm"), []byte(onboard.CopterParams+"\nSERIAL1_PROTOCOL 2\n"), 0o644)
	usb, radio := port(), port()
	var ctx context.Context
	stop := func() {}
	start := func() {
		stop()
		x, cancel := context.WithCancel(t.Context())
		c := exec.CommandContext(x, exe, "--model", "quad", "--speedup", "1", "--defaults", "a.parm", "--serial0", fmt.Sprintf("tcp:%d", usb), "--serial1", fmt.Sprintf("tcp:%d", radio))
		c.Dir = dir
		if err := c.Start(); err != nil {
			t.Fatal(err)
		}
		ctx, stop = x, func() { cancel(); c.Wait() }
	}
	start()
	defer func() { stop() }()
	phrase := link.NewPhrase()
	cable, err := link.Cable(fmt.Sprintf("127.0.0.1:%d", usb), phrase, link.Hooks{})
	if err != nil {
		t.Fatal(err)
	}
	defer cable.Close()
	b, err := link.NewBridge(0, net.IPv4(127, 0, 0, 1))
	if err != nil {
		t.Fatal(err)
	}
	defer b.Close()
	go b.Serve(ctx, fmt.Sprintf("127.0.0.1:%d", radio), nil)
	over := func(phrase string) *link.Link {
		l, err := link.WiFi(b.Addr().String(), phrase, link.Hooks{})
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(l.Close)
		return l
	}
	ours, none, wrong := over(phrase), over(""), over(link.NewPhrase())
	all := map[string]*link.Link{"ours": ours, "none": none, "wrong": wrong}
	until := func(what string, ok func() bool) {
		t.Helper()
		for end := time.Now().Add(40 * time.Second); time.Now().Before(end); time.Sleep(50 * time.Millisecond) {
			if ok() {
				return
			}
		}
		for n, l := range all {
			t.Logf("%s: %+v", n, l.State())
		}
		t.Fatal(what, "did not happen")
	}
	hears := func(l *link.Link) bool { s := l.State(); return s.Connected && s.Echo >= 0 && s.Echo < 2.5 }
	until("everybody is heard without a key", func() bool { return hears(ours) && hears(none) && hears(wrong) && hears(cable) })
	if k := ours.State().Key; k != link.KeyNone {
		t.Errorf("key without a key: %q", k)
	}
	if ours.Protect(true) == nil {
		t.Error("sent the key by radio")
	}
	until("reading the settings", func() bool { cable.ReadSettings(); return len(cable.Settings().List) > 1000 })
	if err := cable.Protect(true); err != nil {
		t.Fatal(err)
	}
	until("only we are heard", func() bool { return hears(ours) && !hears(none) && !hears(wrong) && hears(cable) })
	until("everybody knows whose key it is", func() bool {
		return ours.State().Key == link.KeyOurs && none.State().Key == link.KeyOther && wrong.State().Key == link.KeyOther
	})
	if s := none.State(); !s.Connected || s.Time == 0 {
		t.Error("the data is no longer readable without the key")
	}
	// A command without the key must not arrive
	none.ReadSettings()
	time.Sleep(3 * time.Second)
	if n := len(none.Settings().List); n > 0 {
		t.Errorf("answered %d settings without the key", n)
	}
	// ArduPilot sets its clock for signatures a minute ahead with every start. We must still be heard after many of them.
	for i := range 4 {
		start()
		go b.Serve(ctx, fmt.Sprintf("127.0.0.1:%d", radio), nil)
		until("the restart", func() bool { s := ours.State(); return s.Connected && s.Time < 60 && s.Fix >= 3 })
		time.Sleep(3 * time.Second)
		s := ours.State()
		t.Logf("restart %d: last answer %.1f s ago", i+1, s.Echo)
		until("being heard after the restart", func() bool { return hears(ours) && !hears(none) })
	}
	until("the cable", func() bool { return hears(cable) && cable.Ready() == nil })
	if err := cable.Protect(false); err != nil {
		t.Fatal(err)
	}
	until("everybody is heard again", func() bool { return hears(ours) && hears(none) && hears(wrong) })
}
