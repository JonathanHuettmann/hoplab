// SPDX-License-Identifier: GPL-3.0-or-later

// Package openrocket reads designs from OpenRocket (.ork) and finds rockets of HopLab that do the same job and land.
package openrocket

import (
	"archive/zip"
	"bytes"
	"compress/gzip"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"math"
	"path"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"github.com/JonathanHuettmann/hoplab/internal/rocket"
)

const (
	maxFile  = 200 << 20 // unpacked, long simulations make large files
	maxNodes = 200_000
	maxDepth = 100
)

// Design is what HopLab reads from a file of OpenRocket.
type Design struct {
	Name     string          `json:"name"`
	Designer string          `json:"designer"`
	Program  string          `json:"program"`  // that wrote the file
	Length   float64         `json:"length"`   // mm
	Diameter float64         `json:"diameter"` // mm
	Stages   int             `json:"stages"`
	Pods     bool            `json:"pods"` // boosters or pods at the side
	Configs  []Configuration `json:"configs"`
	Config   string          `json:"config"` // the one the rest is about
	Motors   []Mounted       `json:"motors"`
	Masses   []Mass          `json:"masses"`

	// From a simulation OpenRocket stored in the file, 0 without one
	Height   float64 `json:"height"`   // m
	Speed    float64 `json:"speed"`    // m/s
	Weight   float64 `json:"weight"`   // g at launch
	Outdated bool    `json:"outdated"` // the design has changed since
}

// Configuration is a choice of motors for the same rocket.
type Configuration struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// Mounted is one kind of motor in one place.
type Mounted struct {
	Maker    string  `json:"maker"`
	Name     string  `json:"name"`
	Diameter float64 `json:"diameter"` // mm
	Count    int     `json:"count"`

	curve *rocket.Motor // from the file, nil without one
}

// Mass is a mass component. It may be the payload.
type Mass struct {
	Name    string  `json:"name"`
	Mass    float64 `json:"mass"`   // g
	Length  float64 `json:"length"` // mm
	Payload bool    `json:"payload"`
}

type node struct {
	name  string
	attr  map[string]string
	text  string
	child []*node
}

func (n *node) sub(name string) *node {
	if n != nil {
		for _, c := range n.child {
			if c.name == name {
				return c
			}
		}
	}
	return nil
}

func (n *node) get(name string) string {
	if c := n.sub(name); c != nil {
		return c.text
	}
	return ""
}

// num reads a number. OpenRocket writes "auto 0.0275" where a size follows from its neighbours.
func (n *node) num(name string) float64 { return number(strings.TrimPrefix(n.get(name), "auto ")) }

func number(s string) float64 {
	v, err := strconv.ParseFloat(strings.TrimSpace(s), 64)
	if err != nil || math.IsNaN(v) || math.IsInf(v, 0) {
		return 0
	}
	return v
}

// skip lists what is large and not needed. Of the data points only the first one counts, it has the mass at launch.
var skip = []string{"appearance", "insideappearance", "event", "photostudio", "docprefs", "finpoints"}

func tree(r io.Reader) (*node, error) {
	d := xml.NewDecoder(r)
	root := &node{}
	stack, count := []*node{root}, 0
	for {
		t, err := d.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, err
		}
		top := stack[len(stack)-1]
		switch t := t.(type) {
		case xml.StartElement:
			name := t.Name.Local
			if slices.Contains(skip, name) || name == "datapoint" && top.sub("datapoint") != nil {
				if err := d.Skip(); err != nil {
					return nil, err
				}
				continue
			}
			if count++; count > maxNodes || len(stack) > maxDepth {
				return nil, errors.New("the design is too large")
			}
			n := &node{name: name, attr: map[string]string{}}
			for _, a := range t.Attr {
				n.attr[a.Name.Local] = a.Value
			}
			top.child = append(top.child, n)
			stack = append(stack, n)
		case xml.EndElement:
			top.text = strings.TrimSpace(top.text)
			stack = stack[:len(stack)-1]
		case xml.CharData:
			if len(top.text) < 1<<16 {
				top.text += string(t)
			}
		}
	}
	return root, nil
}

func unpack(r io.Reader) ([]byte, error) {
	d, err := io.ReadAll(io.LimitReader(r, maxFile+1))
	if err == nil && len(d) > maxFile {
		err = errors.New("the unpacked file is too large")
	}
	return d, err
}

// Read reads a .ork file, packed or not. config chooses one of its motor configurations, empty for the default.
func Read(data []byte, config string) (*Design, error) {
	curves := map[string]*rocket.Motor{}
	switch {
	case bytes.HasPrefix(data, []byte("PK")):
		z, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
		if err != nil {
			return nil, errors.New("this file is damaged")
		}
		var design []byte
		for i, f := range z.File {
			dir, base := path.Split(f.Name)
			ext := strings.ToLower(path.Ext(base))
			curve := strings.HasSuffix(dir, "thrustcurves/") && ext == ".rse" && len(curves) < 100 && f.UncompressedSize64 < 1<<20
			if i > 2000 || !curve && (ext != ".ork" || design != nil) {
				continue
			}
			r, err := f.Open()
			if err != nil {
				return nil, errors.New("this file is damaged")
			}
			d, err := unpack(r)
			r.Close()
			switch {
			case err != nil && !curve:
				return nil, err
			case err != nil:
			case curve:
				if m := readRSE(d); m != nil {
					curves[strings.TrimSuffix(base, path.Ext(base))] = m
				}
			default:
				design = d
			}
		}
		if data = design; data == nil {
			return nil, errors.New("this is not an OpenRocket design")
		}
	case bytes.HasPrefix(data, []byte{0x1f, 0x8b}):
		g, err := gzip.NewReader(bytes.NewReader(data))
		if err != nil {
			return nil, errors.New("this file is damaged")
		}
		if data, err = unpack(g); err != nil {
			return nil, err
		}
	}
	doc, err := tree(bytes.NewReader(data))
	if err != nil {
		return nil, fmt.Errorf("this is not a readable OpenRocket design: %w", err)
	}
	file := doc.sub("openrocket")
	if file.sub("rocket") == nil {
		return nil, errors.New("this is not an OpenRocket design")
	}
	d := design(file, curves, config)
	for i := 0; len(d.Motors) == 0 && config == "" && i < len(d.Configs); i++ { // the default one is often empty
		d = design(file, curves, d.Configs[i].ID)
	}
	return d, nil
}

func design(file *node, curves map[string]*rocket.Motor, config string) *Design {
	r := file.sub("rocket")
	d := &Design{Name: short(r.get("name"), 60), Designer: short(r.get("designer"), 60), Program: short(file.attr["creator"], 60), Configs: []Configuration{}, Motors: []Mounted{}, Masses: []Mass{}}
	off := map[string]bool{} // stages that are switched off in a configuration
	standard := ""
	for _, c := range r.child {
		id := c.attr["configid"]
		if c.name != "motorconfiguration" || id == "" {
			continue
		}
		d.Configs = append(d.Configs, Configuration{ID: id, Name: c.get("name")})
		if c.attr["default"] == "true" {
			standard = id
		}
		for _, s := range c.child {
			if s.name == "stage" && s.attr["active"] == "false" {
				off[id+"/"+s.attr["number"]] = true
			}
		}
	}
	known := func(id string) bool {
		return slices.ContainsFunc(d.Configs, func(c Configuration) bool { return c.ID == id })
	}
	if d.Config = config; !known(config) {
		if d.Config = standard; standard == "" && len(d.Configs) > 0 {
			d.Config = d.Configs[0].ID
		}
	}
	all := map[string][]Mounted{} // by configuration
	stage := -1
	var walk func(n *node, count int, side bool)
	walk = func(n *node, count int, side bool) {
		switch n.name {
		case "stage", "parallelstage", "booster":
			if stage++; !off[d.Config+"/"+strconv.Itoa(stage)] {
				d.Stages++
			}
			side = side || n.name != "stage"
		case "podset":
			side = true
		case "nosecone", "bodytube", "transition":
			if !side && !off[d.Config+"/"+strconv.Itoa(stage)] {
				d.Length += 1000 * n.num("length")
				d.Diameter = math.Max(d.Diameter, 2000*math.Max(n.num("radius"), math.Max(n.num("aftradius"), n.num("foreradius"))))
			}
		case "masscomponent":
			if m := 1000 * n.num("mass"); m > 0 && m < 1e6 && len(d.Masses) < 40 {
				name := short(n.get("name"), 30)
				d.Masses = append(d.Masses, Mass{Name: name, Mass: round(m), Length: round(1000 * math.Max(0, n.num("packedlength"))), Payload: n.get("masscomponenttype") == "payload" || isPayload.MatchString(name)})
			}
		}
		d.Pods = d.Pods || side
		count = min(1000, count*clusters(n.get("clusterconfiguration"))*max(1, int(n.num("instancecount"))))
		if mount := n.sub("motormount"); mount != nil {
			for _, m := range mount.child {
				id := m.attr["configid"]
				if m.name != "motor" || off[id+"/"+strconv.Itoa(stage)] || len(all[id]) > 50 {
					continue
				}
				x := Mounted{Maker: short(m.get("manufacturer"), 40), Name: short(m.get("designation"), 40), Diameter: round(1000 * m.num("diameter")), Count: count, curve: curves[m.get("digest")]}
				same := slices.IndexFunc(all[id], func(o Mounted) bool { return o.Maker == x.Maker && o.Name == x.Name })
				if same >= 0 {
					all[id][same].Count += count
				} else {
					all[id] = append(all[id], x)
				}
			}
		}
		if s := n.sub("subcomponents"); s != nil {
			for _, c := range s.child {
				walk(c, count, side)
			}
		}
	}
	walk(r, 1, false)
	d.Length, d.Diameter = math.Round(d.Length), round(d.Diameter)
	d.Motors = append(d.Motors, all[d.Config]...)
	for i, c := range d.Configs {
		var names []string
		for _, m := range all[c.ID] {
			names = append(names, m.String())
		}
		motors := strings.Join(names, ", ")
		if d.Configs[i].Name = short(c.Name, 60); c.Name == "" || strings.ContainsAny(c.Name, "[]{}") { // a pattern that OpenRocket fills in
			d.Configs[i].Name = motors
		}
	}
	d.Configs = slices.DeleteFunc(d.Configs, func(c Configuration) bool { return len(all[c.ID]) == 0 })
	d.flight(file.sub("simulations"))
	return d
}

// flight looks for what OpenRocket calculated for the chosen motors.
func (d *Design) flight(sims *node) {
	if sims == nil {
		return
	}
	for _, s := range sims.child {
		f := s.sub("flightdata")
		if f == nil || s.sub("conditions").get("configid") != d.Config {
			continue
		}
		h, old := number(f.attr["maxaltitude"]), s.attr["status"] == "outdated"
		if h <= 0 || h > 1e6 || d.Height > 0 && (old || !d.Outdated) {
			continue // the first one that is up to date
		}
		d.Height, d.Speed, d.Outdated, d.Weight = math.Round(h), math.Round(number(f.attr["maxvelocity"])), old, 0
		b := f.sub("databranch")
		if b == nil {
			continue
		}
		i := slices.IndexFunc(strings.Split(b.attr["types"], ","), func(t string) bool { return strings.EqualFold(strings.TrimSpace(t), "mass") })
		if v := strings.Split(b.get("datapoint"), ","); i >= 0 && i < len(v) {
			d.Weight = math.Round(1000 * number(v[i]))
		}
	}
}

func (m Mounted) String() string {
	name := strings.TrimSpace(m.Maker + " " + m.Name)
	if m.Count > 1 {
		name = fmt.Sprintf("%d x %s", m.Count, name)
	}
	return name
}

var isPayload = regexp.MustCompile(`(?i)payload|cansat|satellite|nutzlast`)

var stars = map[string]int{"double": 2, "3-star": 4, "4-star": 5, "5-star": 6, "6-star": 7, "9-grid": 9, "9-star": 9}

// clusters returns how many tubes a cluster has: "4-ring" and "4-row" have four, a star has one more in the middle.
func clusters(name string) int {
	if n, ok := stars[name]; ok {
		return n
	}
	n, _ := strconv.Atoi(strings.SplitN(name, "-", 2)[0])
	return max(1, min(n, 20))
}

func round(v float64) float64 { return math.Round(v*10) / 10 }

// short cleans a text from the file and keeps its beginning.
func short(s string, n int) string {
	r := []rune(strings.Join(strings.Fields(s), " "))
	return strings.TrimSpace(string(r[:min(n, len(r))]))
}

// readRSE reads the thrust curve OpenRocket packs into its files, in the format of RockSim. Nil if there is none to use.
func readRSE(data []byte) *rocket.Motor {
	doc, err := tree(bytes.NewReader(data))
	if err != nil {
		return nil
	}
	e := doc.sub("engine-database").sub("engine-list").sub("engine")
	if e == nil {
		return nil
	}
	m := &rocket.Motor{Name: short(e.attr["mfg"]+" "+e.attr["code"], 40), Diameter: number(e.attr["dia"]), Length: number(e.attr["len"]), Propellant: number(e.attr["propWt"]), Mass: number(e.attr["initWt"]), Curve: [][2]float64{{0, 0}}}
	for _, p := range e.sub("data").all() {
		t, f, last := number(p.attr["t"]), number(p.attr["f"]), m.Curve[len(m.Curve)-1][0]
		if t <= last || f < 0 || len(m.Curve) > 900 {
			continue
		}
		m.Curve = append(m.Curve, [2]float64{t, f})
	}
	for len(m.Curve) > 1 && m.Curve[len(m.Curve)-1][1] == 0 {
		m.Curve = m.Curve[:len(m.Curve)-1]
	}
	for i := 1; i < len(m.Curve); i++ { // zero marks the end of the curve
		m.Curve[i][1] = math.Max(.01, m.Curve[i][1])
	}
	m.Curve = append(m.Curve, [2]float64{m.Curve[len(m.Curve)-1][0] + .005, 0})
	if len(m.Curve) < 4 || m.Diameter <= 0 || m.Length <= 0 || m.Propellant <= 0 || m.Mass < m.Propellant || m.Mass > 5000 {
		return nil
	}
	return m
}

func (n *node) all() []*node {
	if n == nil {
		return nil
	}
	return n.child
}
