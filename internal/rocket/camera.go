// SPDX-License-Identifier: GPL-3.0-or-later

package rocket

import (
	"fmt"
	"math"
)

// The camera ring sits between payload bay and nose. Two cameras of the same kind look out on opposite sides: one straight
// to the horizon, the other through a 45 degree mirror down along the body. Both sit behind the same wedge-shaped hood, so
// the drag is the same on both sides.
const (
	CameraRing     = 34.0 // mm, how much longer the rocket gets
	CameraRingMass = 30.0 // g: 22 g of printed parts as web/src/make/cad.ts computes them, the rest mirror, screws and glue
	CameraDrag     = 5e-4 // m², both hoods. Estimated: 12 cm² of frontal area, wedge
	cameraHeight   = 21.5 // mm of space for a camera
	highRingMass   = 60.0 // g, estimated
)

// Camera is a camera small enough to have known dimensions, in mm. Depth points along the view.
type Camera struct {
	Name   Text    `json:"-"`
	Mass   float64 `json:"-"` // g, with cable and memory card
	Width  float64 `json:"width"`
	Height float64 `json:"height"`
	Depth  float64 `json:"depth"`
}

// Fits tells whether two of them fit back to back into a tube with this inner radius in mm.
func (c Camera) Fits(inner float64) bool {
	return c.Height <= cameraHeight && math.Hypot(c.Width/2, c.Depth+1) <= inner-1
}

// addCameras puts the ring on top of the payload bay and lifts everything above that.
func (r *Report) addCameras(c Config, cam *Camera, top, inner, ring float64) {
	if c.Camera == "" {
		return
	}
	for i := range r.Parts {
		if p := &r.Parts[i]; p.Height > top {
			p.Height += CameraRing
		}
	}
	mass, name := 0., Text{"Cameras", "Kameras"}
	switch {
	case cam == nil:
		r.add("error", "build", "Die Kamera "+c.Camera+" fehlt, oder in ihrer Teiledatei fehlen die Maße.", "The camera "+c.Camera+" is missing, or its part file lacks the dimensions.")
	case !cam.Fits(inner):
		mass, name = 2*cam.Mass, cam.Name
		r.add("error", "build", fmt.Sprintf("Zwei Kameras %s passen nicht nebeneinander in den Kameraring.", cam.Name.DE), fmt.Sprintf("Two cameras %s do not fit into the camera ring side by side.", cam.Name.EN))
	default:
		mass, name = 2*cam.Mass, cam.Name
	}
	r.Parts = append(r.Parts, Part{Text{"Camera ring with mirror", "Kameraring mit Spiegel"}, ring, top + CameraRing/2, CameraRing / 1000, "cameras"},
		Part{Text{"2 x " + name.EN, "2 x " + name.DE}, mass, top + CameraRing/2, .02, "cameras"})
}
