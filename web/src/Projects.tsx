// SPDX-License-Identifier: GPL-3.0-or-later
// Projects are kept on the computer HopLab runs on, so that a team works on the same rockets. Files still work.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ApiError, get, post, type Project, type Saved } from './api'
import { useLang } from './lang'
import { Mark } from './ui'

const LINK = 'hoplab-link', WHO = 'hoplab-who'
/** Which stored version the open project is based on, and its content at that time. */
export type Link = { id: string; rev: number; content: string }
export const loadLink = (): Link | null => { try { const l = JSON.parse(localStorage.getItem(LINK) ?? ''); return typeof l?.id === 'string' && typeof l.rev === 'number' ? l : null } catch { return null } }
export const storeLink = (l: Link | null) => { try { l ? localStorage.setItem(LINK, JSON.stringify(l)) : localStorage.removeItem(LINK) } catch { /* private mode */ } }
export const who = () => localStorage.getItem(WHO) ?? ''
export const setWho = (n: string) => { try { localStorage.setItem(WHO, n) } catch { /* private mode */ } }

export function Dialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const box = useRef<HTMLDialogElement>(null), { L } = useLang()
  useEffect(() => { box.current?.showModal() }, [])
  return <dialog ref={box} aria-label={title} onClose={close} onClick={e => { if (e.target === box.current) box.current?.close() }}>
    <div className="dialog"><header><h2>{title}</h2><button className="icon" onClick={() => box.current?.close()} aria-label={L('Schließen', 'Close')}>×</button></header>{children}</div>
  </dialog>
}

export function useWhen() {
  const { lang, L } = useLang()
  return (v: Saved) => (v.by ? v.by + ', ' : '') + (Date.now() - +new Date(v.time) < 60_000 ? L('gerade eben', 'just now') : new Date(v.time).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' }))
}

export function OpenDialog({ current, saves, open, fromFile, close }: { current: Link | null; saves: number; open: (v: Saved) => void; fromFile: () => void; close: () => void }) {
  const { L } = useLang(), when = useWhen()
  const [list, setList] = useState<Saved[] | null>(null), [error, setError] = useState(''), [older, setOlder] = useState<{ id: string; list: Saved[] } | null>(null)
  const fail = (e: Error) => setError(e.message)
  useEffect(() => { get<Saved[]>('projects').then(setList).catch(fail) }, [saves])
  const pick = (id: string, rev = 0) => get<{ saved: Saved }>(`projects/${id}?rev=${rev}`).then(d => open(d.saved)).catch(fail)
  const remove = (p: Saved) => { if (confirm(L(`„${p.name}“ für das ganze Team entfernen?`, `Remove "${p.name}" for the whole team?`))) post('projects/remove', { id: p.id }).then(() => get<Saved[]>('projects')).then(setList).catch(fail) }
  return <Dialog title={L('Projekt öffnen', 'Open a project')} close={close}>
    {error && <p className="problem" role="alert">{error}</p>}
    {list && !list.length && <p>{L('Hier ist noch nichts gespeichert. Mit „Speichern“ legst du das erste Projekt ab.', 'Nothing is stored here yet. "Save" adds the first project.')}</p>}
    <ul className="projects">{list?.map(p => <li key={p.id} className={p.id === current?.id ? 'current' : ''}>
      <button className="pick" onClick={() => pick(p.id)}><b>{p.name}</b><small>{when(p)}{p.id === current?.id && ' · ' + L('gerade offen', 'open now')}</small></button>
      {p.rev > 1 && <button aria-expanded={older?.id === p.id} onClick={() => (older?.id === p.id ? setOlder(null) : get<{ history: Saved[] }>('projects/' + p.id).then(d => setOlder({ id: p.id, list: d.history })).catch(fail))}>{L('Ältere', 'Older')}</button>}
      <button className="icon" onClick={() => remove(p)} aria-label={L('Entfernen', 'Remove') + ': ' + p.name}>×</button>
      {older?.id === p.id && <ol className="versions">{older.list.slice(1).map(v => <li key={v.rev}><button onClick={() => pick(p.id, v.rev)}>{L('Version', 'Version')} {v.rev}<small>{when(v)}</small></button></li>)}</ol>}
    </li>)}</ul>
    <div className="actions"><button onClick={fromFile}>{L('Aus Datei öffnen', 'Open from a file')}</button></div>
  </Dialog>
}

export function SaveDialog({ project, link, saved, toFile, openTheirs, close }: {
  project: Project; link: Link | null; saved: (v: Saved, content: string) => void; toFile: () => void; openTheirs: (v: Saved) => void; close: () => void
}) {
  const { L } = useLang(), when = useWhen()
  const [name, setName] = useState(project.name), [by, setBy] = useState(who), [error, setError] = useState(''), [theirs, setTheirs] = useState<Saved | null>(null), [busy, setBusy] = useState(false)
  const save = async (id: string, rev: number, as = name) => {
    setBusy(true); setError(''); setWho(by.trim())
    const p = { ...project, name: as.trim() }
    try { saved(await post<Saved>('projects/save', { id, rev, by, project: p }), JSON.stringify(p)) } catch (e) {
      const latest = e instanceof ApiError && e.status === 409 ? (e.data as { latest?: Saved }).latest : undefined
      latest ? setTheirs(latest) : setError((e as Error).message)
    }
    setBusy(false)
  }
  if (theirs) return <Dialog title={L('Es gibt eine neuere Version', 'There is a newer version')} close={close}>
    <p>{L('Während du gearbeitet hast, hat jemand gespeichert', 'While you were working, somebody saved')}: <b>{when(theirs)}</b>. {L('Nichts geht verloren, ältere Versionen bleiben erhalten.', 'Nothing gets lost, older versions are kept.')}</p>
    {error && <p className="problem" role="alert">{error}</p>}
    <div className="choices">
      <button className="go" disabled={busy} onClick={() => save('', 0, name.trim() + (by.trim() ? ` (${by.trim()})` : L(' (Kopie)', ' (copy)')))}>{L('Meine als eigenes Projekt speichern', 'Save mine as a separate project')}</button>
      <button disabled={busy} onClick={() => save(theirs.id, theirs.rev)}>{L('Meine als neueste Version speichern', 'Save mine as the newest version')}</button>
      <button disabled={busy} onClick={() => openTheirs(theirs)}>{L('Die andere öffnen, meine Änderungen verwerfen', 'Open the other one, discard my changes')}</button>
    </div>
  </Dialog>
  return <Dialog title={L('Projekt speichern', 'Save the project')} close={close}>
    <form onSubmit={e => { e.preventDefault(); save(link?.id ?? '', link?.rev ?? 0) }}>
      <label className="field" htmlFor="save-name">{L('Name des Projekts', 'Project name')}<input id="save-name" value={name} maxLength={60} required onChange={e => setName(e.target.value)} /></label>
      <label className="field" htmlFor="save-by">{L('Dein Name, damit das Team sieht, von wem es ist', 'Your name, so the team knows who saved it')}<input id="save-by" value={by} maxLength={40} autoComplete="given-name" onChange={e => setBy(e.target.value)} /></label>
      {error && <p className="problem" role="alert">{error}</p>}
      <div className="actions"><button className="go" disabled={busy}>{L('Speichern', 'Save')}</button>
        {link && <button type="button" disabled={busy} onClick={() => save('', 0)}>{L('Als neues Projekt', 'As a new project')}</button>}
        <button type="button" onClick={toFile}>{L('Als Datei herunterladen', 'Download as a file')}</button></div>
    </form>
  </Dialog>
}

export function TeamDialog({ close }: { close: () => void }) {
  const { L } = useLang()
  const [team, setTeam] = useState<{ code: string; addresses: string[] } | null>(null), [error, setError] = useState('')
  useEffect(() => { get<typeof team>('team').then(setTeam).catch(e => setError(e.message)) }, [])
  return <Dialog title={L('Team einladen', 'Invite your team')} close={close}>
    {error && <p className="problem" role="alert">{error}</p>}
    {team && <>
      <p>{L('Im selben Netz eine dieser Adressen im Browser öffnen:', 'In the same network, open one of these addresses in a browser:')}</p>
      <ul className="addresses">{team.addresses.map(a => <li key={a}><code>{a}</code></li>)}</ul>
      {team.code ? <><p>{L('Dann diesen Team-Code eingeben:', 'Then enter this team code:')}</p><p className="code">{team.code}</p></>
        : <p className="ok-line"><Mark kind="warn" />{L('Es ist kein Code nötig. Jeder im Netz hat Zugriff.', 'No code is needed. Everybody in the network has access.')}</p>}
    </>}
  </Dialog>
}

export function Login({ done }: { done: () => void }) {
  const { L } = useLang(), [code, setCode] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const send = async () => {
    setBusy(true); setError('')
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
    {error && <p className="problem" role="alert">{error}</p>}
    <button className="go big" disabled={busy || !code.trim()}>{L('Weiter', 'Continue')}</button>
  </form>
}
