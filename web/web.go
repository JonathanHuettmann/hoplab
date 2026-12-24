// SPDX-License-Identifier: GPL-3.0-or-later

// Package web contains the built user interface (npm run build).
package web

import "embed"

//go:embed all:dist
var Dist embed.FS
