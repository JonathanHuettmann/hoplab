// SPDX-License-Identifier: GPL-3.0-or-later
// Live numbers that glide. All windows share one request, about eight times a second, for the last seconds of the values
// they show. Between two measurements the number moves evenly, a moment behind. Nothing is made up: across a gap it waits.
import { get } from '../api'
import { Clock } from '../playhead'

type Points = [t: number, v: number][]
type Follower = { keys: string[]; draw: (t: number) => void }

const EVERY = 120, BACK = 4 // ms between requests, s of data
let flight = '', newest = NaN, timer = 0, frame = 0, round = 0
let clock = new Clock(), points = new Map<string, Points>(), lags = new Map<string, number>()
const followers = new Set<Follower>()

async function ask(mine: number) {
  const keys = [...new Set([...followers].flatMap(f => f.keys))].slice(0, 40)
  if (keys.length) try {
    const d = await get<{ to: number; curves: Record<string, Points> }>(`flights/${flight}/curves?${keys.map(k => 'key=' + encodeURIComponent(k)).join('&')}&last=${BACK}&steps=5000`)
    if (mine !== round) return
    clock.add(newest, d.to); newest = d.to
    for (const k of keys) { const p = d.curves[k] ?? []; points.set(k, p); lags.set(k, lagOf(p)) }
  } catch { /* the page says when HopLab is gone */ }
  if (mine === round) timer = window.setTimeout(() => ask(mine), EVERY)
}
function tick() {
  frame = requestAnimationFrame(tick)
  const t = clock.now()
  followers.forEach(f => f.draw(t))
}

/** Calls draw with every picture while values of a flight are shown. Returns a function that ends it. */
export function follow(id: string, keys: string[], draw: (t: number) => void) {
  const f = { keys, draw }
  if (id !== flight || !followers.size) {
    flight = id; newest = NaN; clock = new Clock(); points = new Map(); lags = new Map()
    clearTimeout(timer); ask(++round)
  }
  followers.add(f)
  if (followers.size === 1) { cancelAnimationFrame(frame); tick() }
  return () => { followers.delete(f); if (!followers.size) { round++; clearTimeout(timer); cancelAnimationFrame(frame) } }
}
/** Value at a moment, undefined if there is none in the last seconds. */
export const glide = (key: string, t: number, even = true) => { const p = points.get(key); return p?.length ? valueAt(p, t, even ? lags.get(key) ?? 0 : 0, even, /\.yaw$/.test(key)) : undefined }

/** How far behind a value has to stay so that its next measurement is already there: its longest pause, but at most a second. */
export const lagOf = (p: Points) => { let g = 0; for (let i = 1; i < p.length; i++) { const d = p[i][0] - p[i - 1][0]; if (d < 1.2) g = Math.max(g, d) } return Math.min(1, g) }

/** Even: between two measurements. Otherwise the last one. Angles in rad take the short way round. */
export function valueAt(p: Points, t: number, lag = 0, even = true, angle = false): number {
  t -= lag
  let lo = 0, hi = p.length - 1
  if (t <= p[0][0]) return p[0][1]
  if (t >= p[hi][0]) return p[hi][1]
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (p[m][0] <= t) lo = m; else hi = m }
  const [t0, a] = p[lo], [t1, b] = p[hi]
  if (!even || t1 - t0 > 1.2 || t1 <= t0) return a
  const k = (t - t0) / (t1 - t0)
  if (!angle) return a + (b - a) * k
  const x = a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k
  return Math.atan2(Math.sin(x), Math.cos(x))
}
