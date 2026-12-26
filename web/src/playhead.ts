// SPDX-License-Identifier: GPL-3.0-or-later
// Data from a rocket arrives in bursts and with gaps. The playhead moves through it evenly, a moment behind the newest
// sample. How far behind depends on the connection: just enough that it does not run dry.
import type { EnginePoint, Sample } from './api'

export class Playhead {
  t = NaN
  private lags: { at: number; lag: number }[] = []
  private arrived = 0
  private delay = 0.1

  /** New samples: `before` is the end of the track until now (NaN if empty), `end` the new one. All times in s. */
  add(now: number, before: number, end: number) {
    const gap = !(now - this.arrived < 1) || Number.isNaN(before)
    if (gap) this.lags = []
    this.arrived = now
    this.lags = [...this.lags.filter(l => l.at > now - 3), { at: now, lag: now - (gap ? end : before) }]
    this.delay = Math.max(...this.lags.map(l => l.lag)) + 0.02
  }

  /** Moves on by one picture and returns the time to show. */
  move(now: number, dt: number, end: number) {
    const off = now - this.delay - this.t
    if (!(Math.abs(off) < 1)) this.t += off || 0
    else this.t += dt * (1 + Math.min(0.3, Math.max(-0.3, off * 2)))
    if (Number.isNaN(this.t)) this.t = now - this.delay
    return (this.t = Math.min(this.t, end))
  }
}

/** A playhead that keeps its own time, so any number of windows can ask it in the same picture. */
export class Clock {
  private head = new Playhead()
  private last = NaN
  private end = NaN
  add(before: number, end: number) { this.head.add(performance.now() / 1000, before, end); this.end = end }
  now() {
    const at = performance.now() / 1000, dt = Number.isNaN(this.last) ? 0 : at - this.last
    if (Number.isNaN(this.end)) return NaN
    if (!(dt < 0.003) || Number.isNaN(this.last)) { this.last = at; this.head.move(at, Math.min(dt, 1), this.end) }
    return this.head.t
  }
}

const turn = (a: number, b: number, k: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k

/** The flight at any moment, between two samples if needed. */
export function sampleAt(track: Sample[], t: number): Sample | null {
  let lo = 0, hi = track.length - 1
  if (hi < 0) return null
  if (t <= track[0].t) return track[0]
  if (t >= track[hi].t) return track[hi]
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (track[m].t <= t) lo = m; else hi = m }
  const a = track[lo], b = track[hi], k = (t - a.t) / (b.t - a.t), mix = (x: number, y: number) => x + (y - x) * k
  if (b.t - a.t > 1) return a // a gap: do not invent a flight
  const engine = a.engine && b.engine && Object.fromEntries(Object.entries(a.engine).map(([k, v]) => { const w = b.engine![k as keyof EnginePoint]; return [k, Array.isArray(v) ? Array.isArray(w) ? v.map((x, i) => mix(x, w[i])) : v : mix(v as number, (w ?? v) as number)] })) as unknown as EnginePoint | undefined
  return { ...a, engine, t, height: mix(a.height, b.height), climb: mix(a.climb, b.climb), north: mix(a.north, b.north), east: mix(a.east, b.east), roll: turn(a.roll, b.roll, k), pitch: mix(a.pitch, b.pitch), yaw: turn(a.yaw, b.yaw, k) }
}
