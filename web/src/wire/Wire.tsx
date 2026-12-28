// SPDX-License-Identifier: GPL-3.0-or-later
// Wire: what the payload does in flight. Modules with functions, connected from left to right, with filters on the way.
import '@xyflow/react/dist/style.css'
import { Background, BaseEdge, Controls, EdgeLabelRenderer, getBezierPath, Handle, Position, ReactFlow, ReactFlowProvider, useEdgesState, useNodesState, useReactFlow, type Edge, type EdgeProps, type Node, type NodeProps } from '@xyflow/react'
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { get, post, save, type Block, type Info, type Plan, type Project, type Route } from '../api'
import { OUTCOMES, useLang } from '../lang'
import { faultsOf, freeId, kitOf, moduleName } from '../project'
import { Dialog } from '../Projects'
import { Outputs } from '../make/outputs'
import { payloadOf } from '../make/plan'
import { same } from '../merge'
import { Issues, Mark, Panel } from '../ui'
import { AgentDialog, ImportDialog } from './Blueprint'
import { Help, MathHelp } from './Help'
import { catalog, colorOf, describe, eventOrigin, fresh, moduleOf, routeId, sayCondition, sayValue, scope as scopeOf, sensor, step, type Scope } from './catalog'
import { Condition, Fields } from './Fields'
import { Icon, signOf } from './icons'
import { Picker } from './Picker'
import { Chain, chainOf, Log, RouteRuns, StepRuns, Timeline, usePlayer } from './Replay'
import { flowsOf, runsOf, verdicts, viewAt, type Ran, type Trial, type View } from './trace'
import { sameFlight, useRecorded, type Recorded } from './recorded'
import { useLive } from '../live'
import type { FlightMeta } from '../station/data'

type StepNode = Node<{ block: Block }, 'step'>
type RouteEdge = Edge<{ route: Route }, 'route'>
type LaneNode = Node<{ no: number; name: string; ran: number[]; on: boolean }, 'lane'>
type ChainNode = Node<{ block: Block; entry?: Ran; on: boolean }, 'chain'>
const Ctx = createContext<{ scope: Scope; view: View | null; ran: Ran[]; playing: boolean; bad: Map<string, string>; more: (from: string) => void; ends: Set<string>; chains: boolean }>(null!)

function StepView({ id, data: { block: b }, selected }: NodeProps<StepNode>) {
  const { L, N } = useLang(), c = useContext(Ctx), f = step(b.type), m = moduleOf(b, c.scope), d = describe(b, c.scope, L, N), runs = c.view?.runs.get(id) ?? 0
  const now = c.view && c.ran[c.view.now], live = !!now && (now.step === id || now.to === id && now.passed), on = c.view?.path.has(id), last = c.view?.last.get(id), out = last !== undefined ? c.ran[last].value : undefined
  return <div className={`step${selected ? ' selected' : ''}${f?.kind === 'trigger' ? ' first' : ''}${on ? ' on' : ''}${live && now!.step === id ? ' now' : ''}`}>
    <div className="tile" style={{ background: colorOf(m) }}>
      {f?.kind !== 'trigger' && <Handle type="target" position={Position.Left} />}
      <Icon name={signOf(b.type, m)} size={34} />
      <Handle type="source" position={Position.Right} />
      {c.view && <b className={'runs' + (runs ? '' : ' none')} title={L('So oft bis hierhin gelaufen', 'How often it ran up to here')}>{runs}</b>}
      {c.bad.has(id) && <span className="flaw"><Mark kind={c.bad.get(id) === 'error' ? 'bad' : 'warn'} /></span>}
      <button className={'more nodrag' + (c.ends.has(id) ? ' end' : '')} onClick={e => { e.stopPropagation(); c.more(id) }} aria-label={L('Nächsten Schritt anfügen', 'Add the next step')}><Icon name="plus" size={14} /></button>
    </div>
    <b>{d.title}</b><span>{d.line}</span>
    {out !== undefined && f?.kind !== 'trigger' && <strong key={last} title={L('Ergebnis', 'Output')}>{sayValue(undefined, out, c.scope, L, N)}</strong>}
    {!c.chains && d.origin && f?.kind === 'trigger' && <small>{d.origin.from.map(s => L(sensor(s).name)).join(', ')}</small>}
    {b.label && <em>{b.label}</em>}
  </div>
}

function RouteView({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, selected, markerEnd }: EdgeProps<RouteEdge>) {
  const { L, N } = useLang(), c = useContext(Ctx), [path, x, y] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition }), flow = useReactFlow()
  const r = data!.route, n = c.view?.routes.get(id), bad = c.bad.has(id), [near, setNear] = useState(false)
  // Without a filter the symbol is only there while the pointer is on the connection, to add one
  const plain = !r.filter && !r.else && !bad, words = r.filter ? sayCondition(r.filter, c.scope, L, N) : ''
  const last = c.view?.last.get(id), entry = last !== undefined ? c.ran[last] : undefined, live = last !== undefined && last === c.view!.now, on = c.view?.path.has(id)
  const met = entry && !plain ? verdicts(r.filter, entry.seen)?.map(v => sayValue(v.value, String(v.actual), c.scope, L, N)).join(', ') : ''
  return <><g onPointerEnter={() => setNear(true)} onPointerLeave={() => setNear(false)}><BaseEdge id={id} path={path} markerEnd={markerEnd} className={on ? 'on' : c.view && !n?.[0] ? 'unused' : ''} />
    {live && <circle key={last} r={7} className={'pulse' + (entry!.passed ? '' : ' held')} style={{ offsetPath: `path("${path}")` }} />}</g>
    <EdgeLabelRenderer><button className={`route nodrag nopan${r.filter || r.else ? ' set' : ''}${selected ? ' selected' : ''}${bad ? ' bad' : ''}${plain ? ' empty' : ''}${near ? ' near' : ''}${entry && !plain ? (entry.passed ? ' yes' : ' no') : ''}`} style={{ translate: '-50% -50%', left: x, top: y }}
      onClick={e => { e.stopPropagation(); flow.setNodes(l => l.map(n => ({ ...n, selected: false }))); flow.setEdges(l => l.map(e => ({ ...e, selected: e.id === id }))) }} aria-label={plain ? L('Filter setzen', 'Set a filter') : L('Filter der Verbindung', 'Filter of the connection')} title={plain ? L('Filter setzen', 'Set a filter') : words}>
      {entry && !plain ? <Mark kind={entry.passed ? 'good' : 'bad'} /> : r.else || plain && !near && !selected ? null : <Icon name="filter" size={14} />}
      {r.else ? <span>{L('sonst', 'else')}</span> : r.filter && <span>{r.label || words}{met && <em>{met}</em>}</span>}{n && !plain && <b>{n[0]}/{n[1]}</b>}</button></EdgeLabelRenderer></>
}
// Free space around the steps, more at the top for the buttons
const ROOM = { top: '76px', left: '50px', right: '60px', bottom: '40px' } as const
/** Frame around steps that belong together, with their place in the flight. */
function LaneView({ data: d }: NodeProps<LaneNode>) {
  const { L, N } = useLang(), t = d.ran
  return <div className={'lane-box' + (d.on ? ' on' : '')}><p><i>{d.no}</i><b>{d.name}</b>{t.length > 0 && <span>T+{N(t[0], 1)} s{t.length > 1 && L(`, ${t.length}-mal`, `, ${t.length} times`)}</span>}</p></div>
}
const ChainView = ({ data: d }: NodeProps<ChainNode>) => <div className={d.on ? 'on' : ''}><Chain block={d.block} scope={useContext(Ctx).scope} entry={d.entry} /></div>
const CHAIN = 236 // room for the chain left of a trigger
const nodeTypes = { step: StepView, lane: LaneView, chain: ChainView }, edgeTypes = { route: RouteView }
const toNode = (b: Block): StepNode => ({ id: b.id, type: 'step', position: { x: b.x, y: b.y }, data: { block: b } })
const toEdge = (r: Route): RouteEdge => ({ id: routeId(r), type: 'route', source: r.from, target: r.to, data: { route: r } })
const tidy = (r: Route): Route => ({ from: r.from, to: r.to, ...(r.filter?.trim() && !r.else ? { filter: r.filter } : {}), ...(r.else ? { else: true } : {}), ...(r.label ? { label: r.label } : {}) })

type Props = { id: string; project: Project; change: (p: Partial<Project>) => void; info: Info; plan: Plan | null }
/** `flight` is a flight from the pad that is shown on the steps. `fixed`: they are not the ones of today, so nothing can be changed. */
function Editor({ id: projectId, project, change, info, plan, flight, watch, fixed, note }: Props & { flight: Recorded | null; watch: (id: string) => void; fixed: boolean; note: string }) {
  const { L, N, lang } = useLang(), flow = useReactFlow<StepNode, RouteEdge>()
  const [nodes, setNodes, onNodes] = useNodesState<StepNode>(project.wiring.nodes.map(toNode))
  const [edges, setEdges, onEdges] = useEdgesState<RouteEdge>(project.wiring.edges.map(toEdge))
  const [code, setCode] = useState(false), [dialog, setDialog] = useState<'' | 'import' | 'agent' | 'math' | 'outputs'>(''), help = useMemo(() => () => setDialog('math'), []), [pick, setPick] = useState<{ from?: string; at?: { x: number; y: number } } | null>(null)
  const [undo, setUndo] = useState<{ what: string; back: Partial<Project> } | null>(null)
  const [fault, setFault] = useState(''), [tried, setTrial] = useState<Trial | null>(null), [tries, setTries] = useState(0), [busy, setBusy] = useState(false), [failed, setFailed] = useState('')

  const trial = flight?.trial ?? tried, shown = flight?.id ?? tries

  // Store the diagram whenever it changes
  const wiring = useMemo(() => ({ nodes: nodes.map(n => ({ ...n.data.block, x: Math.round(n.position.x), y: Math.round(n.position.y) })), edges: edges.map(e => tidy(e.data!.route)) }), [nodes, edges])
  const key = JSON.stringify(wiring), saved = useRef(key)
  useEffect(() => { if (key !== saved.current) { saved.current = key; if (!fixed) change({ wiring }) } }, [key]) // eslint-disable-line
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
    watch(''); setBusy(true); setFailed(''); setTrial(null)
    try { const t = await post<Trial>('blueprint/try', { project: { ...project, wiring }, fault }); if (current.current === mine) { flown.current = mine; clear(); setTries(n => n + 1); setTrial(t) } } catch (e) { flown.current = mine; setFailed((e as Error).message) }
    setBusy(false)
  }
  // Twice, because the canvas gets smaller or larger with the timeline
  useEffect(() => { show(); const t = setTimeout(show, 300); return () => clearTimeout(t) }, [!!trial, shown]) // eslint-disable-line
  const player = usePlayer(trial, shown, flight?.clock), view = useMemo(() => (trial ? viewAt(trial.ran, player.k) : null), [trial, player.k]), runs = useMemo(() => runsOf(trial?.ran ?? []), [trial])
  // Large blueprints: go along with the flow that starts for the first time, and show everything again at the end
  const tiny = useRef(false), followed = useRef(new Set<string>())
  useEffect(() => { followed.current.clear(); const t = setTimeout(() => { tiny.current = flow.getZoom() < 0.75 }, 650); return () => clearTimeout(t) }, [!!trial, shown]) // eslint-disable-line
  useEffect(() => {
    const r = trial && player.playing && tiny.current && trial.ran[player.k - 1], f = r && flows.find(x => x.steps.includes(r.step ?? r.from!))
    if (f && !followed.current.has(f.id)) { followed.current.add(f.id); flow.fitView({ nodes: [{ id: 'lane:' + f.id }], maxZoom: 1, padding: ROOM, duration: 450 }) }
  }, [player.k]) // eslint-disable-line
  useEffect(() => { if (trial && !player.playing && tiny.current && player.k === trial.ran.length) show() }, [player.playing]) // eslint-disable-line
  const [chains, setChains] = useState(() => matchMedia('(min-width: 900px)').matches)
  const triggers = useMemo(() => new Set(catalog().functions.filter(f => f.kind === 'trigger').map(f => f.type)), [])
  const flows = useMemo(() => flowsOf(wiring.nodes, wiring.edges, catalog().order, triggers, trial && !trial.live ? new Map(runs.map(r => [r.trigger, r.start] as const).reverse()) : undefined), [logic, wiring, runs, trial?.live]) // eslint-disable-line
  // Frames and chains are drawn from the steps, they are not part of the blueprint. Their size is known, fitting the view needs it.
  const drawn = useMemo<Node[]>(() => {
    const now = view && trial!.ran[view.now]?.run, out: Node[] = []
    flows.forEach((f, i) => {
      const own = nodes.filter(n => f.steps.includes(n.id)), first = f.triggers.map(id => nodes.find(n => n.id === id)!)
      if (!own.length) return
      const x = Math.min(...own.map(n => n.position.x), ...(chains ? first.map(n => n.position.x - CHAIN) : [])) - 22, y = Math.min(...own.map(n => n.position.y)) - 62
      const width = Math.max(...own.map(n => n.position.x)) + 216 - x, height = Math.max(...own.map(n => n.position.y)) + 142 - y
      const names = first.map(n => describe(n.data.block, scope, L, N).line), fixed = { draggable: false, selectable: false, deletable: false, connectable: false, focusable: false }
      out.push({ id: 'lane:' + f.id, type: 'lane', position: { x, y }, width, height, measured: { width, height }, zIndex: -2, ...fixed, style: { pointerEvents: 'none' }, data: { no: i + 1, name: names.join(L(' oder ', ' or ')) || L('Ohne Auslöser', 'Without a trigger'), ran: runs.filter(r => f.steps.includes(r.trigger)).map(r => r.time), on: runs.some(r => r.run === now && f.steps.includes(r.trigger)) } })
      if (chains) first.forEach(n => { if (chainOf(n.data.block, scope)) { const last = view?.last.get(n.id); out.push({ id: 'chain:' + n.id, type: 'chain', position: { x: n.position.x - CHAIN, y: n.position.y - 26 }, width: 214, height: 128, measured: { width: 214, height: 128 }, zIndex: -1, ...fixed, data: { block: n.data.block, entry: last !== undefined ? trial!.ran[last] : undefined, on: !!view?.path.has(n.id) } }) } })
    })
    return out
  }, [nodes, flows, view, chains, scope, runs]) // eslint-disable-line

  const ctx = useMemo(() => ({ scope, view, ran: trial?.ran ?? [], playing: player.playing, chains, bad, more: (from: string) => setPick({ from }), ends: new Set(nodes.filter(n => step(n.data.block.type)?.kind !== 'action' && !edges.some(e => e.source === n.id)).map(n => n.id)) }), [scope, view, trial, player.playing, chains, bad, nodes, edges])
  const chosen = nodes.filter(n => n.selected), one = chosen.length === 1 ? chosen[0].data.block : undefined, line = !chosen.length ? edges.find(e => e.selected)?.data?.route : undefined
  const clear = () => { setNodes(l => l.map(n => ({ ...n, selected: false }))); setEdges(l => l.map(e => ({ ...e, selected: false }))) }
  useEffect(() => { const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('.dialog')) clear() }; addEventListener('keydown', esc); return () => removeEventListener('keydown', esc) }, []) // eslint-disable-line
  const edit = (id: string, p: Partial<Block>) => setNodes(l => l.map(n => (n.id === id ? { ...n, data: { block: { ...n.data.block, ...p } } } : n)))
  const editRoute = (id: string, p: Partial<Route>) => setEdges(l => l.map(e => (e.id === id ? { ...e, data: { route: { ...e.data!.route, ...p } } } : e)))
  function show() { setTimeout(() => flow.fitView({ maxZoom: 1, padding: ROOM, duration: 200 }), 60) }

  const add = (type: string, preset: Partial<Block>) => {
    const from = nodes.find(n => n.id === pick?.from), id = freeId('n', nodes.map(n => n.id)), taken = (x: number, y: number) => nodes.some(n => Math.abs(n.position.x - x) < 150 && Math.abs(n.position.y - y) < 130)
    const p = pick?.at ? { ...pick.at } : from ? { x: from.position.x + 240, y: from.position.y } : { x: 40, y: 40 }
    if (!pick?.at) while (taken(p.x, p.y)) p.y += 85
    const block = { ...fresh(type, id, scope, preset), ...p }
    setNodes(l => [...l.map(n => ({ ...n, selected: false })), { ...toNode(block), selected: true }])
    setEdges(l => [...l.map(e => ({ ...e, selected: false })), ...(from ? [toEdge({ from: from.id, to: id })] : [])])
    setPick(null); if (!pick?.at) show()
  }
  const remove = (id: string) => { setUndo({ what: L('Schritt gelöscht.', 'Step deleted.'), back: { wiring } }); setNodes(l => l.filter(n => n.id !== id)); setEdges(l => l.filter(e => e.source !== id && e.target !== id)) }
  const arrange = async (self = false) => {
    const g = await post<Project['wiring']>('blueprint/arrange', { ...wiring, order: flows.map(f => f.id) })
    if (!self) setUndo({ what: L('Schritte ausgerichtet.', 'Steps arranged.'), back: { wiring } })
    setNodes(l => l.map(n => { const b = g.nodes.find(x => x.id === n.id); return b ? { ...n, position: { x: b.x, y: b.y } } : n })); show()
  }
  // A new step or connection can push one flow into another. Then everything moves to its place. Dragging changes nothing.
  const shape = JSON.stringify([wiring.nodes.map(n => n.id), wiring.edges.map(routeId)])
  useEffect(() => {
    const f = drawn.filter(n => n.type === 'lane').map(n => ({ x: n.position.x, y: n.position.y, w: n.width!, h: n.height! }))
    if (f.some((a, i) => f.some((b, k) => k > i && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h))) arrange(true)
  }, [shape]) // eslint-disable-line
  const apply = (p: Partial<Project>) => { setUndo({ what: L('Bauplan übernommen.', 'Blueprint imported.'), back: { payload: project.payload, rocket: project.rocket, wiring } }); change(p); show() }
  const toXML = async () => { const x = await post<{ xml: string; file: string }>('blueprint/export', { ...project, wiring }); save(x.file, x.xml, 'application/xml') }
  const program = async () => { const p = await post<Plan>('plan?for=rocket', project); save('payload.lua', p.program.lua) }
  // Flights from the pad: the one that stands there or flies, and the recorded ones of this project
  const pad = useLive(l => (l.status?.kind === 'sim' && l.status.stage !== 'failed' ? l.status.flight : '')), over = useLive(l => l.status?.stage === 'finished'), [list, setList] = useState<FlightMeta[]>([])
  useEffect(() => { get<FlightMeta[] | null>('flights').then(l => setList((l ?? []).filter(f => f.steps && f.project === projectId))).catch(() => {}) }, [projectId, pad, over])
  const errors = issues.some(i => i.level === 'error') || !!plan?.report.issues.some(i => i.level === 'error')
  const about = (id: string) => issues.filter(i => i.node === id)
  const kit = kitOf(info.parts, project.rocket), satellite = !!plan?.report.high?.satellite, faults = faultsOf(info, project.rocket, satellite, !!kit.legs?.legs?.folds)
  const common = trial && { trial, scope, blocks: new Map(nodes.map(n => [n.id, n.data.block])), routes: new Map(edges.map(e => [e.id, e.data!.route])) }
  const own = one?.type === 'phase' ? eventOrigin(one.phase, project.rocket)?.own : undefined

  const pads = list.length > 0 && <section><h3>{L('Flüge vom Startplatz', 'Flights from the pad')}</h3><label className="field">{L('Aufgezeichneten Flug zeigen', 'Show a recorded flight')}<select id="wire-flight" value={list.some(f => f.id === flight?.id) ? flight!.id : ''} onChange={e => watch(e.target.value)}><option value="">{L('keinen', 'none')}</option>
        {list.map(f => <option key={f.id} value={f.id}>{new Date(f.started).toLocaleString(lang, { dateStyle: 'short', timeStyle: 'short' })}, {N(f.height)} m{f.note && ', ' + f.note.slice(0, 40)}</option>)}</select></label></section>

  const side = one ? <Panel key={one.id} title={describe(one, scope, L, N).title} className="right">
      <p className="quiet">{L(step(one.type)?.about ?? { de: '', en: '' })}{one.type === 'count' && <> <button className="flat" onClick={help}>{L('Beispiele', 'Examples')}</button></>}</p>
      <Issues list={about(one.id)} />
      {common && <StepRuns id={one.id} player={player} {...common} />}
      {!fixed && <Fields block={one} scope={scope} set={p => edit(one.id, p)} />}
      {own && !fixed && <div className="own"><small>{L('Dieselbe Regel als Bedingung', 'The same rule as a condition')}: {sayCondition(own, scope, L, N)}</small><button onClick={() => { setUndo({ what: L('Ereignis durch eigene Regel ersetzt.', 'Event replaced by a rule of your own.'), back: { wiring } }); edit(one.id, { type: 'when', expr: own, value: 0, phase: undefined }) }}>{L('Als eigene Regel ändern', 'Change as your own rule')}</button></div>}
      {!fixed && <><label className="field">{L('Notiz', 'Note')}<input id="step-note" value={one.label ?? ''} maxLength={60} onChange={e => edit(one.id, { label: e.target.value || undefined })} /></label>
      <div className="actions"><button onClick={() => setPick({ from: one.id })}>{L('Nächster Schritt', 'Next step')}</button><button onClick={() => remove(one.id)}>{L('Löschen', 'Delete')}</button></div></>}
    </Panel>
    : line ? <Panel key={routeId(line)} title={L('Verbindung', 'Connection')} className="right">
      <p className="quiet">{L('Ohne Filter geht es immer weiter. Mit Filter nur, wenn die Bedingung in diesem Moment stimmt.', 'Without a filter it always continues. With a filter only if the condition is true at that moment.')}</p>
      <Issues list={about(routeId(line))} />
      {common && <RouteRuns id={routeId(line)} player={player} {...common} />}
      {!fixed && <><label className="switch"><input type="checkbox" checked={!!line.else} onChange={e => editRoute(routeId(line), { else: e.target.checked || undefined })} /><span>{L('Weg für den Rest: nur, wenn kein anderer Filter gestimmt hat', 'Route for the rest: only if no other filter was true')}</span></label>
      {!line.else && <Condition key={routeId(line)} id="filter" label={L('Nur weiter, wenn', 'Only continue if')} value={line.filter ?? ''} set={filter => editRoute(routeId(line), { filter })} scope={scope} />}
      <label className="field">{L('Name', 'Name')}<input id="route-name" value={line.label ?? ''} maxLength={40} onChange={e => editRoute(routeId(line), { label: e.target.value || undefined })} /></label>
      <div className="actions"><button onClick={() => { setUndo({ what: L('Verbindung gelöscht.', 'Connection deleted.'), back: { wiring } }); setEdges(l => l.filter(e => e.id !== routeId(line))) }}>{L('Verbindung löschen', 'Delete connection')}</button></div></>}
    </Panel>
    : <Panel title={L('Ablauf der Nutzlast', 'What the payload does')} className="right">
      {common && <Log runs={runs} player={player} flowNo={id => flows.findIndex(f => f.steps.includes(id)) + 1} {...common} />}
      {pads}
      {!fixed && <><p className="quiet">{L('Wähle einen Schritt, um ihn einzustellen. Das + daneben fügt den nächsten an. Ein Klick auf eine Verbindung setzt einen Filter.', 'Select a step to change it. The + beside it adds the next one. Click a connection to set a filter.')}</p>
      <section><h3>{L('Probelauf', 'Trial flight')}</h3><p className="quiet">{L('Ein simulierter Flug, so schnell es geht. Danach kannst du ihn abspielen und an jedem Schritt sehen, was ihn ausgelöst hat und welche Werte er bekam.', 'One simulated flight, as fast as possible. Then you can play it back and see at every step what started it and which values it got.')}</p>
        <label className="field">{L('Mit Ausfall', 'With a failure')}<select id="trial-fault" value={fault} onChange={e => { setFault(e.target.value); setTrial(null) }}><option value="">{L('ohne', 'none')}</option>{faults.map(f => <option key={f.id} value={f.id}>{L(f.name)}</option>)}</select></label></section>
      <section><h3>{L('Bauplan', 'Blueprint')}</h3><p className="quiet">{L('Als XML-Datei teilen, aufheben oder von einem KI-Agenten schreiben lassen.', 'Share it as an XML file, keep it, or have an AI agent write it.')}</p>
        <div className="actions"><button onClick={toXML} disabled={!nodes.length}>{L('Exportieren', 'Export')}</button><button onClick={() => setDialog('import')}>{L('Importieren', 'Import')}</button><button onClick={() => setDialog('agent')}>{L('Mit KI-Agent', 'With an AI agent')}</button></div></section>
      <section><h3>{L('Rechnen', 'Calculate')}</h3><p className="quiet">{L('Formeln wie in einer Tabelle: umrechnen, mitzählen, Mittelwerte bilden, Werte merken.', 'Formulas like in a spreadsheet: convert, count, average, remember values.')}</p>
        <div className="actions"><button id="math-help" onClick={help}>{L('So rechnest du', 'How to calculate')}</button></div></section>
      <section><h3>{L('Zwei Programme auf der Rakete', 'Two programs on the rocket')}</h3>
        <p className="quiet"><b>{L('Flugprogramm', 'Flight program')}</b>: {L('fertig von HopLab. Es steuert Motoren, Zündung, Landung und Fallschirm.', 'comes with HopLab. It controls motors, ignition, landing and parachute.')}</p>
        <p className="quiet"><b>{L('Nutzlastprogramm', 'Payload program')}</b>: {L('entsteht aus deinen Schritten hier. Es schaltet nur die Nutzlast, damit ein Fehler darin den Flug nicht stört.', 'is made from your steps here. It only switches the payload, so that a mistake in it does not disturb the flight.')}</p>
        <div className="actions"><button id="what-switches" onClick={() => setDialog('outputs')}>{L('Was schaltet was', 'What switches what')}</button><button onClick={() => setCode(!code)} aria-expanded={code}>{code ? L('Nutzlastprogramm ausblenden', 'Hide payload program') : L('Nutzlastprogramm ansehen', 'Show payload program')}</button><button disabled={!plan?.program.lua} onClick={program}>{L('Für die Rakete speichern', 'Save for the rocket')}</button></div></section></>}
    </Panel>

  return <Ctx.Provider value={ctx}><Help.Provider value={help}><div className={'wire' + (fixed ? ' fixed' : '')}>
    <div className="canvas">
      <div className="bar">{fixed && <p className="then">{L('Bauplan, wie er bei diesem Flug war. Dein heutiger ist anders.', 'The blueprint as it was in this flight. The one of today is different.')} <button onClick={() => watch('')}>{L('Zum heutigen Bauplan', 'To the blueprint of today')}</button></p>}
        {!fixed && <><button className="new" onClick={() => setPick({})}><Icon name="plus" size={16} />{L('Auslöser', 'Trigger')}</button><button onClick={() => arrange()} disabled={nodes.length < 2}>{L('Ausrichten', 'Arrange')}</button><button onClick={() => setChains(!chains)} aria-pressed={chains} id="wire-chains">{L('Herkunft', 'Origins')}</button>
        {pad && pad !== flight?.id && <button id="wire-pad" onClick={() => watch(pad)}>{over ? L('Letzten Flug zeigen', 'Show the last flight') : L('Flug live verfolgen', 'Follow the flight live')}</button>}
        <button className="go" onClick={attempt} disabled={busy || errors || !nodes.length || !info.simulator} title={!info.simulator ? L('Auf diesem System gibt es keinen Simulator.', 'There is no simulator on this system.') : errors ? L('Behebe zuerst die Fehler.', 'Fix the errors first.') : undefined}><Icon name="play" size={14} />{busy ? L('Rakete fliegt ...', 'Flying ...') : L('Probelauf', 'Trial flight')}</button></>}
        {note && <span className="outcome problem">{note}</span>}
        {trial?.result && <span className="outcome">{L(OUTCOMES[trial.result.outcome] ?? { de: trial.result.outcome, en: trial.result.outcome })}, {N(trial.result.apogee, 0)} m, {N(trial.result.time, 0)} s ({L('simuliert', 'simulated')})</span>}{failed && <span className="outcome problem">{failed}</span>}
        {undo && <span className="outcome">{undo.what} <button className="flat" onClick={() => { const w = undo.back.wiring; if (w) { setNodes(w.nodes.map(toNode)); setEdges(w.edges.map(toEdge)) } change(undo.back); setUndo(null) }}>{L('Rückgängig', 'Undo')}</button><button className="flat" onClick={() => setUndo(null)} aria-label={L('Ausblenden', 'Dismiss')}>×</button></span>}</div>
      <ReactFlow<Node, RouteEdge> nodesDraggable={!fixed} nodesConnectable={!fixed} nodes={[...drawn, ...nodes]} edges={edges} onNodesChange={c => { drawn.forEach(n => c.removeForNode(n.id)); onNodes(c as Parameters<typeof onNodes>[0]) }} onEdgesChange={onEdges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} fitView fitViewOptions={{ maxZoom: 1, padding: ROOM }} minZoom={0.25} maxZoom={1.6}
        onBeforeDelete={async () => { setUndo({ what: L('Gelöscht.', 'Deleted.'), back: { wiring } }); return true }}
        onConnect={c => { clear(); setEdges(l => [...l, toEdge({ from: c.source, to: c.target })]) }} isValidConnection={c => c.source !== c.target && !edges.some(e => e.source === c.source && e.target === c.target)}
        onConnectEnd={(e, s) => { if (!s.toNode && s.fromNode && s.fromHandle?.type === 'source') { const t = 'changedTouches' in e ? e.changedTouches[0] : e, p = flow.screenToFlowPosition({ x: t.clientX, y: t.clientY }); setPick({ from: s.fromNode.id, at: { x: p.x - 10, y: p.y - 34 } }) } }}
        deleteKeyCode={fixed ? null : ['Backspace', 'Delete']} connectionRadius={36}>
        <Background gap={22} size={1.5} color="#c9cfc4" /><Controls showInteractive={false} fitViewOptions={{ maxZoom: 1, padding: ROOM }} />
      </ReactFlow>
      {!nodes.length && <div className="blank"><p>{L('Noch passiert im Flug nichts.', 'Nothing happens in flight yet.')}</p><button className="go" onClick={() => setPick({})}>{L('Mit einem Auslöser beginnen', 'Start with a trigger')}</button></div>}
    </div>
    {common && <Timeline runs={runs} flows={flows} player={player} close={() => (flight ? watch('') : setTrial(null))} {...common} />}
    {side}
    {!fixed && <footer className="wire-foot"><Issues list={issues} empty={L('Verschaltung vollständig.', 'Wiring complete.')} />
      {code && <pre>{plan?.program.lua || L('Behebe zuerst die Fehler.', 'Fix the errors first.')}</pre>}</footer>}
    {pick && <Picker scope={scope} first={!pick.from} pick={add} close={() => setPick(null)} />}
    {dialog === 'import' && <ImportDialog project={{ ...project, wiring }} apply={apply} close={() => setDialog('')} />}
    {dialog === 'agent' && <AgentDialog project={{ ...project, wiring }} apply={apply} close={() => setDialog('')} />}
    {dialog === 'outputs' && <Dialog title={L('Was schaltet was', 'What switches what')} close={() => setDialog('')} wide><p>{L('Zündung, Fallschirm und Klappe löst das Flugprogramm selbst aus. Deine Schritte können darauf reagieren, sie aber nicht auslösen.', 'The flight program sets off ignition, parachute and hatch by itself. Your steps can react to them, but not set them off.')}</p><Outputs project={project} outputs={payloadOf(kit, project.payload.flatMap((p, i) => { const part = info.parts.find(x => x.kind === 'payload' && x.id === p.module); return part ? [{ part, name: moduleName(project.payload, i, part, L) }] : [] }), project.rocket).outputs} /><p><a href="#make">{L('Bauteile und Zündkreis unter Fertigen', 'Parts and igniter circuit in Make')}</a></p></Dialog>}
    {dialog === 'math' && <MathHelp project={{ ...project, wiring }} apply={apply} close={() => setDialog('')} />}
  </div></Help.Provider></Ctx.Provider>
}

const inHash = () => location.hash.match(/^#program\/([\w-]+)$/)?.[1] ?? ''
/** The steps of the project, or those of a flight if the address says so: #program/<flight>. */
export function Wire(p: Props) {
  const [id, setId] = useState(inHash), { flight, error } = useRecorded(id)
  useEffect(() => { const f = () => setId(inHash()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  const watch = (to: string) => { if (to !== id) { setId(to); history.replaceState(null, '', to ? '#program/' + to : '#program') } }
  // Once the blueprint is changed here, the flight no longer belongs to it. If somebody else changes it, the flown one stays on show.
  const fixed = !!flight && !sameFlight(flight.project, p.project)
  const change = (c: Partial<Project>) => { if (flight && !sameFlight(flight.project, { ...p.project, ...c })) watch(''); p.change(c) }
  return <ReactFlowProvider key={fixed ? id : ''}><Editor {...p} {...(fixed ? { project: flight.project, plan: null } : {})} {...{ change, flight, watch, fixed }} note={error} /></ReactFlowProvider>
}
