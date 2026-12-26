// SPDX-License-Identifier: GPL-3.0-or-later
// The flight from above, in metres around the launch pad. Works without internet. A street map can be put under it.
import { useEffect, useRef, useState } from 'react'
import { useLang } from '../lang'
import { liveTime, useLive } from '../live'
import { sampleAt } from '../playhead'
import { towerOf } from '../project'
import { useStation, useTrack } from './data'

const EARTH = 40075016.686, DEGREE = 111319.49, KEY = 'hoplab-streets'
const rings = (half: number) => { const p = 10 ** Math.floor(Math.log10(half)), step = [0.2, 0.5, 1].map(m => m * p).find(s => half / s <= 4) ?? p; return Array.from({ length: Math.ceil((half * 1.6) / step) }, (_, i) => (i + 1) * step) }

export function MapPane() {
  const s = useStation(), { L, N } = useLang(), track = useTrack(), wind = useLive(l => l.wind), box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState([300, 200]), [view, setView] = useState<{ x: number; y: number; half: number } | null>(null), [streets, setStreets] = useState(() => { try { return localStorage.getItem(KEY) === '1' } catch { return false } })
  const [failed, setFailed] = useState(false), drag = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null)
  useEffect(() => { const o = new ResizeObserver(() => setSize([box.current?.clientWidth || 300, box.current?.clientHeight || 200])); o.observe(box.current!); return () => o.disconnect() }, [])
  useEffect(() => { setView(null) }, [s.id])
  // Live, the rocket moves evenly along its path, a moment behind, like in the 3D view
  const [, redraw] = useState(0), moving = s.live && track.length > 0
  useEffect(() => { if (!moving) return; const n = setInterval(() => redraw(i => i + 1), 60); return () => clearInterval(n) }, [moving])
  const t = s.at ?? (s.live ? liveTime() : null), at = t === null ? track.at(-1) ?? null : sampleAt(track, t), seen = t === null ? track : [...track.filter(p => p.t < t), ...(at ? [at] : [])]
  const tower = towerOf(s.project.rocket), far = Math.max(10, ...[...track, tower].map(p => Math.max(Math.abs(p.north), Math.abs(p.east)))) * 1.15
  const v = view ?? { x: 0, y: 0, half: far }, [w, h] = size, k = Math.min(w, h) / 2 / v.half // pixels per metre
  const X = (east: number) => w / 2 + (east - v.x) * k, Y = (north: number) => h / 2 - (north - v.y) * k
  const zoom = (f: number) => setView({ ...v, half: Math.min(20000, Math.max(2, v.half * f)) })
  // The browser only lets a page keep the wheel for itself if the listener says so
  const wheel = useRef(zoom); wheel.current = zoom
  useEffect(() => { const el = box.current!, f = (e: WheelEvent) => { e.preventDefault(); wheel.current(e.deltaY > 0 ? 1.15 : 1 / 1.15) }; el.addEventListener('wheel', f, { passive: false }); return () => el.removeEventListener('wheel', f) }, [])

  const o = s.origin, tiles: { key: string; x: number; y: number; size: number; url: string }[] = []
  if (o && streets) {
    const cos = Math.cos((o[0] * Math.PI) / 180), z = Math.max(1, Math.min(19, Math.round(Math.log2((EARTH * cos * k) / 256)))), n = 2 ** z, m = (EARTH * cos) / n
    const ox = ((o[1] + 180) / 360) * n, oy = ((1 - Math.asinh(Math.tan((o[0] * Math.PI) / 180)) / Math.PI) / 2) * n, r = Math.max(w, h) / 2 / k
    for (let x = Math.floor(ox + (v.x - r) / m); x <= ox + (v.x + r) / m; x++) for (let y = Math.floor(oy - (v.y + r) / m); y <= oy - (v.y - r) / m; y++)
      if (y >= 0 && y < n && tiles.length < 60) { const c = ((x % n) + n) % n; tiles.push({ key: `${z}/${x}/${y}`, x: X((x - ox) * m), y: Y((oy - y) * m), size: m * k, url: `/api/map/${z}/${c}/${y}` }) }
  }
  const toggle = (on: boolean) => { setFailed(false); setStreets(on); try { localStorage.setItem(KEY, on ? '1' : '0') } catch { /* private mode */ } }
  const line = seen.filter((p, i) => !i || i === seen.length - 1 || Math.floor(p.t * 10) !== Math.floor(seen[i - 1].t * 10)).map(p => X(p.east).toFixed(1) + ',' + Y(p.north).toFixed(1)).join(' ')
  const distance = at ? Math.hypot(at.north, at.east) : 0, bearing = at ? ((Math.atan2(at.east, at.north) * 180) / Math.PI + 360) % 360 : 0
  const place = at && o ? [o[0] + at.north / DEGREE, o[1] + at.east / (DEGREE * Math.cos((o[0] * Math.PI) / 180))] : null
  const compass = [L('Norden', 'north'), L('Nordosten', 'north-east'), L('Osten', 'east'), L('Südosten', 'south-east'), L('Süden', 'south'), L('Südwesten', 'south-west'), L('Westen', 'west'), L('Nordwesten', 'north-west')][Math.round(bearing / 45) % 8]
  return <div className="map-pane">
    <div className="map-box" ref={box}>
      <svg width={w} height={h} role="img" aria-label={L('Karte mit Flugspur', 'Map with the flight path')}
        onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, vx: v.x, vy: v.y } }}
        onPointerMove={e => { const d = drag.current; if (d) setView({ half: v.half, x: d.vx - (e.clientX - d.x) / k, y: d.vy + (e.clientY - d.y) / k }) }} onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }}>
        {tiles.map(t => <image key={t.key} href={t.url} x={t.x} y={t.y} width={t.size + 0.5} height={t.size + 0.5} preserveAspectRatio="none" onError={() => setFailed(true)} />)}
        {rings(v.half).map(r => <g key={r}><circle cx={X(0)} cy={Y(0)} r={r * k} className="ring" /><text x={X(0) + 4} y={Y(r) - 3}>{r < 1 ? N(r, 1) : r < 1000 ? N(r) : N(r / 1000, r % 1000 ? 1 : 0)} {r < 1000 ? 'm' : 'km'}</text></g>)}
        <path d={`M${X(0) - 7} ${Y(0)}h14M${X(0)} ${Y(0) - 7}v14`} className="pad-mark"><title>{L('Startplatz', 'Launch pad')}</title></path>
        {tower.rail > 0 && <circle cx={X(tower.east)} cy={Y(tower.north)} r="6" className="land-mark"><title>{L('Landepunkt', 'Landing point')}</title></circle>}
        {seen.length > 1 && <><polyline points={line} className="path-edge" /><polyline points={line} className="path" /></>}
        {at && <circle cx={X(at.east)} cy={Y(at.north)} r="6" className="rocket-mark" />}
        <g transform={`translate(${w - 24} 26)`} className="north"><path d="M0 -13l5 11h-10z" /><text y="12" textAnchor="middle">N</text></g>
        {s.live && wind?.from != null && wind.connected && <g transform={`translate(${w - 24} 70) rotate(${wind.from})`} className="wind-mark"><path d="M0 -14V12M-5 6l5 7 5-7" /><title>{L('Wind', 'Wind')} {N(wind.mean, 1)} m/s</title></g>}
      </svg>
      <div className="map-tools"><button onClick={() => zoom(1 / 1.5)} aria-label={L('Näher', 'Closer')}>+</button><button onClick={() => zoom(1.5)} aria-label={L('Weiter weg', 'Further away')}>-</button><button onClick={() => setView(null)} disabled={!view}>{L('Alles', 'All')}</button></div>
      {tiles.length > 0 && <small className="map-credit">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a></small>}
    </div>
    <p className="map-foot">{at ? <span>{L(`${N(distance, distance < 10 ? 1 : 0)} m vom Startplatz${distance >= 3 ? ', Richtung ' + compass : ''}`, `${N(distance, distance < 10 ? 1 : 0)} m from the pad${distance >= 3 ? ', to the ' + compass : ''}`)}</span> : <span>{L('Noch keine Position', 'No position yet')}</span>}
      {place && <a href={`geo:${place[0].toFixed(6)},${place[1].toFixed(6)}`} title={L('In einer Karten-App öffnen, um die Rakete zu finden', 'Open in a map app to find the rocket')}>{place[0].toFixed(5)}, {place[1].toFixed(5)}</a>}
      <label title={L('Lädt Bilder von openstreetmap.org. Der Betreiber erfährt dabei, wo der Startplatz ist. Einmal angesehene Orte gehen später auch ohne Internet.', 'Loads pictures from openstreetmap.org, so its operator learns where the launch site is. Places seen once also work without internet later.')}><input type="checkbox" checked={streets} disabled={!o} onChange={e => toggle(e.target.checked)} />{L('Straßenkarte', 'Street map')}</label></p>
    {streets && failed && <p className="map-foot problem">{L('Die Straßenkarte lädt nicht. Ohne Internet gibt es nur Orte, die schon einmal angesehen wurden.', 'The street map does not load. Without internet only places seen before are there.')}</p>}
  </div>
}
