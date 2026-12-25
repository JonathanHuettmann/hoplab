// SPDX-License-Identifier: GPL-3.0-or-later

// Package engines holds the key figures of the engines in this folder. The simulation reads the same file that the
// documentation and the drawing use.
package engines

import _ "embed"

//go:embed hybrid-80n/engine.json
var Hybrid80N []byte
