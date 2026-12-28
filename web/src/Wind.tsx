// SPDX-License-Identifier: GPL-3.0-or-later
// Wind sensor at the launch site: connect it, read it, and take the wind over into the simulation.
import { useEffect, useState } from 'react'
import { get, post } from './api'
import { useLang } from './lang'
import { useLive } from './live'
import { Mark } from './ui'

const WINDS = [['Nord', 'north'], ['Nordost', 'north-east'], ['Ost', 'east'], ['Südost', 'south-east'], ['Süd', 'south'], ['Südwest', 'south-west'], ['West', 'west'], ['Nordwest', 'north-west']]

/** Only there without a sensor: the way to connect one */
export function WindConnect({ lan }: { lan: boolean }) {
  const { L } = useLang(), w = useLive(l => l.wind), [error, setError] = useState('')
  if (w) return null
  return <details className="wind-connect"><summary>{L('Windmesser verbinden', 'Connect a wind sensor')}</summary><Connect lan={lan} go={q => { setError(''); post('wind/connect', q).catch(e => setError(e.message)) }} />{error && <p className="problem">{error}</p>}</details>
}

/** What the wind sensor measures. Without a sensor there is nothing to show. */
export function WindPanel({ use }: { use?: (speed: number, from?: number) => void }) {
  const { L, N } = useLang(), w = useLive(l => l.wind), [error, setError] = useState('')
  const run = async (f: () => Promise<unknown>) => { setError(''); try { await f() } catch (e) { setError((e as Error).message) } }
  if (!w) return null
  const name = w.from === null ? null : WINDS[Math.round(w.from / 45) % 8]
  const rate = { good: L('Im Bereich der Testflüge.', 'Within the range of the test flights.'), warn: L('Stärker als in unseren Testreihen. Lieber warten.', 'Stronger than in our test series. Better wait.'), bad: L('Zu viel Wind. Nicht starten.', 'Too much wind. Do not launch.'), '': '' }[w.level]
  return <div className="wind"><h2>{L('Wind am Startplatz', 'Wind at the launch site')}</h2>
    {w.connected ? <>
      <div className="now">
        {w.from !== null && <svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18" fill="none" stroke="currentColor" strokeOpacity=".25" /><path d="M20 34 13 9l7 5 7-5z" fill="#fe3a04" transform={`rotate(${w.from} 20 20)`} /></svg>}
        <strong>{N(w.now, 1)}<small>m/s</small></strong>
        <p>{name && <>{L(`aus ${name[0]}`, `from the ${name[1]}`)}<br /></>}{L('Mittel', 'mean')} {N(w.mean, 1)}, {L('Böen', 'gusts')} {N(w.gust, 1)}</p>
      </div>
      <p className="rate"><Mark kind={w.level || 'busy'} /><span>{L(`Auf Flughöhe etwa ${N(w.aloft, 1)} m/s.`, `About ${N(w.aloft, 1)} m/s at flight height.`)} {rate}</span></p>
      {w.seconds < 45 && <p className="quiet">{L('Misst noch. Verlässlich wird der Wert nach einer Minute.', 'Still measuring. The value becomes reliable after a minute.')}</p>}
    </> : <p className="problem">{L('Keine Messwerte.', 'No readings.')} {w.error}</p>}
    <div className="row">{use && w.connected && <button onClick={() => use(Math.min(10, Math.ceil(w.aloft)), w.from ?? undefined)}>{L('In die Simulation übernehmen', 'Use in the simulation')}</button>}
      <button onClick={() => run(() => post('wind/end'))}>{L('Trennen', 'Disconnect')}</button></div>
    {error && <p className="problem">{error}</p>}</div>
}

function Connect({ lan, go }: { lan: boolean; go: (q: { via: string; address?: string; port?: string }) => void }) {
  const { L } = useLang(), remote = lan && !['localhost', '127.0.0.1'].includes(location.hostname)
  const [address, setAddress] = useState(() => localStorage.getItem('hoplab-wind') ?? ''), [ports, setPorts] = useState<string[] | null>(null)
  const look = () => get<string[]>('ports').then(setPorts).catch(() => setPorts([]))
  useEffect(() => { look() }, [])
  return <div className="connect">
    <form onSubmit={e => { e.preventDefault(); localStorage.setItem('hoplab-wind', address.trim()); go({ via: 'network', address }) }}>
      <label className="field" htmlFor="wind-address">{L('Adresse im Netzwerk', 'Address in the network')}<input id="wind-address" value={address} placeholder="192.168.1.50" onChange={e => setAddress(e.target.value)} spellCheck={false} autoComplete="off" /></label>
      <button type="submit" disabled={!address.trim()}>{L('Windmesser verbinden', 'Connect wind sensor')}</button>
    </form>
    <h3>{remote ? L(`USB an ${location.hostname}`, `USB at ${location.hostname}`) : 'USB'}</h3>
    {ports?.length === 0 && <p className="quiet">{L('Kein Gerät gefunden.', 'No device found.')}</p>}
    {ports?.map(p => <button key={p} onClick={() => go({ via: 'serial', port: p })}>{p}</button>)}
    <button onClick={look}>{L('Erneut suchen', 'Search again')}</button>
    <p className="quiet">{L('Bauanleitung: docs/wind-sensor.md', 'How to build one: docs/wind-sensor.md')}</p>
  </div>
}
