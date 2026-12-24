// SPDX-License-Identifier: GPL-3.0-or-later
import '@fontsource-variable/archivo/wdth.css'
import './style.css'
import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { get, post, save, type Info, type Plan, type Project } from './api'
import { Build } from './Build'
import { Check } from './Check'
import { Fly } from './Fly'
import { LangContext, useLang, type Lang } from './lang'
import { connect, useLive } from './live'
import { example, load, parse, store } from './project'
import { Wire } from './Wire'

type Step = 'build' | 'wire' | 'check' | 'fly'
const STEPS: [Step, string, string][] = [['build', 'Bauen', 'Build'], ['wire', 'Verschalten', 'Wire'], ['check', 'Prüfen', 'Check'], ['fly', 'Fliegen', 'Fly']]
const step0 = () => (STEPS.find(([s]) => '#' + s === location.hash)?.[0] ?? 'build')

function App({ setLang }: { setLang: (l: Lang) => void }) {
  const { L, lang } = useLang()
  const [step, setStep] = useState<Step>(step0), [info, setInfo] = useState<Info | null>(null), [error, setError] = useState('')
  const [project, setProject] = useState<Project>(() => load(lang === 'de')), [plan, setPlan] = useState<Plan | null>(null)
  const [opened, setOpened] = useState(0), [checkedKey, setCheckedKey] = useState(() => localStorage.getItem('hoplab-checked') ?? '')
  const online = useLive(l => l.online), check = useLive(l => l.check), kind = useLive(l => l.status?.kind), linked = useLive(l => !!l.status?.state.connected)
  const file = useRef<HTMLInputElement>(null)

  useEffect(() => { connect(); get<Info>('info').then(setInfo).catch(e => setError(e.message)) }, [])
  useEffect(() => { const f = () => setStep(step0()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  useEffect(() => { store(project) }, [project])

  // Positions of blocks do not matter for the result
  const key = JSON.stringify([project.rocket, project.payload, project.wiring.nodes.map(({ x, y, ...b }) => b), project.wiring.edges]) // eslint-disable-line
  useEffect(() => {
    let alive = true
    const id = setTimeout(() => post<Plan>('plan', project).then(p => alive && setPlan(p)).catch(() => {}), 80)
    return () => { alive = false; clearTimeout(id) }
  }, [key]) // eslint-disable-line

  const change = (p: Partial<Project>) => setProject(o => ({ ...o, ...p }))
  const replace = (p: Project) => { setProject(p); setOpened(n => n + 1) }
  const open = async (f?: File) => { if (f) try { replace(parse(await f.text())) } catch { alert(L('Das ist keine HopLab-Datei.', 'This is not a HopLab file.')) } }
  const bad = (area: 'report' | 'program') => plan?.[area].issues.some(i => i.level === 'error')
  const fresh = checkedKey === key, passed = fresh && check?.verdict === 'passed'
  const state: Record<Step, string> = { build: bad('report') ? 'bad' : '', wire: bad('program') ? 'bad' : '', check: check?.running ? 'busy' : passed ? 'good' : '', fly: '' }

  return <>
    <header className="top">
      <strong className="brand"><svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true"><path d="M16 1c4 4 5 8 5 12v9H11v-9c0-4 1-8 5-12z" fill="#fe3a04" /><path d="M11 17L4 30M21 17l7 13" stroke="#fff" strokeWidth="2.500" strokeLinecap="round" /></svg>HopLab</strong>
      <nav>{STEPS.map(([s, de, en]) => <a key={s} href={'#' + s} aria-current={s === step ? 'step' : undefined}>{L(de, en)}{state[s] && <i className={state[s]} title={{ bad: L('Fehler', 'Error'), good: L('bestanden', 'passed'), busy: L('läuft', 'running') }[state[s]]} />}</a>)}</nav>
      <input className="name" id="project-name" aria-label={L('Name des Projekts', 'Project name')} value={project.name} maxLength={60} onChange={e => change({ name: e.target.value })} />
      <div className="menu">
        <button onClick={() => { if (confirm(L('Neues Projekt mit dem Beispiel beginnen? Der jetzige Stand geht verloren, wenn du ihn nicht gespeichert hast.', 'Start a new project from the example? Unsaved work will be lost.'))) replace(example(lang === 'de')) }}>{L('Neu', 'New')}</button>
        <button onClick={() => file.current?.click()}>{L('Öffnen', 'Open')}</button>
        <button onClick={() => save((project.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'hoplab') + '.hoplab.json', JSON.stringify(project, null, 2), 'application/json')}>{L('Speichern', 'Save')}</button>
        <input ref={file} type="file" accept=".json" hidden onChange={e => { open(e.target.files?.[0]); e.target.value = '' }} />
        <button className="lang" onClick={() => setLang(lang === 'de' ? 'en' : 'de')} aria-label={lang === 'de' ? 'Switch to English' : 'Auf Deutsch umschalten'}>{lang === 'de' ? 'EN' : 'DE'}</button>
      </div>
    </header>
    {!online && <p className="offline" role="alert">{L('HopLab läuft nicht mehr. Starte das Programm neu, die Seite verbindet sich dann von selbst.', 'HopLab is no longer running. Restart the program and this page reconnects by itself.')}</p>}
    {online && kind === 'sim' && linked && step !== 'fly' && <a className="onpad" href="#fly">{L('Rakete steht auf dem Startplatz', 'Rocket is on the pad')}</a>}
    <main>
      {!info && <p className="loading">{error || L('Lädt ...', 'Loading ...')}</p>}
      {info && step === 'build' && <Build {...{ project, change, info, plan }} />}
      {info && step === 'wire' && <Wire key={opened} {...{ project, change, info, plan }} />}
      {info && step === 'check' && <Check {...{ project, info, plan, fresh }} started={() => { setCheckedKey(key); localStorage.setItem('hoplab-checked', key) }} go={() => { location.hash = 'fly' }} />}
      {info && step === 'fly' && <Fly {...{ project, info, plan }} checked={passed} />}
    </main>
  </>
}

function Root() {
  const [lang, set] = useState<Lang>(() => { const s = localStorage.getItem('hoplab-lang'); return s === 'de' || s === 'en' ? s : navigator.language.startsWith('de') ? 'de' : 'en' })
  useEffect(() => { document.documentElement.lang = lang; localStorage.setItem('hoplab-lang', lang) }, [lang])
  return <LangContext.Provider value={lang}><App setLang={set} /></LangContext.Provider>
}
createRoot(document.getElementById('root')!).render(<Root />)
