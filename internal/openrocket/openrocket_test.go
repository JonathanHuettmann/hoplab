// SPDX-License-Identifier: GPL-3.0-or-later

package openrocket

import (
	"archive/zip"
	"bytes"
	"compress/gzip"
	"fmt"
	"slices"
	"strings"
	"testing"

	"github.com/JonathanHuettmann/hoplab/parts"
)

// Written for this test. OpenRocket's own examples are not part of HopLab.
const small = `<?xml version='1.0' encoding='utf-8'?>
<openrocket version="1.10" creator="OpenRocket 24.12">
 <rocket><name>Test  rocket</name><designer>HopLab</designer>
  <motorconfiguration configid="empty" default="true"/>
  <motorconfiguration configid="a"><name>[{motors}]</name><stage number="0" name="Sustainer" active="true"/></motorconfiguration>
  <motorconfiguration configid="b"><name>Big one</name></motorconfiguration>
  <subcomponents><stage><name>Sustainer</name><subcomponents>
   <nosecone><length>0.1</length><aftradius>auto 0.0125</aftradius></nosecone>
   <bodytube><length>0.4</length><radius>0.0125</radius><subcomponents>
    <innertube><length>0.07</length><clusterconfiguration>%s</clusterconfiguration>
     <motormount>
      <motor configid="a"><manufacturer>Klima</manufacturer><digest>x</digest><designation>D9</designation><diameter>0.018</diameter><length>0.07</length></motor>
      <motor configid="b"><manufacturer>Nobody</manufacturer><digest>curve</digest><designation>E12</designation><diameter>0.024</diameter><length>0.07</length></motor>
     </motormount></innertube>
    <masscomponent><name>My  CanSat</name><mass>0.08</mass><packedlength>0.04</packedlength><masscomponenttype>masscomponent</masscomponenttype></masscomponent>
    <masscomponent><name>Wadding</name><mass>0.002</mass><packedlength>0.03</packedlength></masscomponent>
   </subcomponents></bodytube></subcomponents></stage></subcomponents></rocket>
 <simulations>
  <simulation status="outdated"><conditions><configid>a</configid></conditions><flightdata maxaltitude="500" maxvelocity="90"/></simulation>
  <simulation status="uptodate"><conditions><configid>a</configid></conditions><flightdata maxaltitude="60.4" maxvelocity="31">
   <databranch name="x" types="Time,Altitude,Mass"><datapoint>0,0,0.25</datapoint><datapoint>1,9,0.2</datapoint></databranch></flightdata></simulation>
 </simulations></openrocket>`

const rse = `<engine-database><engine-list><engine mfg="Nobody" code="E12" dia="24" len="70" initWt="60" propWt="32"><data>
<eng-data t="0" f="0"/><eng-data t="0.2" f="25"/><eng-data t="0.2" f="26"/><eng-data t="1" f="12"/><eng-data t="2.4" f="11"/><eng-data t="2.5" f="0"/></data></engine></engine-list></engine-database>`

func design1(cluster string) []byte { return fmt.Appendf(nil, small, cluster) }

func packed(t testing.TB, files ...string) []byte {
	var b bytes.Buffer
	z := zip.NewWriter(&b)
	for i := 0; i < len(files); i += 2 {
		w, err := z.Create(files[i])
		if err != nil {
			t.Fatal(err)
		}
		w.Write([]byte(files[i+1]))
	}
	z.Close()
	return b.Bytes()
}

func TestRead(t *testing.T) {
	var g bytes.Buffer
	w := gzip.NewWriter(&g)
	w.Write(design1("3-ring"))
	w.Close()
	for name, data := range map[string][]byte{"plain": design1("3-ring"), "gzip": g.Bytes(), "zip": packed(t, "rocket.ork", string(design1("3-ring")))} {
		d, err := Read(data, "")
		if err != nil {
			t.Fatal(name, err)
		}
		if d.Name != "Test rocket" || d.Length != 500 || d.Diameter != 25 || d.Stages != 1 || d.Pods {
			t.Errorf("%s: %+v", name, d)
		}
		if d.Config != "a" || len(d.Configs) != 2 || d.Configs[0].Name != "3 x Klima D9" || d.Configs[1].Name != "Big one" {
			t.Errorf("%s: configurations %q %+v", name, d.Config, d.Configs)
		}
		if len(d.Motors) != 1 || d.Motors[0].Count != 3 || d.Motors[0].Diameter != 18 {
			t.Errorf("%s: motors %+v", name, d.Motors)
		}
		if d.Height != 60 || d.Speed != 31 || d.Weight != 250 || d.Outdated {
			t.Errorf("%s: flight %v %v %v %v", name, d.Height, d.Speed, d.Weight, d.Outdated)
		}
		if !slices.Equal(d.Masses, []Mass{{"My CanSat", 80, 40, true}, {"Wadding", 2, 30, false}}) {
			t.Errorf("%s: masses %+v", name, d.Masses)
		}
	}
	for _, bad := range [][]byte{nil, []byte("PK"), {0x1f, 0x8b}, []byte("<a/>"), []byte("<openrocket>"), packed(t, "x.txt", "hello"), []byte(strings.Repeat("<a>", 200))} {
		if _, err := Read(bad, ""); err == nil {
			t.Errorf("%.20q was read", bad)
		}
	}
}

func TestClusters(t *testing.T) {
	for name, n := range map[string]int{"": 1, "single": 1, "double": 2, "3-row": 3, "4-ring": 4, "3-star": 4, "6-star": 7, "9-grid": 9, "9-star": 9} {
		if got := clusters(name); got != n {
			t.Errorf("%q: %d, want %d", name, got, n)
		}
	}
}

func TestFind(t *testing.T) {
	list, err := parts.Load("")
	if len(err) > 0 {
		t.Fatal(err)
	}
	d, _ := Read(design1("double"), "")
	f := Find(d, d.Masses[:1], list)
	if len(f.Options) == 0 || f.Dropped || len(f.Unknown) > 0 {
		t.Fatalf("%+v", f)
	}
	if o := f.Options[0]; o.ID != SameMotor || !o.Same || o.Rocket.Motor != "d9" || o.Rocket.Count != 2 {
		t.Errorf("%+v", o)
	}
	for _, o := range f.Options {
		if o.ID == SameHeight && (o.Height < 40 || o.Height > 90) {
			t.Errorf("%.0f m instead of 60", o.Height)
		}
	}
	// Nothing carries a payload like this, so the rockets come without it
	if f := Find(d, []Mass{{"Anvil", 5000, 300, true}}, list); !f.Dropped || len(f.Options) == 0 || len(f.Payload) != 0 {
		t.Errorf("%+v", f)
	}
}

// A motor HopLab does not know comes along with its thrust curve.
func TestOwnMotor(t *testing.T) {
	list, _ := parts.Load("")
	data := packed(t, "rocket.ork", string(design1("single")), "thrustcurves/curve.rse", rse)
	d, err := Read(data, "b")
	if err != nil || len(d.Motors) != 1 || d.Motors[0].curve == nil || d.Height != 0 {
		t.Fatalf("%+v %v", d, err)
	}
	f := Find(d, nil, list)
	if len(f.Options) != 1 || f.Options[0].Rocket.Motor != "or-nobody-e12" {
		t.Fatalf("%+v", f)
	}
	dir := t.TempDir()
	for range 2 { // importing the same file again changes nothing
		if err := f.Options[0].Store(dir); err != nil {
			t.Fatal(err)
		}
	}
	list, _ = parts.Load(dir)
	m := parts.Find(list, parts.SolidMotor, "or-nobody-e12")
	if m == nil || m.Motor.Propellant != 32 || m.Motor.Diameter != 24 || len(m.Motor.Curve) != len(d.Motors[0].curve.Curve) {
		t.Fatalf("%+v", m)
	}
	// The same motor imported by hand is found again, whatever the file calls its maker
	for _, m := range list {
		if m.ID == "or-nobody-e12" {
			m.Name.EN = "NB E12-4"
			if p := known([]parts.Part{m}, Mounted{Maker: "Nobody", Name: "E12", Diameter: 24}); p == nil {
				t.Error("own motor not found")
			}
		}
	}
	// Without the curve there is nothing to calculate with
	d, _ = Read(design1("single"), "b")
	if f := Find(d, nil, list[:0]); !slices.Equal(f.Unknown, []string{"Nobody E12"}) {
		t.Errorf("%+v", f)
	}
}

func FuzzRead(f *testing.F) {
	f.Add(design1("double"))
	f.Add(packed(f, "rocket.ork", string(design1("single")), "thrustcurves/curve.rse", rse))
	f.Add([]byte(rse))
	f.Fuzz(func(t *testing.T, data []byte) {
		readRSE(data)
		if d, err := Read(data, ""); err == nil && (d == nil || d.Motors == nil) {
			t.Fatal("neither a design nor an error")
		}
	})
}
