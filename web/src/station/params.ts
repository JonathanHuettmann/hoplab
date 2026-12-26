// SPDX-License-Identifier: GPL-3.0-or-later
/** Settings files: lines like NAME,1.5 or NAME 1.5 as Mission Planner writes them, or 1 1 NAME 1.5 9 from QGroundControl. */
export function readParams(text: string): Record<string, number> {
  const out: Record<string, number> = {}
  for (const l of text.split(/\r?\n/)) {
    const m = /^\s*(?:\d+\s+\d+\s+)?([A-Z][A-Z0-9_]{1,15})\s*[,\s=]\s*(-?[\d.]+(?:e[-+]?\d+)?)(?:\s+\d+)?\s*(?:[#,;@].*)?$/i.exec(l)
    if (m && Number.isFinite(+m[2])) out[m[1].toUpperCase()] = +m[2]
  }
  return out
}
