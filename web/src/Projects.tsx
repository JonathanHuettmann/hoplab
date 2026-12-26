// SPDX-License-Identifier: GPL-3.0-or-later
// Projects are kept on the computer HopLab runs on, so that a team works on the same rockets. Files still work.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ApiError, get, post, type Person, type Saved } from './api'
import { useLang } from './lang'
import { Mark } from './ui'

const WHO = 'hoplab-who'
export const who = () => localStorage.getItem(WHO) ?? ''
export const setWho = (n: string) => { try { localStorage.setItem(WHO, n) } catch { /* private mode */ } }

export function Dialog({ title, close, children, wide }: { title: string; close: () => void; children: ReactNode; wide?: boolean }) {
  const box = useRef<HTMLDialogElement>(null), { L } = useLang()
  useEffect(() => { box.current?.showModal() }, [])
  return <dialog ref={box} className={wide ? 'wide' : undefined} aria-label={title} onClose={close} onClick={e => { if (e.target === box.current) box.current?.close() }}>
    <div className="dialog"><header><h2>{title}</h2><button className="icon" onClick={() => box.current?.close()} aria-label={L('Schließen', 'Close')}>×</button></header>{children}</div>
  </dialog>
}

export function useWhen() {
  const { lang, L } = useLang()
  return (v: Saved) => (v.by ? v.by + ', ' : '') + (Date.now() - +new Date(v.time) < 60_000 ? L('gerade eben', 'just now') : new Date(v.time).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' }))
}

/** Everything around stored projects: switch, start a new one, older versions, files. */
export function ProjectDialog({ current, saves, open, start, restore, fromFile, toFile, close }: {
  current: string; saves: number; open: (id: string) => void; start: () => void; restore: (v: Saved) => void; fromFile: () => void; toFile: () => void; close: () => void
}) {
  const { L } = useLang(), when = useWhen()
  const [list, setList] = useState<Saved[] | null>(null), [error, setError] = useState(''), [older, setOlder] = useState<{ id: string; list: Saved[] } | null>(null)
  const fail = (e: Error) => setError(e.message)
  useEffect(() => { get<Saved[]>('projects').then(setList).catch(fail) }, [saves])
  const remove = (p: Saved) => { if (confirm(L(`„${p.name}“ für das ganze Team entfernen?`, `Remove "${p.name}" for the whole team?`))) post('projects/remove', { id: p.id }).catch(fail) }
  return <Dialog title={L('Projekte', 'Projects')} close={close}>
    {error && <p className="problem" role="alert">{error}</p>}
    <ul className="projects">{list?.map(p => <li key={p.id} className={p.id === current ? 'current' : ''}>
      <button className="pick" onClick={() => open(p.id)}><b>{p.name || L('Ohne Namen', 'No name')}</b><small>{when(p)}{p.id === current && ' · ' + L('gerade offen', 'open now')}</small></button>
      {p.id === current && p.rev > 0 && <button aria-expanded={older?.id === p.id} onClick={() => (older?.id === p.id ? setOlder(null) : get<{ history: Saved[] }>('projects/' + p.id).then(d => setOlder({ id: p.id, list: d.history })).catch(fail))}>{L('Versionen', 'Versions')}</button>}
      {p.id !== current && <button className="icon" onClick={() => remove(p)} aria-label={L('Entfernen', 'Remove') + ': ' + p.name}>×</button>}
      {older?.id === p.id && <ol className="versions">{older.list.map(v => <li key={v.rev}><button onClick={() => { if (confirm(L('Diese Version für alle wiederherstellen? Der jetzige Stand wird vorher als Version gespeichert.', 'Restore this version for everybody? The present state is saved as a version first.'))) get<{ saved: Saved }>(`projects/${p.id}?rev=${v.rev}`).then(d => restore(d.saved)).catch(fail) }}>{L('Version', 'Version')} {v.rev}<small>{when(v)}</small></button></li>)}</ol>}
    </li>)}</ul>
    <div className="actions"><button className="go" onClick={start}>{L('Neues Projekt', 'New project')}</button><button onClick={fromFile}>{L('Aus Datei', 'From a file')}</button><button onClick={toFile}>{L('Als Datei speichern', 'Save as a file')}</button></div>
  </Dialog>
}

/** Who is here, your own name, and how others get in. */
export function TeamDialog({ people, lan, close }: { people: Person[]; lan: boolean; close: () => void }) {
  const { L } = useLang(), [name, setName] = useState(who)
  const [team, setTeam] = useState<{ code: string; addresses: string[] } | null>(null), [error, setError] = useState('')
  useEffect(() => { if (lan) get<typeof team>('team').then(setTeam).catch(e => setError(e.message)) }, [lan])
  const rename = () => { setWho(name.trim()); post('space/name', { name }).catch(e => setError(e.message)) }
  return <Dialog title={L('Team', 'Team')} close={close}>
    {error && <p className="problem" role="alert">{error}</p>}
    <form onSubmit={e => { e.preventDefault(); rename() }}><label className="field" htmlFor="my-name">{L('Dein Name', 'Your name')}<input id="my-name" value={name} maxLength={40} autoComplete="given-name" onChange={e => setName(e.target.value)} onBlur={rename} /></label></form>
    <h3>{L('In diesem Projekt', 'In this project')}</h3>
    <ul className="people-list">{people.map(p => <li key={p.id}>{nameOf(p, L)}{p.you && <small>{L('du', 'you')}</small>}{p.control && <small>{L('Startberechtigung', 'launch control')}</small>}</li>)}</ul>
    {team && <>
      <h3>{L('Andere einladen', 'Invite others')}</h3>
      <p>{L('Im selben Netz eine dieser Adressen öffnen:', 'In the same network, open one of these addresses:')}</p>
      <ul className="addresses">{team.addresses.map(a => <li key={a}><code>{a}</code></li>)}</ul>
      {team.code ? <><p>{L('Dann diesen Team-Code eingeben:', 'Then enter this team code:')}</p><p className="code">{team.code}</p></>
        : <p className="ok-line"><Mark kind="warn" />{L('Es ist kein Code nötig. Jeder im Netz hat Zugriff.', 'No code is needed. Everybody in the network has access.')}</p>}
    </>}
    {!lan && <p className="quiet">{L('HopLab läuft nur für diesen Computer. Mit „hoplab -lan“ gestartet, können andere im Netz mitarbeiten.', 'HopLab only answers this computer. Start it with "hoplab -lan" so that others in the network can join.')}</p>}
  </Dialog>
}
export const nameOf = (p: Person, L: (de: string, en: string) => string) => p.name || L('Computer ', 'Computer ') + p.id.slice(0, 4)

export function Login({ done }: { done: () => void }) {
  const { L } = useLang(), [code, setCode] = useState(''), [name, setName] = useState(who), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const send = async () => {
    setBusy(true); setError('')
    setWho(name.trim())
    try { await post('login', { code }); done() } catch (e) {
      const s = e instanceof ApiError ? e.status : 0
      setError(s === 429 ? L('Zu viele Versuche. Warte eine Minute.', 'Too many attempts. Wait a minute.') : s === 403 ? L('Dieser Code stimmt nicht.', 'This code is not correct.') : (e as Error).message)
    }
    setBusy(false)
  }
  return <form className="login" onSubmit={e => { e.preventDefault(); send() }}>
    <h1>{L('Team-Code eingeben', 'Enter the team code')}</h1>
    <p>{L('Er steht auf dem Rechner, auf dem HopLab läuft, unter „Team“.', 'You find it on the computer HopLab runs on, under "Team".')}</p>
    <label className="field" htmlFor="code">{L('Team-Code', 'Team code')}<input id="code" value={code} autoFocus autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={40} onChange={e => setCode(e.target.value)} /></label>
    <label className="field" htmlFor="login-name">{L('Dein Name', 'Your name')}<input id="login-name" value={name} maxLength={40} autoComplete="given-name" onChange={e => setName(e.target.value)} /></label>
    {error && <p className="problem" role="alert">{error}</p>}
    <button className="go big" disabled={busy || !code.trim()}>{L('Weiter', 'Continue')}</button>
  </form>
}
