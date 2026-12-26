// SPDX-License-Identifier: GPL-3.0-or-later
// Wire: what the payload does in flight. Modules with functions, connected from left to right, with filters on the way.
import '@xyflow/react/dist/style.css'
import { Background, BaseEdge, Controls, EdgeLabelRenderer, getBezierPath, Handle, Position, ReactFlow, ReactFlowProvider, useEdgesState, useNodesState, useReactFlow, type Edge, type EdgeProps, type Node, type NodeProps } from '@xyflow/react'
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { post, save, type Block, type FlightResult, type Info, type Plan, type Project, type Route } from '../api'
import { OUTCOMES, useLang } from '../lang'
import { faultsOf, freeId, kitOf } from '../project'
import { same } from '../merge'
import { Issues, Mark, Panel } from '../ui'
import { AgentDialog, ImportDialog } from './Blueprint'
import { Help, MathHelp } from './Help'
import { colorOf, describe, fresh, moduleOf, routeId, scope as scopeOf, sensor, step, type Scope } from './catalog'
import { Condition, Fields } from './Fields'
import { Icon, signOf } from './icons'
import { Picker } from './Picker'

type StepNode = Node<{ block: Block }, 'step'>
type RouteEdge = Edge<{ route: Route }, 'route'>
type Ran = { time: number; height: number; step?: string; value?: string; from?: string; to?: string; passed: boolean }
type Trial = { result: FlightResult; ran: Ran[] }
type Count = { runs: Map<string, number>; routes: Map<string, [passed: number, all: number]> }
const Ctx = createContext<{ scope: Scope; count: Count | null; bad: Map<string, string>; more: (from: string) => void; ends: Set<string> }>(null!)

function StepView({ id, data: { block: b }, selected }: NodeProps<StepNode>) {
  const { L, N } = useLang(), c = useContext(Ctx), f = step(b.type), m = moduleOf(b, c.scope), d = describe(b, c.scope, L, N), runs = c.count?.runs.get(id) ?? 0
  return <div className={`step${selected ? ' selected' : ''}${f?.kind === 'trigger' ? ' first' : ''}`}>
    <div className="tile" style={{ background: colorOf(m) }}>
      {f?.kind !== 'trigger' && <Handle type="target" position={Position.Left} />}
      <Icon name={signOf(b.type, m)} size={34} />
      <Handle type="source" position={Position.Right} />
      {c.count && <b className={'runs' + (runs ? '' : ' none')} title={L('So oft im Probelauf gelaufen', 'How often it ran in the trial flight')}>{runs}</b>}
      {c.bad.has(id) && <span className="flaw"><Mark kind={c.bad.get(id) === 'error' ? 'bad' : 'warn'} /></span>}
      <button className={'more nodrag' + (c.ends.has(id) ? ' end' : '')} onClick={e => { e.stopPropagation(); c.more(id) }} aria-label={L('Nächsten Schritt anfügen', 'Add the next step')}><Icon name="plus" size={14} /></button>
    </div>
    <b>{d.title}</b><span>{d.line}</span>
    {d.origin && f?.kind === 'trigger' && <small>{d.origin.from.map(s => L(sensor(s).name)).join(', ')}</small>}
    {b.label && <em>{b.label}</em>}
  </div>
}

function RouteView({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, selected, markerEnd }: EdgeProps<RouteEdge>) {
  const { L } = useLang(), c = useContext(Ctx), [path, x, y] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition }), flow = useReactFlow()
  const r = data!.route, n = c.count?.routes.get(id), bad = c.bad.has(id), [near, setNear] = useState(false)
  // Without a filter the symbol is only there while the pointer is on the connection, to add one
  const plain = !r.filter && !r.else && !bad
  return <><g onPointerEnter={() => setNear(true)} onPointerLeave={() => setNear(false)}><BaseEdge id={id} path={path} markerEnd={markerEnd} className={c.count && !n?.[0] ? 'unused' : ''} /></g>
    <EdgeLabelRenderer><button className={`route nodrag nopan${r.filter || r.else ? ' set' : ''}${selected ? ' selected' : ''}${bad ? ' bad' : ''}${plain && !n ? ' empty' : ''}${near ? ' near' : ''}`} style={{ translate: '-50% -50%', left: x, top: y }}
      onClick={e => { e.stopPropagation(); flow.setNodes(l => l.map(n => ({ ...n, selected: false }))); flow.setEdges(l => l.map(e => ({ ...e, selected: e.id === id }))) }} aria-label={plain ? L('Filter setzen', 'Set a filter') : L('Filter der Verbindung', 'Filter of the connection')} title={plain ? L('Filter setzen', 'Set a filter') : r.filter}>
      {r.else ? <span>{L('sonst', 'else')}</span> : <>{(!n || !plain || near || selected) && <Icon name="filter" size={14} />}{r.filter && <span>{r.label || r.filter}</span>}</>}{n && <b>{n[0] === n[1] ? n[1] : `${n[0]}/${n[1]}`}</b>}</button></EdgeLabelRenderer></>
}
// Free space around the steps, more at the top for the buttons
const ROOM = { top: '76px', left: '50px', right: '60px', bottom: '40px' } as const
const nodeTypes = { step: StepView }, edgeTypes = { route: RouteView }
const toNode = (b: Block): StepNode => ({ id: b.id, type: 'step', position: { x: b.x, y: b.y }, data: { block: b } })
const toEdge = (r: Route): RouteEdge => ({ id: routeId(r), type: 'route', source: r.from, target: r.to, data: { route: r } })
const tidy = (r: Route): Route => ({ from: r.from, to: r.to, ...(r.filter?.trim() && !r.else ? { filter: r.filter } : {}), ...(r.else ? { else: true } : {}), ...(r.label ? { label: r.label } : {}) })

function Editor({ project, change, info, plan }: { project: Project; change: (p: Partial<Project>) => void; info: Info; plan: Plan | null }) {
  const { L, N, lang } = useLang(), flow = useReactFlow<StepNode, RouteEdge>()
  const [nodes, setNodes, onNodes] = useNodesState<StepNode>(project.wiring.nodes.map(toNode))
  const [edges, setEdges, onEdges] = useEdgesState<RouteEdge>(project.wiring.edges.map(toEdge))
  const [code, setCode] = useState(false), [dialog, setDialog] = useState<'' | 'import' | 'agent' | 'math'>(''), help = useMemo(() => () => setDialog('math'), []), [pick, setPick] = useState<{ from?: string; at?: { x: number; y: number } } | null>(null)
  const [undo, setUndo] = useState<{ what: string; back: Partial<Project> } | null>(null)
  const [fault, setFault] = useState(''), [trial, setTrial] = useState<Trial | null>(null), [busy, setBusy] = useState(false), [failed, setFailed] = useState('')

  // Store the diagram whenever it changes
  const wiring = useMemo(() => ({ nodes: nodes.map(n => ({ ...n.data.block, x: Math.round(n.position.x), y: Math.round(n.position.y) })), edges: edges.map(e => tidy(e.data!.route)) }), [nodes, edges])
  const key = JSON.stringify(wiring), saved = useRef(key)
  useEffect(() => { if (key !== saved.current) { saved.current = key; change({ wiring }) } }, [key]) // eslint-disable-line
  // Somebody else has changed it, or a blueprint was imported
  useEffect(() => {
    const next = { nodes: project.wiring.nodes.map(b => ({ ...b, x: Math.round(b.x), y: Math.round(b.y) })), edges: project.wiring.edges.map(tidy) }
    if (same(next, JSON.parse(saved.current))) return
    saved.current = JSON.stringify(next)
    setNodes(l => project.wiring.nodes.map(b => ({ ...l.find(n => n.id === b.id), ...toNode(b) })))
    setEdges(l => project.wiring.edges.map(r => ({ ...l.find(e => e.id === routeId(r)), ...toEdge(r) })))
  }, [project.wiring]) // eslint-disable-line

  const logic = JSON.stringify([project.rocket, project.payload, wiring.nodes.map(({ x, y, label, ...b }) => b), wiring.edges]) // eslint-disable-line
  const scope = useMemo(() => scopeOf(project, wiring.nodes, info, L), [logic, info, lang]) // eslint-disable-line
  const issues = plan?.program.issues ?? []
  const bad = useMemo(() => { const m = new Map<string, string>(); issues.forEach(i => { if (i.node && m.get(i.node) !== 'error') m.set(i.node, i.level) }); return m }, [plan]) // eslint-disable-line

  // A trial flight belongs to the steps it was flown with
  const flown = useRef('')
  useEffect(() => { if (flown.current !== logic) { setTrial(null); setFailed('') } }, [logic])
  const current = useRef(logic); current.current = logic
  const attempt = async () => {
    const mine = logic
    setBusy(true); setFailed(''); setTrial(null)
    try { const t = await post<Trial>('blueprint/try', { project: { ...project, wiring }, fault }); if (current.current === mine) { flown.current = mine; setTrial(t) } } catch (e) { flown.current = mine; setFailed((e as Error).message) }
    setBusy(false)
  }
  const count = useMemo<Count | null>(() => {
    if (!trial) return null
    const runs = new Map<string, number>(), routes = new Map<string, [number, number]>()
    for (const r of trial.ran) {
      if (r.step) runs.set(r.step, (runs.get(r.step) ?? 0) + 1)
      else { const k = r.from + '>' + r.to, [a, b] = routes.get(k) ?? [0, 0]; routes.set(k, [a + (r.passed ? 1 : 0), b + 1]) }
    }
    return { runs, routes }
  }, [trial])

  const ctx = useMemo(() => ({ scope, count, bad, more: (from: string) => setPick({ from }), ends: new Set(nodes.filter(n => step(n.data.block.type)?.kind !== 'action' && !edges.some(e => e.source === n.id)).map(n => n.id)) }), [scope, count, bad, nodes, edges])
  const chosen = nodes.filter(n => n.selected), one = chosen.length === 1 ? chosen[0].data.block : undefined, line = !chosen.length ? edges.find(e => e.selected)?.data?.route : undefined
  const clear = () => { setNodes(l => l.map(n => ({ ...n, selected: false }))); setEdges(l => l.map(e => ({ ...e, selected: false }))) }
  const edit = (id: string, p: Partial<Block>) => setNodes(l => l.map(n => (n.id === id ? { ...n, data: { block: { ...n.data.block, ...p } } } : n)))
  const editRoute = (id: string, p: Partial<Route>) => setEdges(l => l.map(e => (e.id === id ? { ...e, data: { route: { ...e.data!.route, ...p } } } : e)))
  const show = () => setTimeout(() => flow.fitView({ maxZoom: 1, padding: ROOM, duration: 200 }), 60)

  const add = (type: string, preset: Partial<Block>) => {
    const from = nodes.find(n => n.id === pick?.from), id = freeId('n', nodes.map(n => n.id)), taken = (x: number, y: number) => nodes.some(n => Math.abs(n.position.x - x) < 150 && Math.abs(n.position.y - y) < 130)
    const p = pick?.at ? { ...pick.at } : from ? { x: from.position.x + 210, y: from.position.y } : { x: 40, y: 40 }
    if (!pick?.at) while (taken(p.x, p.y)) p.y += 85
    const block = { ...fresh(type, id, scope, preset), ...p }
    setNodes(l => [...l.map(n => ({ ...n, selected: false })), { ...toNode(block), selected: true }])
    setEdges(l => [...l.map(e => ({ ...e, selected: false })), ...(from ? [toEdge({ from: from.id, to: id })] : [])])
    setPick(null); if (!pick?.at) show()
  }
  const remove = (id: string) => { setUndo({ what: L('Schritt gelöscht.', 'Step deleted.'), back: { wiring } }); setNodes(l => l.filter(n => n.id !== id)); setEdges(l => l.filter(e => e.source !== id && e.target !== id)) }
  const arrange = async () => {
    const g = await post<Project['wiring']>('blueprint/arrange', wiring)
    setUndo({ what: L('Schritte ausgerichtet.', 'Steps arranged.'), back: { wiring } })
    setNodes(l => l.map(n => { const b = g.nodes.find(x => x.id === n.id); return b ? { ...n, position: { x: b.x, y: b.y } } : n })); show()
  }
  const apply = (p: Partial<Project>) => { setUndo({ what: L('Bauplan übernommen.', 'Blueprint imported.'), back: { payload: project.payload, rocket: project.rocket, wiring } }); change(p); show() }
  const toXML = async () => { const x = await post<{ xml: string; file: string }>('blueprint/export', { ...project, wiring }); save(x.file, x.xml, 'application/xml') }
  const program = async () => { const p = await post<Plan>('plan?for=rocket', project); save('payload.lua', p.program.lua) }
  const errors = issues.some(i => i.level === 'error') || !!plan?.report.issues.some(i => i.level === 'error')
  const about = (id: string) => issues.filter(i => i.node === id)
  const kit = kitOf(info.parts, project.rocket), satellite = !!plan?.report.high?.satellite, faults = faultsOf(info, project.rocket, satellite, !!kit.legs?.legs?.folds)
  const ranOf = (id: string) => trial?.ran.filter(r => r.step === id) ?? []

  const side = one ? <Panel key={one.id} title={describe(one, scope, L, N).title} className="right">
      <p className="quiet">{L(step(one.type)?.about ?? { de: '', en: '' })}{one.type === 'count' && <> <button className="flat" onClick={help}>{L('Beispiele', 'Examples')}</button></>}</p>
      <Issues list={about(one.id)} />
      <Fields block={one} scope={scope} set={p => edit(one.id, p)} />
      <label className="field">{L('Notiz', 'Note')}<input id="step-note" value={one.label ?? ''} maxLength={60} onChange={e => edit(one.id, { label: e.target.value || undefined })} /></label>
      {trial && <section><h3>{L('Im Probelauf', 'In the trial flight')}</h3>{ranOf(one.id).length ? <ol className="ran">{ranOf(one.id).slice(0, 60).map((r, i) => <li key={i}><time>{N(r.time, 1)} s</time><span>{N(r.height, 1)} m</span><b>{r.value && Number.isFinite(+r.value) ? N(+r.value, 2) : r.value === 'nan' || r.value === '-nan' ? L('leer', 'empty') : r.value}</b></li>)}</ol> : <p className="quiet">{L('Dieser Schritt ist nicht gelaufen.', 'This step did not run.')}</p>}
        {ranOf(one.id).length > 60 && <p className="quiet">{L(`und ${ranOf(one.id).length - 60} weitere`, `and ${ranOf(one.id).length - 60} more`)}</p>}</section>}
      <div className="actions"><button onClick={() => setPick({ from: one.id })}>{L('Nächster Schritt', 'Next step')}</button><button onClick={() => remove(one.id)}>{L('Löschen', 'Delete')}</button></div>
    </Panel>
    : line ? <Panel key={routeId(line)} title={L('Verbindung', 'Connection')} className="right">
      <p className="quiet">{L('Ohne Filter geht es immer weiter. Mit Filter nur, wenn die Bedingung in diesem Moment stimmt.', 'Without a filter it always continues. With a filter only if the condition is true at that moment.')}</p>
      <Issues list={about(routeId(line))} />
      <label className="switch"><input type="checkbox" checked={!!line.else} onChange={e => editRoute(routeId(line), { else: e.target.checked || undefined })} /><span>{L('Weg für den Rest: nur, wenn kein anderer Filter gestimmt hat', 'Route for the rest: only if no other filter was true')}</span></label>
      {!line.else && <Condition key={routeId(line)} id="filter" label={L('Nur weiter, wenn', 'Only continue if')} value={line.filter ?? ''} set={filter => editRoute(routeId(line), { filter })} scope={scope} />}
      <label className="field">{L('Name', 'Name')}<input id="route-name" value={line.label ?? ''} maxLength={40} onChange={e => editRoute(routeId(line), { label: e.target.value || undefined })} /></label>
      <div className="actions"><button onClick={() => { setUndo({ what: L('Verbindung gelöscht.', 'Connection deleted.'), back: { wiring } }); setEdges(l => l.filter(e => e.id !== routeId(line))) }}>{L('Verbindung löschen', 'Delete connection')}</button></div>
    </Panel>
    : <Panel title={L('Ablauf der Nutzlast', 'What the payload does')} className="right">
      <p className="quiet">{L('Wähle einen Schritt, um ihn einzustellen. Das + daneben fügt den nächsten an. Ein Klick auf eine Verbindung setzt einen Filter.', 'Select a step to change it. The + beside it adds the next one. Click a connection to set a filter.')}</p>
      <section><h3>{L('Probelauf', 'Trial flight')}</h3><p className="quiet">{L('Ein simulierter Flug, so schnell es geht. Danach steht an jedem Schritt, wie oft er lief.', 'One simulated flight, as fast as possible. Then every step shows how often it ran.')}</p>
        <label className="field">{L('Mit Ausfall', 'With a failure')}<select id="trial-fault" value={fault} onChange={e => { setFault(e.target.value); setTrial(null) }}><option value="">{L('ohne', 'none')}</option>{faults.map(f => <option key={f.id} value={f.id}>{L(f.name)}</option>)}</select></label></section>
      <section><h3>{L('Bauplan', 'Blueprint')}</h3><p className="quiet">{L('Als XML-Datei teilen, aufheben oder von einem KI-Agenten schreiben lassen.', 'Share it as an XML file, keep it, or have an AI agent write it.')}</p>
        <div className="actions"><button onClick={toXML} disabled={!nodes.length}>{L('Exportieren', 'Export')}</button><button onClick={() => setDialog('import')}>{L('Importieren', 'Import')}</button><button onClick={() => setDialog('agent')}>{L('Mit KI-Agent', 'With an AI agent')}</button></div></section>
      <section><h3>{L('Rechnen', 'Calculate')}</h3><p className="quiet">{L('Formeln wie in einer Tabelle: umrechnen, mitzählen, Mittelwerte bilden, Werte merken.', 'Formulas like in a spreadsheet: convert, count, average, remember values.')}</p>
        <div className="actions"><button id="math-help" onClick={help}>{L('So rechnest du', 'How to calculate')}</button></div></section>
      <section><h3>{L('Zwei Programme auf der Rakete', 'Two programs on the rocket')}</h3>
        <p className="quiet"><b>{L('Flugprogramm', 'Flight program')}</b>: {L('fertig von HopLab. Es steuert Motoren, Zündung, Landung und Fallschirm.', 'comes with HopLab. It controls motors, ignition, landing and parachute.')}</p>
        <p className="quiet"><b>{L('Nutzlastprogramm', 'Payload program')}</b>: {L('entsteht aus deinen Schritten hier. Es schaltet nur die Nutzlast, damit ein Fehler darin den Flug nicht stört.', 'is made from your steps here. It only switches the payload, so that a mistake in it does not disturb the flight.')}</p>
        <div className="actions"><button onClick={() => setCode(!code)} aria-expanded={code}>{code ? L('Nutzlastprogramm ausblenden', 'Hide payload program') : L('Nutzlastprogramm ansehen', 'Show payload program')}</button><button disabled={!plan?.program.lua} onClick={program}>{L('Für die Rakete speichern', 'Save for the rocket')}</button></div></section>
    </Panel>

  return <Ctx.Provider value={ctx}><Help.Provider value={help}><div className="wire">
    <div className="canvas">
      <div className="bar"><button className="new" onClick={() => setPick({})}><Icon name="plus" size={16} />{L('Auslöser', 'Trigger')}</button><button onClick={arrange} disabled={nodes.length < 2}>{L('Ausrichten', 'Arrange')}</button>
        <button className="go" onClick={attempt} disabled={busy || errors || !nodes.length || !info.simulator} title={!info.simulator ? L('Auf diesem System gibt es keinen Simulator.', 'There is no simulator on this system.') : errors ? L('Behebe zuerst die Fehler.', 'Fix the errors first.') : undefined}><Icon name="play" size={14} />{busy ? L('Rakete fliegt ...', 'Flying ...') : L('Probelauf', 'Trial flight')}</button>
        {trial && <span className="outcome">{L(OUTCOMES[trial.result.outcome] ?? { de: trial.result.outcome, en: trial.result.outcome })}, {N(trial.result.apogee, 0)} m, {N(trial.result.time, 0)} s ({L('simuliert', 'simulated')})</span>}{failed && <span className="outcome problem">{failed}</span>}
        {undo && <span className="outcome">{undo.what} <button className="flat" onClick={() => { change(undo.back); setUndo(null) }}>{L('Rückgängig', 'Undo')}</button><button className="flat" onClick={() => setUndo(null)} aria-label={L('Ausblenden', 'Dismiss')}>×</button></span>}</div>
      <ReactFlow nodes={nodes} edges={edges} onNodesChange={onNodes} onEdgesChange={onEdges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} fitView fitViewOptions={{ maxZoom: 1, padding: ROOM }} minZoom={0.25} maxZoom={1.6}
        onBeforeDelete={async () => { setUndo({ what: L('Gelöscht.', 'Deleted.'), back: { wiring } }); return true }}
        onConnect={c => { clear(); setEdges(l => [...l, toEdge({ from: c.source, to: c.target })]) }} isValidConnection={c => c.source !== c.target && !edges.some(e => e.source === c.source && e.target === c.target)}
        onConnectEnd={(e, s) => { if (!s.toNode && s.fromNode && s.fromHandle?.type === 'source') { const t = 'changedTouches' in e ? e.changedTouches[0] : e, p = flow.screenToFlowPosition({ x: t.clientX, y: t.clientY }); setPick({ from: s.fromNode.id, at: { x: p.x - 10, y: p.y - 34 } }) } }}
        deleteKeyCode={['Backspace', 'Delete']} connectionRadius={36}>
        <Background gap={22} size={1.5} color="#c9cfc4" /><Controls showInteractive={false} />
      </ReactFlow>
      {!nodes.length && <div className="blank"><p>{L('Noch passiert im Flug nichts.', 'Nothing happens in flight yet.')}</p><button className="go" onClick={() => setPick({})}>{L('Mit einem Auslöser beginnen', 'Start with a trigger')}</button></div>}
    </div>
    {side}
    <footer className="wire-foot"><Issues list={issues} empty={L('Verschaltung vollständig.', 'Wiring complete.')} />
      {code && <pre>{plan?.program.lua || L('Behebe zuerst die Fehler.', 'Fix the errors first.')}</pre>}</footer>
    {pick && <Picker scope={scope} first={!pick.from} pick={add} close={() => setPick(null)} />}
    {dialog === 'import' && <ImportDialog project={{ ...project, wiring }} apply={apply} close={() => setDialog('')} />}
    {dialog === 'agent' && <AgentDialog project={{ ...project, wiring }} apply={apply} close={() => setDialog('')} />}
    {dialog === 'math' && <MathHelp project={{ ...project, wiring }} apply={apply} close={() => setDialog('')} />}
  </div></Help.Provider></Ctx.Provider>
}

export const Wire = (p: Parameters<typeof Editor>[0]) => <ReactFlowProvider><Editor {...p} /></ReactFlowProvider>
