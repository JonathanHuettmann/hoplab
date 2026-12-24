// SPDX-License-Identifier: GPL-3.0-or-later

// Package firmware carries the finished program of the sensor board. build.sh makes the files.
package firmware

import "embed"

//go:embed sensor-board-qtpy.uf2 sensor-board-pico.uf2 THIRD-PARTY.txt
var Files embed.FS
