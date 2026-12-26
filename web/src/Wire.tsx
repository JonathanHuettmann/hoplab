// SPDX-License-Identifier: GPL-3.0-or-later
import '@xyflow/react/dist/style.css'
import { Background, Controls, Handle, Position, ReactFlow, ReactFlowProvider, addEdge, useEdgesState, useNodesState, useReactFlow, type Edge, type Node, type NodeProps } from '@xyflow/react'
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { post, save, type Block, type Info, type Plan, type Project, type RocketConfig, type Text } from './api'
import { phaseName, useLang } from './lang'
import { CAMERAS, eventsOf, freeId, moduleName, variant, withCameras } from './project'
import { same } from './merge'
import { eventOrigin, moduleRule, VALUES } from './sources'
import { From, Issues } from './ui'

type Kind = 'trigger' | 'logic' | 'action'
const TYPES: Record<string, { kind: Kind; name: Text; hint: Text; start: Partial<Block> }> = {
  phase: { kind: 'trigger', name: { de: 'Flugereignis', en: 'Flight event' }, hint: { de: 'zum Beispiel am Gipfel', en: 'for example at the top' }, start: { phase: 'FALL' } },
  value: { kind: 'trigger', name: { de: 'Messwert erreicht', en: 'Value reached' }, hint: { de: 'zum Beispiel über 20 m Höhe', en: 'for example above 20 m' }, start: { signal: 'height', op: '>', value: 20 } },
  timer: { kind: 'trigger', name: { de: 'Regelmäßig', en: 'At intervals' }, hint: { de: 'im Flug alle paar Sekunden', en: 'every few seconds in flight' }, start: { value: 1 } },
  if: { kind: 'logic', name: { de: 'Nur wenn', en: 'Only if' }, hint: { de: 'lässt durch, wenn es stimmt', en: 'passes on if true' }, start: { signal: 'height', op: '>', value: 10 } },
  delay: { kind: 'logic', name: { de: 'Warten', en: 'Wait' }, hint: { de: 'macht später weiter', en: 'continues later' }, start: { value: 1 } },
  once: { kind: 'logic', name: { de: 'Nur einmal', en: 'Only once' }, hint: { de: 'lässt nur das erste Mal durch', en: 'passes on the first time only' }, start: {} },
  switch: { kind: 'action', name: { de: 'Ausgang schalten', en: 'Switch output' }, hint: { de: 'Kamera, Licht, Versuch', en: 'camera, light, experiment' }, start: { mode: 'pulse', value: 0.5 } },
  record: { kind: 'action', name: { de: 'Messwerte aufzeichnen', en: 'Record values' }, hint: { de: 'als CSV-Datei', en: 'as a CSV file' }, start: { mode: 'start' } },
  message: { kind: 'action', name: { de: 'Meldung senden', en: 'Send message' }, hint: { de: 'erscheint in der Zentrale', en: 'appears in the control centre' }, start: { text: '' } },
}
const KINDS: [Kind, Text][] = [['trigger', { de: 'Auslöser', en: 'Trigger' }], ['logic', { de: 'Bedingung', en: 'Condition' }], ['action', { de: 'Aktion', en: 'Action' }]]

type Option = { value: string; label: string; unit?: string; rule?: string }
type BlockNode = Node<{ block: Block }, 'block'>
const Ctx = createContext<{ rocket: RocketConfig; signals: Option[]; outputs: Option[]; edit: (id: string, p: Partial<Block>) => void; remove: (id: string) => void }>(null!)

/** Number field that keeps what is being typed and stores only valid numbers. */
function Num({ value, onChange, label, step = 1 }: { value?: number; onChange: (v: number) => void; label: string; step?: number }) {
  const [text, setText] = useState(String(value ?? 0))
  useEffect(() => { if (+text !== (value ?? 0)) setText(String(value ?? 0)) }, [value]) // eslint-disable-line
  return <input className="nodrag num" type="number" step={step} aria-label={label} value={text} onChange={e => { setText(e.target.value); if (e.target.value !== '' && Number.isFinite(+e.target.value)) onChange(+e.target.value) }} />
}
function Pick({ value, options, onChange, label, gone }: { value?: string; options: Option[]; onChange: (v: string) => void; label: string; gone: string }) {
  const known = options.some(o => o.value === value)
  return <select className="nodrag" aria-label={label} value={value ?? ''} onChange={e => onChange(e.target.value)}>
    {!known && <option value={value ?? ''} disabled>{gone}</option>}{options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
}

function BlockView({ data: { block: b }, selected }: NodeProps<BlockNode>) {
  const { L } = useLang(), c = useContext(Ctx), t = TYPES[b.type]
  if (!t) return null
  const set = (p: Partial<Block>) => c.edit(b.id, p), gone = L('fehlt, bitte wählen', 'missing, please choose')
  const signal = c.signals.find(s => s.value === b.signal), unit = signal?.unit
  const compare = <><Pick label={L('Messwert', 'Value')} gone={gone} value={b.signal} options={c.signals} onChange={signal => set({ signal })} />
    <div className="line"><select className="nodrag" aria-label={L('Vergleich', 'Comparison')} value={b.op} onChange={e => set({ op: e.target.value })}><option value=">">{L('über', 'above')}</option><option value="<">{L('unter', 'below')}</option></select>
      <Num label={L('Grenze', 'Limit')} value={b.value} onChange={value => set({ value })} /><span>{unit}</span></div>{VALUES[b.signal ?? ''] ? <From origin={VALUES[b.signal!]} /> : signal?.rule && <div className="from"><small>{signal.rule}</small></div>}</>
  return <div className={`block ${t.kind}${selected ? ' selected' : ''}`}>
    {t.kind !== 'trigger' && <Handle type="target" position={Position.Left} />}
    <header><b>{L(t.name)}</b><button className="nodrag" onClick={() => c.remove(b.id)} aria-label={L('Baustein löschen', 'Delete block')}>×</button></header>
    <div className="fields">
      {b.type === 'phase' && <Pick label={L('Ereignis', 'Event')} gone={gone} value={b.phase} options={eventsOf(c.rocket).map(p => ({ value: p, label: L(phaseName(p, variant(c.rocket))) }))} onChange={phase => set({ phase })} />}
      {b.type === 'phase' && <From origin={eventOrigin(b.phase, c.rocket)} />}
      {(b.type === 'value' || b.type === 'if') && compare}
      {b.type === 'timer' && <div className="line"><span>{L('alle', 'every')}</span><Num label={L('Sekunden', 'Seconds')} step={0.5} value={b.value} onChange={value => set({ value })} /><span>s</span></div>}
      {b.type === 'delay' && <div className="line"><Num label={L('Sekunden', 'Seconds')} step={0.5} value={b.value} onChange={value => set({ value })} /><span>{L('Sekunden', 'seconds')}</span></div>}
      {b.type === 'once' && <span className="quiet">{L('pro Flug', 'per flight')}</span>}
      {b.type === 'switch' && <><Pick label={L('Ausgang', 'Output')} gone={c.outputs.length ? gone : L('kein Modul mit Ausgang', 'no module with an output')} value={b.output} options={c.outputs} onChange={output => set({ output })} />
        <div className="line"><select className="nodrag" aria-label={L('Schalten', 'Switch')} value={b.mode} onChange={e => set({ mode: e.target.value, value: e.target.value === 'pulse' && !b.value ? 0.5 : b.value })}>
          <option value="on">{L('an', 'on')}</option><option value="off">{L('aus', 'off')}</option><option value="pulse">{L('kurz an', 'on for')}</option></select>
          {b.mode === 'pulse' && <><Num label={L('Dauer', 'Duration')} step={0.1} value={b.value} onChange={value => set({ value })} /><span>s</span></>}</div></>}
      {b.type === 'record' && <select className="nodrag" aria-label={L('Aufzeichnung', 'Recording')} value={b.mode} onChange={e => set({ mode: e.target.value })}><option value="start">{L('starten', 'start')}</option><option value="stop">{L('beenden', 'stop')}</option></select>}
      {b.type === 'message' && <input className="nodrag" maxLength={40} aria-label={L('Text', 'Text')} placeholder={L('Text der Meldung', 'Message text')} value={b.text ?? ''} onChange={e => set({ text: e.target.value })} />}
    </div>
    {t.kind !== 'action' && <Handle type="source" position={Position.Right} />}
  </div>
}
const nodeTypes = { block: BlockView }

function Editor({ project, change, info, plan }: { project: Project; change: (p: Partial<Project>) => void; info: Info; plan: Plan | null }) {
  const { L, lang } = useLang(), flow = useReactFlow<BlockNode>(), area = useRef<HTMLDivElement>(null)
  const [nodes, setNodes, onNodes] = useNodesState<BlockNode>(project.wiring.nodes.map(b => ({ id: b.id, type: 'block', position: { x: b.x, y: b.y }, data: { block: b } })))
  const [edges, setEdges, onEdges] = useEdgesState<Edge>(project.wiring.edges.map(e => ({ id: e.from + '-' + e.to, source: e.from, target: e.to })))
  const [code, setCode] = useState(false)

  // Store the diagram whenever it changes
  const wiring = useMemo(() => ({
    nodes: nodes.map(n => ({ ...n.data.block, x: Math.round(n.position.x), y: Math.round(n.position.y) })),
    edges: edges.map(e => ({ from: e.source, to: e.target })),
  }), [nodes, edges])
  const key = JSON.stringify(wiring), saved = useRef(key)
  useEffect(() => { if (key !== saved.current) { saved.current = key; change({ wiring }) } }, [key]) // eslint-disable-line
  // Somebody else has changed it
  useEffect(() => {
    const next = JSON.stringify({ nodes: project.wiring.nodes.map(b => ({ ...b, x: Math.round(b.x), y: Math.round(b.y) })), edges: project.wiring.edges.map(e => ({ from: e.from, to: e.to })) })
    if (same(JSON.parse(next), JSON.parse(saved.current))) return
    saved.current = next
    setNodes(l => project.wiring.nodes.map(b => ({ ...l.find(n => n.id === b.id), id: b.id, type: 'block', position: { x: b.x, y: b.y }, data: { block: b } })))
    setEdges(project.wiring.edges.map(e => ({ id: e.from + '-' + e.to, source: e.from, target: e.to })))
  }, [project.wiring]) // eslint-disable-line

  const ctx = useMemo(() => {
    const signals: Option[] = [{ value: 'height', label: L('Höhe', 'Height'), unit: 'm' }, { value: 'speed', label: L('Steiggeschwindigkeit', 'Climb speed'), unit: 'm/s' },
      { value: 'load', label: L('Beschleunigung', 'Acceleration'), unit: 'g' }, { value: 'battery', label: L('Akkuspannung', 'Battery voltage'), unit: 'V' }]
    const outputs: Option[] = []
    const placed = withCameras(project)
    for (const [i, p] of placed.entries()) {
      const m = info.parts.find(x => x.id === p.module)
      if (!m) continue
      const name = p.uid === CAMERAS ? L('Kameras', 'Cameras') : moduleName(placed, i, m, L)
      m.signals?.filter(s => !p.signals?.[s.id]?.off).forEach(s => signals.push({ value: p.uid + '.' + s.id, label: name + ': ' + L(s.name), unit: s.unit, rule: L(moduleRule(m)) }))
      m.outputs?.forEach(o => outputs.push({ value: p.uid + '.' + o.id, label: name + ': ' + L(o.name) }))
    }
    return { rocket: project.rocket, signals, outputs,
      edit: (id: string, p: Partial<Block>) => setNodes(l => l.map(n => (n.id === id ? { ...n, data: { block: { ...n.data.block, ...p } } } : n))),
      remove: (id: string) => { setNodes(l => l.filter(n => n.id !== id)); setEdges(l => l.filter(e => e.source !== id && e.target !== id)) } }
  }, [project.payload, info, lang, project.rocket]) // eslint-disable-line

  const add = (type: string, at?: { x: number; y: number }) => {
    const r = area.current!.getBoundingClientRect()
    // A few pixels apart, so that several new blocks do not hide each other
    const p = flow.screenToFlowPosition(at ?? { x: r.left + r.width / 2 - 100 + (nodes.length % 5) * 24, y: r.top + r.height / 2 - 40 + (nodes.length % 5) * 24 })
    const id = freeId('n', nodes.map(n => n.id))
    const block: Block = { id, type, x: p.x, y: p.y, ...TYPES[type].start, ...(type === 'switch' ? { output: ctx.outputs[0]?.value } : {}) }
    setNodes(l => [...l.map(n => ({ ...n, selected: false })), { id, type: 'block', position: p, data: { block }, selected: true }])
  }
  const download = async () => { const p = await post<Plan>('plan?for=rocket', project); save('payload.lua', p.program.lua) }
  const issues = plan?.program.issues ?? []

  return <Ctx.Provider value={ctx}><div className="wire">
    <aside className="palette">{KINDS.map(([k, name]) => <div key={k} className={k}><h2>{L(name)}</h2>{Object.entries(TYPES).filter(([, t]) => t.kind === k).map(([id, t]) =>
      <button key={id} draggable onDragStart={e => e.dataTransfer.setData('block', id)} onClick={() => add(id)}><b>{L(t.name)}</b><small>{L(t.hint)}</small></button>)}</div>)}
      <p className="quiet">{L('Baustein antippen oder auf die Fläche ziehen. Dann die Punkte am Rand verbinden.', 'Tap a block or drag it onto the canvas. Then connect the dots at the edges.')}</p></aside>
    <div className="canvas" ref={area} onDragOver={e => e.preventDefault()} onDrop={e => { const t = e.dataTransfer.getData('block'); if (TYPES[t]) add(t, { x: e.clientX, y: e.clientY }) }}>
      <ReactFlow nodes={nodes} edges={edges} onNodesChange={onNodes} onEdgesChange={onEdges} nodeTypes={nodeTypes} fitView fitViewOptions={{ maxZoom: 1, padding: 0.12 }} minZoom={0.3} maxZoom={1.6}
        onConnect={c => setEdges(l => addEdge({ ...c, id: c.source + '-' + c.target }, l))} isValidConnection={c => c.source !== c.target && !edges.some(e => e.source === c.source && e.target === c.target)}
        deleteKeyCode={['Backspace', 'Delete']} connectionRadius={36}>
        <Background gap={22} size={1.5} color="#c9cfc4" /><Controls showInteractive={false} />
      </ReactFlow>
      {!nodes.length && <p className="blank">{L('Keine Regeln. Beginne links mit einem Auslöser.', 'No rules yet. Start with a trigger on the left.')}</p>}
    </div>
    <footer className="wire-foot"><Issues list={issues} empty={L('Verschaltung vollständig.', 'Wiring complete.')} />
      <div className="actions"><button onClick={() => setCode(!code)} aria-expanded={code}>{code ? L('Programm ausblenden', 'Hide program') : L('Programm ansehen', 'Show program')}</button>
        <button disabled={!plan?.program.lua} onClick={download}>{L('Programm für die Rakete speichern', 'Save program for the rocket')}</button></div>
      {code && <pre>{plan?.program.lua || L('Behebe zuerst die Fehler.', 'Fix the errors first.')}</pre>}</footer>
  </div></Ctx.Provider>
}

export const Wire = (p: Parameters<typeof Editor>[0]) => <ReactFlowProvider><Editor {...p} /></ReactFlowProvider>
