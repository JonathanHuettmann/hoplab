// SPDX-License-Identifier: GPL-3.0-or-later

package wind

import (
	"math"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestParse(t *testing.T) {
	nan := math.NaN()
	for line, want := range map[string]Reading{
		"wind=3.4 dir=270":           {3.4, 270},
		"dir = -90, WIND = 0":        {0, 270},
		"temp=20\nwind=1.5\n":        {1.5, nan},
		"$WIMWV,214.8,R,10.0,N,A*1D": {10 * 1852. / 3600, 214.8},
		"$WIMWV,,R,3.6,K,A":          {1, nan},
		"$WIMWV,214.8,R,10.0,N,A*1C": {-1, 0}, // checksum
		"$WIMWV,214.8,R,10.0,N,V":    {-1, 0}, // sensor says invalid
		"wind=-1":                    {-1, 0},
		"wind=900":                   {-1, 0},
		"wind=NaN":                   {-1, 0},
		"windy":                      {-1, 0},
		"":                           {-1, 0},
		"$":                          {-1, 0},
		"<html><p>wind=" + strings.Repeat("9", 400): {-1, 0},
	} {
		r, ok := Parse(line)
		if ok != (want.Speed >= 0) {
			t.Errorf("%.40q: ok %v", line, ok)
		} else if ok && (math.Abs(r.Speed-want.Speed) > .001 || math.IsNaN(r.From) != math.IsNaN(want.From) || !math.IsNaN(want.From) && math.Abs(r.From-want.From) > .001) {
			t.Errorf("%q: %+v, want %+v", line, r, want)
		}
	}
}

func TestState(t *testing.T) {
	s := &Sensor{at: "x"}
	if st := s.State(); st.Connected || st.From != nil {
		t.Errorf("%+v", st)
	}
	for _, r := range []Reading{{2, 350}, {4, 10}, {2, 350}} {
		s.add(r)
	}
	st := s.State()
	if !st.Connected || math.Abs(st.Mean-8./3) > .001 || st.Gust != 4 || st.From == nil || math.Abs(*st.From) > .1 && math.Abs(*st.From-360) > .1 {
		t.Errorf("%+v %v", st, *st.From)
	}
	if st.Aloft <= st.Mean*1.3 {
		t.Errorf("wind up there %v is hardly more than %v at the ground", st.Aloft, st.Mean)
	}
	s.list[0].at = time.Now().Add(-2 * time.Minute)
	if st := s.State(); st.Mean != 3 {
		t.Errorf("old readings count: %+v", st)
	}
}

func TestHTTP(t *testing.T) {
	web := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/wind" {
			w.Write([]byte("wind=5.1 dir=90\n"))
		}
	}))
	defer web.Close()
	s, err := HTTP(strings.TrimPrefix(web.URL, "http://"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	for i := 0; !s.State().Connected; i++ {
		if time.Sleep(50 * time.Millisecond); i > 60 {
			t.Fatalf("%+v", s.State())
		}
	}
	if st := s.State(); st.Now != 5.1 || *st.From < 89 || *st.From > 91 {
		t.Errorf("%+v", st)
	}
	for _, bad := range []string{"", "8.8.8.8", "example.com:80", "192.168.1.1:0"} {
		if s, err := HTTP(bad); err == nil {
			s.Close()
			t.Errorf("accepted %q", bad)
		}
	}
}
