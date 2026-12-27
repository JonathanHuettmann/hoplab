// SPDX-License-Identifier: GPL-3.0-or-later

package server

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"testing"

	"github.com/JonathanHuettmann/hoplab/internal/sim"
	"github.com/JonathanHuettmann/hoplab/parts"
)

const orkDesign = `<openrocket version="1.10" creator="OpenRocket"><rocket><name>Little one</name>
<motorconfiguration configid="a" default="true"/><subcomponents><stage><subcomponents><bodytube><length>0.4</length><radius>0.0125</radius>
<motormount><motor configid="a"><manufacturer>Klima</manufacturer><designation>D9</designation><diameter>0.018</diameter><length>0.07</length></motor></motormount>
<subcomponents><masscomponent><name>Payload</name><mass>0.03</mass><packedlength>0.05</packedlength></masscomponent>
<masscomponent><name>Ballast</name><mass>0.012</mass></masscomponent></subcomponents></bodytube></subcomponents></stage></subcomponents></rocket>
<simulations><simulation status="uptodate"><conditions><configid>a</configid></conditions><flightdata maxaltitude="70" maxvelocity="35"/></simulation></simulations></openrocket>`

func TestOpenRocket(t *testing.T) {
	t.Setenv("XDG_CONFIG_HOME", t.TempDir())
	send := func(query, body string) (int, Import) {
		w := do(t, "POST", "/api/openrocket?"+query, body, map[string]string{"X-HopLab": "1"})
		var i Import
		json.Unmarshal(w.Body.Bytes(), &i)
		return w.Code, i
	}
	code, i := send("", orkDesign)
	if code != http.StatusOK || i.Design.Name != "Little one" || len(i.Masses) != 1 || i.Masses[0] != 0 || len(i.Fit.Options) == 0 || i.Project != nil {
		t.Fatalf("%d %+v", code, i)
	}
	if _, i = send("masses=", orkDesign); len(i.Masses) != 0 {
		t.Error("the choice of masses was ignored", i.Masses)
	}
	code, i = send("masses=0,1&take=motor", orkDesign)
	if code != http.StatusOK || i.Project == nil || len(i.Project.Payload) != 2 {
		t.Fatalf("%d %+v", code, i)
	}
	if p := i.Project.Payload[0]; p.Name != "Payload" || p.Mass != 30 || p.Height != 50 {
		t.Errorf("%+v", p)
	}
	if _, prog, _, issues := i.Project.flight(); blocked(issues) || !prog.OK() {
		t.Error("the project must not fly", issues, prog.Issues)
	}
	for query, body := range map[string]string{"": "nonsense", "take=moon": orkDesign} {
		if code, _ := send(query, body); code != http.StatusBadRequest {
			t.Error(query, code)
		}
	}
}

// Flies what HopLab offers for designs from OpenRocket:
// HOPLAB_ORK='designs/*.ork' HOPLAB_FLIGHTS=10 go test -timeout 0 -v -run TestFlyOpenRocket ./internal/server
func TestFlyOpenRocket(t *testing.T) {
	files, _ := filepath.Glob(os.Getenv("HOPLAB_ORK"))
	n, _ := strconv.Atoi(os.Getenv("HOPLAB_FLIGHTS"))
	if len(files) == 0 || n == 0 {
		t.Skip("set HOPLAB_ORK and HOPLAB_FLIGHTS")
	}
	t.Setenv("XDG_CONFIG_HOME", t.TempDir())
	parts.Load(parts.Dir())
	done := map[string]bool{}
	for _, f := range files {
		data, _ := os.ReadFile(f)
		first, err := openRocket(data, "", nil, false, "")
		if err != nil {
			t.Log(f, err)
			continue
		}
		for _, o := range first.Fit.Options {
			key := fmt.Sprintf("%+v %v", o.Rocket, first.Fit.Payload)
			if done[key] {
				continue
			}
			done[key] = true
			out, err := openRocket(data, "", nil, false, o.ID)
			if err != nil {
				t.Error(f, err)
				continue
			}
			base, _, _, issues := out.Project.flight()
			if blocked(issues) {
				t.Error(f, o.ID, issues)
				continue
			}
			var jobs []sim.Job
			for i := range n {
				jobs = append(jobs, sim.Job{Flight: &sim.Flight{Case: base.Case.Vary(uint64(i+1), 4), Values: base.Values, Scripts: base.Scripts}})
			}
			ends, height := map[string]int{}, 0.
			sim.RunAll(context.Background(), jobs, 0, func(_ int, x sim.Result) { ends[x.Outcome]++; height += x.Apogee / float64(n) })
			t.Logf("%-28.28s %-7s %-26s %v large=%v flaps=%v calculated %.0f m, flew %.0f m %v", out.Design.Name, o.ID, o.Motors, o.Rocket.Airframe, o.Rocket.Large, o.Rocket.Flaps, o.Height, height, ends)
		}
	}
}
