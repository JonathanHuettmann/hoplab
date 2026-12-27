// SPDX-License-Identifier: GPL-3.0-or-later
// The radio of a real rocket: does its data arrive, does it hear us, whom does it obey, and where was it last?
import { useState } from 'react'
import { get, post, type State } from './api'
import { silent, setAnnounce, useAnnounce } from './announce'
import { useLang } from './lang'
import { Mark } from './ui'

const DEGREE = 111319.49

export function Announce() {
  const { L } = useLang(), on = useAnnounce()
  return <label className="switch"><input type="checkbox" id="announce" checked={on} onChange={e => setAnnounce(e.target.checked)} /><span>{L('Laut ansagen: Funk und Flugphasen', 'Say aloud: signal and flight phases')}</span></label>
}

/** Where to look when the data has stopped. */
function Last({ s }: { s: State }) {
  const { L, N } = useLang(), far = Math.hypot(s.north, s.east), bearing = ((Math.atan2(s.east, s.north) * 180) / Math.PI + 360) % 360, o = s.origin
  const way = [L('Norden', 'north'), L('Nordosten', 'north-east'), L('Osten', 'east'), L('Südosten', 'south-east'), L('Süden', 'south'), L('Südwesten', 'south-west'), L('Westen', 'west'), L('Nordwesten', 'north-west')][Math.round(bearing / 45) % 8]
  const place = o && [o[0] + s.north / DEGREE, o[1] + s.east / (DEGREE * Math.cos((o[0] * Math.PI) / 180))].map(x => x.toFixed(6)).join(', ')
  return <div className="warning" id="last-seen">
    {s.armed && <p><b>{L('Alle bleiben zurück und schauen nach oben.', 'Everybody stays back and looks up.')}</b> {L('Die Rakete landet auch ohne Funk. Wer sie landen sieht, zeigt dorthin und bleibt stehen.', 'The rocket lands without radio too. Whoever sees it land points there and stays put.')}</p>}
    <p>{L('Zuletzt gesehen', 'Last seen')}: <b>{N(Math.max(0, s.height))} m {L('hoch', 'high')}</b>, {N(far)} m {L('vom Startplatz', 'from the pad')}{far >= 3 ? L(` Richtung ${way} (${N(bearing)}°)`, ` to the ${way} (${N(bearing)}°)`) : ''}{Math.abs(s.climb) >= 1 ? `, ${N(Math.abs(s.climb))} m/s ${s.climb > 0 ? L('aufwärts', 'upwards') : L('abwärts', 'downwards')}` : ''}</p>
    {place && <p><a href={`geo:${place.replace(' ', '')}`}>{place}</a> <button onClick={() => navigator.clipboard?.writeText(place)}>{L('Kopieren', 'Copy')}</button></p>}
  </div>
}

export function Radio({ s, mine }: { s: State; mine: boolean }) {
  const { L, N } = useLang(), [busy, setBusy] = useState(false), [error, setError] = useState(''), [phrase, setPhrase] = useState('')
  const gone = silent(s), hears = s.echo >= 0 && s.echo < 3.5
  const run = async (f: () => Promise<unknown>) => { setBusy(true); setError(''); try { await f() } catch (e) { setError((e as Error).message) } setBusy(false) }
  const protect = (on: boolean) => {
    if (confirm(on ? L('Den Schlüssel auf diesen Flugregler legen? Über Funk gehorcht er danach nur noch HopLab auf diesem Rechner. Per USB-Kabel kommt ihr immer heran und könnt ihn wieder entfernen. Ist das hier wirklich ein USB-Kabel und kein Funkmodul?', 'Put the key on this flight controller? By radio it will then obey only HopLab on this computer. With a USB cable you always get in and can remove it again. Is this really a USB cable and not a radio?')
      : L('Den Schlüssel entfernen? Dann gehorcht der Flugregler wieder jedem in Funkreichweite.', 'Remove the key? The flight controller will then obey everybody in radio range again.'))) run(() => post('controller/protect', { on }))
  }
  return <section id="radio"><h2>{L('Funk', 'Radio')}</h2>
    {gone && <Last s={s} />}
    <ul className="list">
      <li><Mark kind={gone ? 'bad' : s.loss > 20 ? 'warn' : 'good'} />{gone ? L(`Letzte Daten vor ${N(s.age)} s`, `Last data ${N(s.age)} s ago`) : L(`Daten kommen an: ${N(100 - s.loss)} %`, `Data arrives: ${N(100 - s.loss)} %`)}</li>
      {!gone && <li><Mark kind={hears ? 'good' : s.echo < 0 && s.key !== 'other' ? 'warn' : 'bad'} />{hears ? L(`Die Rakete hört euch, Antwort nach ${N(s.delay * 1000)} ms`, `The rocket hears you, answer after ${N(s.delay * 1000)} ms`) : L('Die Rakete hört euch nicht. Befehle kommen nicht an.', 'The rocket does not hear you. Commands do not arrive.')}</li>}
      {!gone && s.key && <li><Mark kind={s.key === 'ours' ? 'good' : s.key === 'none' ? 'warn' : 'bad'} />{s.key === 'ours' ? L('Sie gehorcht nur euch', 'It obeys only you') : s.key === 'none' ? L('Sie gehorcht jedem, der im Funknetz ist', 'It obeys everybody in the radio network') : L('Sie gehorcht einem anderen Schlüssel', 'It obeys a different key')}</li>}
      {!gone && <li><Mark kind={s.fix >= 3 && s.sats >= 6 ? 'good' : 'warn'} />GPS: {s.fix >= 3 ? `${s.sats} ${L('Satelliten', 'satellites')}${s.blur > 0 ? `, ± ${N(s.blur, 1)} m` : ''}` : L('noch keine Position', 'no position yet')}</li>}
      {!gone && s.card && <li><Mark kind={s.card === 'ok' ? 'good' : 'bad'} />{s.card === 'ok' ? L('Aufzeichnung an Bord läuft', 'Recording on board') : L('Keine Aufzeichnung an Bord. Speicherkarte prüfen.', 'No recording on board. Check the memory card.')}</li>}
    </ul>
    {!gone && s.key === 'none' && (s.cable ? mine && !s.armed && <button id="protect" disabled={busy} onClick={() => protect(true)}>{busy ? L('Überträgt ...', 'Sending ...') : L('Mit Schlüssel schützen', 'Protect with a key')}</button>
      : <p className="quiet">{L('Einmal per USB-Kabel verbinden, dann könnt ihr sie mit einem Schlüssel schützen.', 'Connect it once with a USB cable, then you can protect it with a key.')}</p>)}
    {!gone && s.key === 'other' && <p className="quiet">{L('Per USB-Kabel könnt ihr den Schlüssel dieses Rechners darauf legen.', 'With a USB cable you can put the key of this computer on it.')}{s.cable && mine && !s.armed && <> <button disabled={busy} onClick={() => protect(true)}>{L('Schlüssel ersetzen', 'Replace the key')}</button></>}</p>}
    {!gone && s.key === 'ours' && mine && <details><summary>{L('Schlüssel', 'Key')}</summary>
      <p className="quiet">{L('Mission Planner und MAVProxy können mit demselben Wort arbeiten. Zeigt es niemandem außerhalb des Teams.', 'Mission Planner and MAVProxy can work with the same phrase. Show it to nobody outside the team.')}</p>
      {phrase ? <p><code>{phrase}</code></p> : <button onClick={() => run(async () => setPhrase((await get<{ phrase: string }>('controller/key')).phrase))}>{L('Anzeigen', 'Show')}</button>}
      {s.cable && !s.armed && <button disabled={busy} onClick={() => protect(false)}>{L('Schlüssel entfernen', 'Remove the key')}</button>}</details>}
    {error && <p className="problem">{error}</p>}
  </section>
}
