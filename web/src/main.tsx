// SPDX-License-Identifier: GPL-3.0-or-later
import '@fontsource-variable/archivo/wdth.css'
import './style.css'
import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { get, post, save, type Info, type Plan, type Project, type Saved } from './api'
import { useAnnouncer } from './announce'
import { Build } from './Build'
import { Engine } from './Engine'
import { Check } from './Check'
import { Fly } from './Fly'
import { Lamp } from './Lamp'
import { LangContext, useLang, type Lang } from './lang'
import { start, useLive } from './live'
import { parse } from './project'
import { Login, nameOf, ProjectDialog, TeamDialog } from './Projects'
import { isDesign, OpenRocketDialog } from './OpenRocket'
import { useProject } from './space'
import { StartDialog } from './Start'
import { Make } from './make/Make'
import { order, prepare } from './make/workshop'
import { Measure } from './Measure'
import { Station } from './station/Station'
import { TestFlights, type Part } from './Test'
import { Printing } from './Printing'
import { Mark } from './ui'
import { Wire } from './wire/Wire'
import { setCatalog } from './wire/catalog'

type Step = 'build' | 'program' | 'test' | 'make' | 'station' | 'measure' | 'engine'
const STEPS: [Step, string, string][] = [['build', 'Bauen', 'Build'], ['program', 'Programm', 'Program'], ['test', 'Testflug', 'Test flight'], ['make', 'Fertigen', 'Make'], ['station', 'Bodenstation', 'Ground station'], ['measure', 'Messen', 'Measure']]
/** Addresses from before version 0.10, in bookmarks and guides */
const OLD: Record<string, string> = { '#wire': '#program', '#fly': '#test', '#check': '#test/series', '#check/lamp': '#test/lamp' }
const move = () => { const h = location.hash, to = OLD[h] ?? (h.startsWith('#wire/') ? '#program/' + h.slice(6) : ''); if (to) history.replaceState(null, '', to) }
const part0 = (): Part => (['series', 'lamp'] as const).find(p => location.hash === '#test/' + p) ?? ''
move()
const step0 = (): Step => location.hash === '#engine' ? 'engine' : location.hash === '#stand' ? 'measure' : STEPS.find(([s]) => '#' + s === location.hash.split('/')[0])?.[0] ?? 'build'

function App({ setLang }: { setLang: (l: Lang) => void }) {
  const { L, lang } = useLang()
  const [step, setStep] = useState<Step>(step0), [part, setPart] = useState(part0), [info, setInfo] = useState<Info | null>(null), [error, setError] = useState('')
  const { project, id, change, send, enter, replace, error: lost } = useProject(lang === 'de'), [plan, setPlan] = useState<Plan | null>(null)
  const online = useLive(l => l.online), check = useLive(l => l.check), kind = useLive(l => l.status?.kind), linked = useLive(l => !!l.status?.state.connected), flying = useLive(l => l.status?.stage === 'flying')
  const file = useRef<HTMLInputElement>(null)
  const locked = useLive(l => l.locked), saves = useLive(l => l.room.saves), recording = useLive(l => l.room.recording), space = useLive(l => l.space)
  const [dialog, setDialog] = useState<'' | 'projects' | 'start' | 'ready' | 'team'>(''), [design, setDesign] = useState<File | null>(null), [note, setNote] = useState('')
  const reload = () => get<Info>('info').then(i => { setCatalog(i.wiring); setInfo(i) }).catch(e => setError(e.message))

  useEffect(() => { start() }, [])
  useAnnouncer(project)
  useEffect(() => { if (online && !locked) reload() }, [online, locked])
  useEffect(() => { if (note) { const id = setTimeout(() => setNote(''), 3500); return () => clearTimeout(id) } }, [note])
  useEffect(() => { const f = () => { move(); setStep(step0()); setPart(part0()) }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])

  // Positions of blocks do not matter for the result
  const key = project && JSON.stringify([project.rocket, project.payload, project.wiring.nodes.map(({ x, y, ...b }) => b), project.wiring.edges]) // eslint-disable-line
  useEffect(() => {
    if (!project) return
    let alive = true
    const id = setTimeout(() => post<Plan>('plan', project).then(p => alive && setPlan(p)).catch(() => {}), 80)
    return () => { alive = false; clearTimeout(id) }
  }, [key, info]) // eslint-disable-line

  // Printed parts are computed ahead, so that Make is ready when somebody opens it
  const wanted = info && project && order(project, info), partsKey = wanted ? wanted.key : ''
  useEffect(() => {
    if (!wanted) return
    const id = setTimeout(() => prepare(wanted), step === 'make' ? 150 : 1000)
    return () => clearTimeout(id)
  }, [partsKey, step]) // eslint-disable-line

  const fail = (e: unknown) => alert((e as Error).message)
  const keep = () => send().then(() => post<Saved>('projects/save'))
  const saveVersion = () => keep().then(v => setNote(L('Gespeichert als Version ', 'Saved as version ') + v.rev)).catch(fail)
  const openId = (id: string) => enter({ id }).then(() => setDialog('')).catch(fail)
  const begin = (p: Project) => enter({ project: p }).then(() => setDialog('')).catch(fail)
  const restore = (v: Saved) => keep().then(() => { replace(parse(JSON.stringify(v.project))); setDialog('') }).catch(fail)
  // The name of the project stays, everything the rocket consists of is exchanged
  const exchange = (p: Project) => keep().then(v => { const { rocket, payload, wiring } = parse(JSON.stringify(p)); change({ rocket, payload, wiring }); setDialog(''); setNote(L(`Ersetzt. Der alte Stand ist Version ${v.rev} unter „Projekte“`, `Replaced. The old state is version ${v.rev} under "Projects"`)) }).catch(fail)
  const toFile = () => project && save((project.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'hoplab') + '.hoplab.json', JSON.stringify(project, null, 2), 'application/json')
  const fromDesign = (f: File) => { setDialog(''); setDesign(f) }
  const open = async (f?: File) => { if (!f) return; if (isDesign(f)) return fromDesign(f); let p; try { p = parse(await f.text()) } catch { return alert(L('Das ist keine HopLab-Datei.', 'This is not a HopLab file.')) } begin(p) }
  const bad = (area: 'report' | 'program') => plan?.[area].issues.some(i => i.level === 'error')
  const fresh = !!space?.fresh, passed = fresh && check?.verdict === 'passed'
  const people = space?.people ?? []
  const state: Record<Step, string> = { build: bad('report') ? 'bad' : '', program: bad('program') ? 'bad' : '', test: check?.running ? 'busy' : passed ? 'good' : '', make: '', station: '', engine: '', measure: recording ? 'busy' : '' }

  if (locked) return <><header className="top"><img className="brand" src="/logo-on-dark.svg" alt="HopLab" /><div className="menu"><button className="lang" onClick={() => setLang(lang === 'de' ? 'en' : 'de')}>{lang === 'de' ? 'EN' : 'DE'}</button></div></header><main><Login done={start} /></main></>

  return <>
    <header className="top">
      <img className="brand" src="/logo-on-dark.svg" alt="HopLab" />
      <nav>{STEPS.map(([s, de, en]) => <a key={s} href={'#' + s} aria-current={s === step ? 'step' : undefined}>{L(de, en)}{state[s] && <i className={state[s]} title={{ bad: L('Fehler', 'Error'), good: L('bestanden', 'passed'), busy: L('läuft', 'running') }[state[s]]} />}</a>)}</nav>
      <input className="name" id="project-name" aria-label={L('Name des Projekts', 'Project name')} value={project?.name ?? ''} maxLength={60} onChange={e => change({ name: e.target.value })} />
      <div className="menu">
        <button onClick={() => setDialog('projects')}>{L('Projekte', 'Projects')}</button>
        <button onClick={saveVersion} title={L('Änderungen werden sofort gespeichert. Eine Version kannst du später wiederherstellen.', 'Changes are stored at once. A version can be restored later.')}>{L('Version sichern', 'Save version')}</button>
        <button className="people" onClick={() => setDialog('team')} aria-label={L('Team', 'Team') + ': ' + people.map(p => nameOf(p, L)).join(', ')}>{people.length > 1 ? people.slice(0, 4).map(p => <b key={p.id} className={p.control ? 'control' : ''} title={nameOf(p, L)}>{(p.name || '?').slice(0, 2)}</b>) : L('Team', 'Team')}{people.length > 4 && <small>+{people.length - 4}</small>}</button>
        <input ref={file} type="file" accept=".json,.ork" id="open-file" hidden onChange={e => { open(e.target.files?.[0]); e.target.value = '' }} />
        <button className="lang" onClick={() => setLang(lang === 'de' ? 'en' : 'de')} aria-label={lang === 'de' ? 'Switch to English' : 'Auf Deutsch umschalten'}>{lang === 'de' ? 'EN' : 'DE'}</button>
      </div>
    </header>
    {!online && <p className="offline" role="alert">{L('HopLab läuft nicht mehr. Starte das Programm neu, die Seite verbindet sich dann von selbst.', 'HopLab is no longer running. Restart the program and this page reconnects by itself.')}</p>}
    {online && kind && linked && step !== 'station' && !(step === 'test' && !part) && <a className="onpad" href={kind === 'real' ? '#station' : '#test'}>{kind === 'real' ? L('Echte Rakete ist verbunden', 'Real rocket is connected') : flying ? L('Rakete fliegt', 'Rocket is flying') : L('Rakete steht auf dem Startplatz', 'Rocket is on the pad')}</a>}
    {online && space?.real && <p className="onpad">{L(`Echte Rakete verbunden im Projekt „${space.real.name}“.`, `Real rocket connected in the project "${space.real.name}".`)} <button onClick={() => openId(space.real!.project)}>{L('Öffnen', 'Open it')}</button></p>}
    {online && lost && project && <p className="offline" role="alert">{L('Änderungen konnten nicht gespeichert werden: ', 'Changes could not be stored: ')}{lost}</p>}
    {note && <p className="toast" role="status"><Mark kind="good" />{note}</p>}
    {dialog === 'projects' && <ProjectDialog current={id} saves={saves} open={openId} start={() => setDialog('start')} restore={restore} fromFile={() => file.current?.click()} toFile={toFile} close={() => setDialog('')} />}
    {(dialog === 'start' || (dialog === 'ready' && project)) && <StartDialog open={dialog === 'ready' ? project!.name : undefined} begin={begin} replace={exchange} design={() => file.current?.click()} close={() => setDialog('')} />}
    {design && project && <OpenRocketDialog file={design} open={project.name} begin={p => { setDesign(null); begin(p) }} replace={p => { setDesign(null); exchange(p) }} reload={reload} close={() => setDesign(null)} />}
    {dialog === 'team' && <TeamDialog people={people} lan={!!info?.lan} close={() => setDialog('')} />}
    <main>
      {!(info && project) && (error ? <p className="loading">{error}</p> : <Printing text={L('HopLab lädt ...', 'Loading HopLab ...')} />)}
      {info && project && step === 'build' && <Build readyMade={() => setDialog('ready')} design={fromDesign} {...{ project, change, info, plan, reload }} flown={fresh && check && check.flights.some(f => f.done) ? { done: check.flights.filter(f => f.done).length, passed: check.flights.filter(f => f.done && f.passed).length, running: check.running } : null} />}
      {info && project && step === 'program' && <Wire key={id} {...{ id, project, change, info, plan }} />}
      {info && project && step === 'test' && <TestFlights part={part}>{part === 'lamp' ? <Lamp info={info} engine={!!project.rocket.engine} />
        : part === 'series' ? <Check {...{ project, info, plan, fresh, send }} go={() => { location.hash = 'test' }} /> : <Fly {...{ project, info, plan, send }} checked={passed} />}</TestFlights>}
      {info && project && step === 'make' && <Make {...{ id, project, change, info, plan }} />}
      {info && step === 'engine' && <Engine info={info} />}
      {info && project && step === 'station' && <Station key={id} {...{ project, id, change, info, plan }} />}
      {info && project && step === 'measure' && <Measure {...{ info, project, change, reload }} />}
    </main>
  </>
}

function Root() {
  const [lang, set] = useState<Lang>(() => { const s = localStorage.getItem('hoplab-lang'); return s === 'de' ? 'de' : 'en' })
  useEffect(() => { document.documentElement.lang = lang; localStorage.setItem('hoplab-lang', lang) }, [lang])
  return <LangContext.Provider value={lang}><App setLang={set} /></LangContext.Provider>
}
createRoot(document.getElementById('root')!).render(<Root />)
