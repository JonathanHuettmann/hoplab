// SPDX-License-Identifier: GPL-3.0-or-later
// The real rocket in the ground station: connect it, watch its radio, tick the checklist. HopLab sends it no launch commands.
import { useEffect, useState } from 'react'
import { get, post, type Info } from '../api'
import { silent } from '../announce'
import { Checklist } from '../Checklist'
import { phaseName, useLang } from '../lang'
import { useLive } from '../live'
import { nameOf } from '../Projects'
import { Announce, Radio } from '../Radio'
import { Mark } from '../ui'
import { WindConnect, WindPanel } from '../Wind'

/** What it takes to connect: rocket and wind sensor */
export function ConnectReal({ info, done }: { info: Info; done: () => void }) {
  const { L } = useLang(), [error, setError] = useState(''), sim = useLive(l => l.status?.kind === 'sim')
  const go = (q: object) => { setError(''); post('connect', q).then(done).catch(e => setError((e as Error).message)) }
  return <><p>{L('HopLab zeigt und zeichnet auf, was sie sendet. Startbefehle an echte Raketen gibt es nicht.', 'HopLab shows and records what it sends. There are no launch commands to real rockets.')}</p>
    {sim && <p className="note-line"><Mark kind="info" /><span>{L('Auf dem Startplatz steht noch eine simulierte Rakete. ', 'A simulated rocket is still on the pad. ')}<a href="#test" onClick={done}>{L('Zum Testflug', 'Go to the test flight')}</a></span></p>}
    <Connect lan={info.lan} go={go} />{error && <p className="problem" role="alert">{error}</p>}<WindConnect lan={info.lan} /></>
}

/** Beside the windows as long as a real rocket is connected */
export function RealRocket({ info }: { info: Info }) {
  const { L } = useLang(), status = useLive(l => l.status), people = useLive(l => l.space?.people) ?? [], some = useLive(l => l.track.length > 1), [error, setError] = useState('')
  if (status?.kind !== 'real') return null
  const s = status.state, boss = people.find(p => p.control), mine = !boss || boss.you, inCharge = boss ? nameOf(boss, L) : ''
  const run = async (f: () => Promise<unknown>) => { setError(''); try { await f() } catch (e) { setError((e as Error).message) } }
  return <aside className="real" id="real">
    <h1>{s.age >= 0 && !silent(s) ? L('Rakete verbunden', 'Rocket connected') : s.age < 0 ? L('Warte auf die Rakete', 'Waiting for the rocket') : L('Verbindung verloren', 'Connection lost')}</h1>
        {s.age < 0 ? <><p>{L('Prüfe der Reihe nach:', 'Check in this order:')}</p><ol className="steps"><li>{L('Ist die Rakete eingeschaltet?', 'Is the rocket switched on?')}</li><li>{L('Bei WLAN: Ist dieser Computer im WLAN der Rakete?', 'Wi-Fi: is this computer in the Wi-Fi of the rocket?')}</li><li>{L('Stimmt die Adresse oder die Geschwindigkeit?', 'Is the address or the speed correct?')}</li></ol></>
          : <><Radio s={s} mine={mine} /><ul className="list">
            <li><Mark kind="info" />{s.armed ? L('Motoren scharf', 'Motors armed') : L('Motoren gesichert', 'Motors disarmed')}</li>
            {s.phase && <li><Mark kind="info" />{L(phaseName(s.phase, ''))}</li>}</ul></>}
        <p className="quiet">{L('Nur Anzeige. HopLab sendet keine Startbefehle an echte Raketen.', 'Display only. HopLab sends no launch commands to real rockets.')}</p>
        <Announce />
        <Checklist status={status}><WindConnect lan={info.lan} /></Checklist><Checklist status={status} after />
        <WindPanel />
        {some && <a className="button" href="/api/session/log.csv" download>{L('Flugdaten (CSV)', 'Flight data (CSV)')}</a>}
        {mine && <button onClick={() => { if (people.length < 2 || confirm(L('Die Verbindung für alle trennen?', 'Disconnect the rocket for everybody?'))) run(() => post('session/end')) }}>{L('Trennen', 'Disconnect')}</button>}
    {!mine && <p className="charge">{L(`Startberechtigung: ${inCharge}`, `Launch control: ${inCharge}`)} <button onClick={() => { if (confirm(L(`Die Startberechtigung von ${inCharge} übernehmen?`, `Take launch control from ${inCharge}?`))) run(() => post('space/control')) }}>{L('Übernehmen', 'Take over')}</button></p>}
    {error && <p className="problem" role="alert">{error}</p>}
  </aside>
}

/** Connection to a real rocket by Wi-Fi, cable or serial radio. */
function Connect({ lan, go }: { lan: boolean; go: (q: { via: string; address?: string; port?: string; baud?: number }) => void }) {
  const { L } = useLang(), remote = lan && !['localhost', '127.0.0.1'].includes(location.hostname)
  const [address, setAddress] = useState(() => localStorage.getItem('hoplab-rocket') ?? '192.168.2.1')
  const [ports, setPorts] = useState<string[] | null>(null), [baud, setBaud] = useState(115200)
  const look = () => get<string[]>('ports').then(setPorts).catch(() => setPorts([]))
  useEffect(() => { look() }, [])
  return <div className="connect">
    <form onSubmit={e => { e.preventDefault(); localStorage.setItem('hoplab-rocket', address.trim()); go({ via: 'wifi', address }) }}>
      <h3>{L('WLAN (ESP32)', 'Wi-Fi (ESP32)')}</h3>
      <p>{remote ? L(`HopLab läuft auf ${location.hostname}. Dieser Computer muss im WLAN der Rakete sein, deiner nicht.`, `HopLab runs on ${location.hostname}. That computer has to be in the Wi-Fi of the rocket, yours does not.`)
        : L('Verbinde diesen Computer zuerst mit dem WLAN der Rakete.', 'First join the Wi-Fi of the rocket with this computer.')}</p>
      <label className="field" htmlFor="address">{L('Adresse der Rakete', 'Address of the rocket')}<input id="address" value={address} onChange={e => setAddress(e.target.value)} spellCheck={false} autoComplete="off" /></label>
      <button type="submit" disabled={!address.trim()}>{L('Über WLAN verbinden', 'Connect over Wi-Fi')}</button>
    </form>
    <h3>{remote ? L(`USB oder serielles Funkmodul an ${location.hostname}`, `USB or serial radio at ${location.hostname}`) : L('USB oder serielles Funkmodul', 'USB or serial radio')}</h3>
    <label className="field" htmlFor="baud">{L('Geschwindigkeit', 'Speed')}<select id="baud" value={baud} onChange={e => setBaud(+e.target.value)}>
      <option value={115200}>115200 (USB)</option><option value={57600}>57600 {L('(SiK-Funk)', '(SiK radio)')}</option><option value={460800}>460800 (ExpressLRS)</option><option value={921600}>921600</option></select></label>
    {ports?.length === 0 && <p className="quiet">{L('Kein Flugregler gefunden.', 'No flight controller found.')}</p>}
    {ports?.map(p => <button key={p} onClick={() => go({ via: 'serial', port: p, baud })}>{p}</button>)}
    <button onClick={look}>{L('Erneut suchen', 'Search again')}</button>
  </div>
}
