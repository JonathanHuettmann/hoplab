// SPDX-License-Identifier: GPL-3.0-or-later
import '@fontsource-variable/archivo/wdth.css'
import './style.css'
import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { get, post, save, type Info, type Plan, type Project, type Saved } from './api'
import { Build } from './Build'
import { Engine } from './Engine'
import { Check } from './Check'
import { Fly } from './Fly'
import { LangContext, useLang, type Lang } from './lang'
import { start, useLive } from './live'
import { example, load, parse, store } from './project'
import { loadLink, Login, OpenDialog, SaveDialog, storeLink, TeamDialog, useWhen, who, type Link } from './Projects'
import { Make } from './make/Make'
import { order, prepare } from './make/workshop'
import { Measure } from './Measure'
import { Printing } from './Printing'
import { Mark } from './ui'
import { Wire } from './Wire'

type Step = 'build' | 'wire' | 'check' | 'make' | 'fly' | 'measure' | 'engine'
const STEPS: [Step, string, string][] = [['build', 'Bauen', 'Build'], ['wire', 'Verschalten', 'Wire'], ['check', 'Prüfen', 'Check'], ['make', 'Fertigen', 'Make'], ['fly', 'Fliegen', 'Fly'], ['measure', 'Messen', 'Measure']]
const step0 = (): Step => location.hash === '#engine' ? 'engine' : STEPS.find(([s]) => '#' + s === location.hash)?.[0] ?? 'build'

function App({ setLang }: { setLang: (l: Lang) => void }) {
  const { L, lang } = useLang()
  const [step, setStep] = useState<Step>(step0), [info, setInfo] = useState<Info | null>(null), [error, setError] = useState('')
  const [project, setProject] = useState<Project>(() => load(lang === 'de')), [plan, setPlan] = useState<Plan | null>(null)
  const [opened, setOpened] = useState(0), [checkedKey, setCheckedKey] = useState(() => localStorage.getItem('hoplab-checked') ?? '')
  const online = useLive(l => l.online), check = useLive(l => l.check), kind = useLive(l => l.status?.kind), linked = useLive(l => !!l.status?.state.connected)
  const file = useRef<HTMLInputElement>(null)
  const locked = useLive(l => l.locked), saves = useLive(l => l.room.saves), recording = useLive(l => l.room.recording), when = useWhen()
  const [link, setLinkState] = useState<Link | null>(loadLink), [dialog, setDialog] = useState<'' | 'open' | 'save' | 'team'>(''), [newer, setNewer] = useState<Saved | null>(null), [note, setNote] = useState('')
  const setLink = (l: Link | null) => { setLinkState(l); storeLink(l); setNewer(null) }
  const dirty = link ? JSON.stringify(project) !== link.content : true
  const reload = () => get<Info>('info').then(setInfo).catch(e => setError(e.message))

  useEffect(() => { start() }, [])
  useEffect(() => { if (online && !locked) reload() }, [online, locked])
  // Somebody else has saved the project that is open here
  useEffect(() => {
    if (link && online && !locked) get<Saved[]>('projects').then(l => { const p = l.find(p => p.id === link.id); setNewer(p && p.rev > link.rev ? p : null) }).catch(() => {})
  }, [saves, link, online, locked])
  useEffect(() => { if (note) { const id = setTimeout(() => setNote(''), 3500); return () => clearTimeout(id) } }, [note])
  useEffect(() => { const f = () => setStep(step0()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  useEffect(() => { store(project) }, [project])

  // Positions of blocks do not matter for the result
  const key = JSON.stringify([project.rocket, project.payload, project.wiring.nodes.map(({ x, y, ...b }) => b), project.wiring.edges]) // eslint-disable-line
  useEffect(() => {
    let alive = true
    const id = setTimeout(() => post<Plan>('plan', project).then(p => alive && setPlan(p)).catch(() => {}), 80)
    return () => { alive = false; clearTimeout(id) }
  }, [key, info]) // eslint-disable-line

  // Printed parts are computed ahead, so that Make is ready when somebody opens it
  const wanted = info && order(project, info), partsKey = wanted ? wanted.key : ''
  useEffect(() => {
    if (!wanted) return
    const id = setTimeout(() => prepare(wanted), step === 'make' ? 150 : 1000)
    return () => clearTimeout(id)
  }, [partsKey, step]) // eslint-disable-line

  const change = (p: Partial<Project>) => setProject(o => ({ ...o, ...p }))
  const replace = (p: Project) => { setProject(p); setOpened(n => n + 1) }
  const showStored = (v: Saved) => { const content = JSON.stringify(v.project); replace(parse(content)); setLink({ id: v.id, rev: v.rev, content }); setDialog('') }
  const openLatest = (id: string) => get<{ saved: Saved }>('projects/' + id).then(d => showStored(d.saved)).catch(e => alert(e.message))
  const saved = (v: Saved, content: string) => { setProject(JSON.parse(content)); setLink({ id: v.id, rev: v.rev, content }); setDialog(''); setNote(L('Gespeichert, Version ', 'Saved, version ') + v.rev) }
  const quickSave = async () => {
    if (!link || !who() || !project.name.trim()) return setDialog('save')
    const content = JSON.stringify(project)
    try { saved(await post<Saved>('projects/save', { ...link, content: undefined, by: who(), project }), content) } catch { setDialog('save') }
  }
  const toFile = () => save((project.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'hoplab') + '.hoplab.json', JSON.stringify(project, null, 2), 'application/json')
  const open = async (f?: File) => { if (f) try { replace(parse(await f.text())); setLink(null); setDialog('') } catch { alert(L('Das ist keine HopLab-Datei.', 'This is not a HopLab file.')) } }
  const bad = (area: 'report' | 'program') => plan?.[area].issues.some(i => i.level === 'error')
  const fresh = checkedKey === key, passed = fresh && check?.verdict === 'passed'
  const state: Record<Step, string> = { build: bad('report') ? 'bad' : '', wire: bad('program') ? 'bad' : '', check: check?.running ? 'busy' : passed ? 'good' : '', make: '', fly: '', engine: '', measure: recording ? 'busy' : '' }

  if (locked) return <><header className="top"><img className="brand" src="/logo-on-dark.svg" alt="HopLab" /><div className="menu"><button className="lang" onClick={() => setLang(lang === 'de' ? 'en' : 'de')}>{lang === 'de' ? 'EN' : 'DE'}</button></div></header><main><Login done={start} /></main></>

  return <>
    <header className="top">
      <img className="brand" src="/logo-on-dark.svg" alt="HopLab" />
      <nav>{STEPS.map(([s, de, en]) => <a key={s} href={'#' + s} aria-current={s === step ? 'step' : undefined}>{L(de, en)}{state[s] && <i className={state[s]} title={{ bad: L('Fehler', 'Error'), good: L('bestanden', 'passed'), busy: L('läuft', 'running') }[state[s]]} />}</a>)}</nav>
      <input className="name" id="project-name" aria-label={L('Name des Projekts', 'Project name')} value={project.name} maxLength={60} onChange={e => change({ name: e.target.value })} />
      <div className="menu">
        <button onClick={() => { if (confirm(L('Neues Projekt mit dem Beispiel beginnen? Der jetzige Stand geht verloren, wenn du ihn nicht gespeichert hast.', 'Start a new project from the example? Unsaved work will be lost.'))) { replace(example(lang === 'de')); setLink(null) } }}>{L('Neu', 'New')}</button>
        <button onClick={() => setDialog('open')}>{L('Öffnen', 'Open')}</button>
        <button onClick={quickSave}>{L('Speichern', 'Save')}{link && dirty && <i title={L('nicht gespeicherte Änderungen', 'unsaved changes')} />}</button>
        {info?.lan && <button onClick={() => setDialog('team')}>{L('Team', 'Team')}</button>}
        <input ref={file} type="file" accept=".json" hidden onChange={e => { open(e.target.files?.[0]); e.target.value = '' }} />
        <button className="lang" onClick={() => setLang(lang === 'de' ? 'en' : 'de')} aria-label={lang === 'de' ? 'Switch to English' : 'Auf Deutsch umschalten'}>{lang === 'de' ? 'EN' : 'DE'}</button>
      </div>
    </header>
    {!online && <p className="offline" role="alert">{L('HopLab läuft nicht mehr. Starte das Programm neu, die Seite verbindet sich dann von selbst.', 'HopLab is no longer running. Restart the program and this page reconnects by itself.')}</p>}
    {online && kind === 'sim' && linked && step !== 'fly' && <a className="onpad" href="#fly">{L('Rakete steht auf dem Startplatz', 'Rocket is on the pad')}</a>}
    {newer && <p className="onpad">{L('Neuere Version von', 'Newer version from')} {when(newer)}. <button onClick={() => { if (!dirty || confirm(L('Deine nicht gespeicherten Änderungen gehen dabei verloren. Trotzdem öffnen?', 'Your unsaved changes will be lost. Open it anyway?'))) openLatest(newer.id) }}>{L('Öffnen', 'Open it')}</button></p>}
    {note && <p className="toast" role="status"><Mark kind="good" />{note}</p>}
    {dialog === 'open' && <OpenDialog current={link} saves={saves} open={v => { if (!dirty || (!link && [true, false].some(de => JSON.stringify(example(de)) === JSON.stringify(project))) || confirm(L('Deine nicht gespeicherten Änderungen gehen dabei verloren. Trotzdem öffnen?', 'Your unsaved changes will be lost. Open it anyway?'))) showStored(v) }} fromFile={() => file.current?.click()} close={() => setDialog('')} />}
    {dialog === 'save' && <SaveDialog project={project} link={link} saved={saved} toFile={toFile} openTheirs={v => openLatest(v.id)} close={() => setDialog('')} />}
    {dialog === 'team' && <TeamDialog close={() => setDialog('')} />}
    <main>
      {!info && (error ? <p className="loading">{error}</p> : <Printing text={L('HopLab lädt ...', 'Loading HopLab ...')} />)}
      {info && step === 'build' && <Build {...{ project, change, info, plan, reload }} />}
      {info && step === 'wire' && <Wire key={opened} {...{ project, change, info, plan }} />}
      {info && step === 'check' && <Check {...{ project, info, plan, fresh }} started={() => { setCheckedKey(key); localStorage.setItem('hoplab-checked', key) }} go={() => { location.hash = 'fly' }} />}
      {info && step === 'make' && <Make {...{ project, change, info, plan }} />}
      {info && step === 'engine' && <Engine info={info} />}
      {info && step === 'measure' && <Measure info={info} />}
      {info && step === 'fly' && <Fly {...{ project, info, plan }} checked={passed} />}
    </main>
  </>
}

function Root() {
  const [lang, set] = useState<Lang>(() => { const s = localStorage.getItem('hoplab-lang'); return s === 'de' ? 'de' : 'en' })
  useEffect(() => { document.documentElement.lang = lang; localStorage.setItem('hoplab-lang', lang) }, [lang])
  return <LangContext.Provider value={lang}><App setLang={set} /></LangContext.Provider>
}
createRoot(document.getElementById('root')!).render(<Root />)
