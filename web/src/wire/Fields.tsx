// SPDX-License-Identifier: GPL-3.0-or-later
// Settings of a step and of a connection, drawn from the catalogue.
import { useContext, useRef, useState } from 'react'
import type { Block } from '../api'
import { Num } from '../Inspect'
import { phaseName, useLang } from '../lang'
import { eventsOf, variant } from '../project'
import { From } from '../ui'
import { catalog, eventOrigin, OPS, readRows, step, writeRows, type Row, type Scope } from './catalog'
import { Help } from './Help'

function Values({ scope, value, set, label, id }: { scope: Scope; value?: string; set: (v: string) => void; label: string; id?: string }) {
  const { L } = useLang(), known = scope.values.some(v => v.id === value)
  return <select id={id} aria-label={label} value={value ?? ''} onChange={e => set(e.target.value)}>
    {!known && <option value={value ?? ''} disabled>{value || L('bitte wählen', 'please choose')}</option>}
    {scope.modules.map(m => { const l = scope.values.filter(v => v.module === m.id); return l.length ? <optgroup key={m.id} label={L(m.name)}>{l.map(v => <option key={v.id} value={v.id}>{v.name}{v.unit && ` (${v.unit})`}</option>)}</optgroup> : null })}</select>
}

/** Text field for formulas with a list of values and functions to insert. */
export function Formula({ id, label, value, set, scope, text, hint }: { id: string; label: string; value: string; set: (v: string) => void; scope: Scope; text?: boolean; hint?: string }) {
  const { L } = useLang(), help = useContext(Help), box = useRef<HTMLTextAreaElement>(null), [tab, setTab] = useState<'' | 'values' | 'math'>('')
  const insert = (s: string) => {
    const t = box.current!, a = t.selectionStart, b = t.selectionEnd
    // Inside {{ }} only the bare name is needed
    const inside = value.slice(0, a).lastIndexOf('{{') > value.slice(0, a).lastIndexOf('}}'), add = text && !inside ? `{{${s}}}` : s
    set(value.slice(0, a) + add + value.slice(b))
    requestAnimationFrame(() => { t.focus(); t.setSelectionRange(a + add.length, a + add.length) })
  }
  return <div className="formula"><label htmlFor={id}>{label}</label>
    <textarea id={id} ref={box} rows={2} maxLength={200} spellCheck={false} value={value} onChange={e => set(e.target.value.replace(/\n/g, ' '))} />
    {hint && <small>{hint}</small>}
    <div className="tabs">{([['values', L('Messwert einfügen', 'Insert value')], ['math', L('Funktion einfügen', 'Insert function')]] as const).map(([k, n]) => <button key={k} aria-expanded={tab === k} onClick={() => setTab(tab === k ? '' : k)}>{n}</button>)}<button className="flat" onClick={help}>{L('Hilfe und Beispiele', 'Help and examples')}</button></div>
    {tab === 'values' && <ul className="insert">{scope.values.map(v => <li key={v.id}><button onClick={() => insert(v.id)} title={v.origin && L(v.origin.rule)}><code>{v.id}</code><span>{v.name}{v.unit && `, ${v.unit}`}</span></button></li>)}</ul>}
    {tab === 'math' && <><ul className="insert">{catalog().math.map(f => <li key={f.name}><button onClick={() => insert(f.use)}><code>{f.use}</code><span>{L(f.about)}</span></button></li>)}</ul>
      <small>{L('Dazu + - * / % ^, Vergleiche mit > < = !=, sowie and, or, not und pi.', 'Also + - * / % ^, comparisons with > < = !=, and and, or, not, pi.')}</small></>}
  </div>
}

/** A condition as a list of comparisons, or as a formula if it is more than that. */
export function Condition({ id, label, value, set, scope }: { id: string; label: string; value: string; set: (v: string) => void; scope: Scope }) {
  const { L } = useLang(), simple = readRows(value), [free, setFree] = useState(!simple)
  if (free || !simple) return <><Formula {...{ id, label, value, set, scope }} hint={L('Zum Beispiel: height > 20 and abs(speed) < 5', 'For example: height > 20 and abs(speed) < 5')} />
    <button className="flat" disabled={!simple} title={simple ? undefined : L('Diese Bedingung geht nur als Formel.', 'This condition only works as a formula.')} onClick={() => setFree(false)}>{L('Als Liste bearbeiten', 'Edit as a list')}</button></>
  const { join, rows } = simple, put = (l: Row[], j: string = join) => set(writeRows(j, l))
  const change = (i: number, p: Partial<Row>) => put(rows.map((r, k) => (k === i ? { ...r, ...p } : r)))
  return <div className="conditions"><b>{label}</b>
    {rows.map((r, i) => <div className="cond" key={i}>
      {i > 0 && <select className="join" aria-label={L('Verknüpfung', 'Combination')} value={join} onChange={e => put(rows, e.target.value)}><option value="and">{L('und', 'and')}</option><option value="or">{L('oder', 'or')}</option></select>}
      <Values scope={scope} value={r.value} label={L('Messwert', 'Value')} set={v => change(i, { value: v })} />
      <select aria-label={L('Vergleich', 'Comparison')} value={r.op} onChange={e => change(i, { op: e.target.value })}>{OPS.map(o => <option key={o} value={o}>{{ '>': L('größer', 'above'), '<': L('kleiner', 'below'), '>=': L('mindestens', 'at least'), '<=': L('höchstens', 'at most'), '=': L('gleich', 'equal'), '!=': L('ungleich', 'not equal') }[o]}</option>)}</select>
      <Limit value={r.than} set={than => change(i, { than })} label={L('Grenze', 'Limit')} />
      <button className="icon" onClick={() => put(rows.filter((_, k) => k !== i))} aria-label={L('Bedingung löschen', 'Delete condition')}>×</button></div>)}
    <div className="tabs"><button onClick={() => put([...rows, { value: 'height', op: '>', than: '20' }])}>{L('Bedingung hinzufügen', 'Add a condition')}</button><button onClick={() => setFree(true)}>{L('Als Formel', 'As a formula')}</button></div></div>
}
function Limit({ value, set, label }: { value: string; set: (v: string) => void; label: string }) {
  const [text, setText] = useState(value), ok = /^-?\d+(\.\d+)?$/.test(text)
  const shown = ok && +text !== +value ? value : text // changed by somebody else
  return <input className="num" inputMode="decimal" aria-label={label} aria-invalid={!ok} value={shown} onChange={e => { const t = e.target.value.replace(',', '.'); setText(t); if (/^-?\d+(\.\d+)?$/.test(t)) set(t) }} onBlur={() => { if (!ok) setText(value) }} />
}

export function Fields({ block: b, scope, set }: { block: Block; scope: Scope; set: (p: Partial<Block>) => void }) {
  const { L } = useLang(), f = step(b.type)
  if (!f) return null
  return <>{f.fields.filter(d => !d.if || d.if.includes(b.mode ?? '')).map(d => {
    const id = `f-${b.id}-${d.id}`, key = d.id === 'event' ? 'phase' : d.id, value = b[key], put = (v: string | number) => set({ [key]: v })
    switch (d.type) {
      case 'event': return <div className="field" key={id}><label htmlFor={id}>{L(d.name)}</label><select id={id} value={String(value ?? '')} onChange={e => put(e.target.value)}>
        {[...new Set([...eventsOf(scope.rocket), String(value ?? '')])].filter(Boolean).map(e => <option key={e} value={e}>{L(phaseName(e, variant(scope.rocket)))}</option>)}</select>
        <h3>{L('Woher weiß die Rakete das?', 'How does the rocket know?')}</h3><From origin={eventOrigin(b.phase, scope.rocket)} /></div>
      case 'signal': return <div className="field" key={id}><label htmlFor={id}>{L(d.name)}</label><Values id={id} scope={scope} value={b.signal} label={L(d.name)} set={put} />
        <h3>{L('Woher kommt der Messwert?', 'Where does the value come from?')}</h3><From origin={scope.values.find(v => v.id === b.signal)?.origin} /></div>
      case 'output': return <label className="field" key={id}>{L(d.name)}<select id={id} value={b.output ?? ''} onChange={e => put(e.target.value)}>
        {!scope.outputs.some(o => o.id === b.output) && <option value={b.output ?? ''} disabled>{b.output || (scope.outputs.length ? L('bitte wählen', 'please choose') : L('kein Modul mit Ausgang', 'no module with an output'))}</option>}
        {scope.outputs.map(o => <option key={o.id} value={o.id}>{L(scope.modules.find(m => m.id === o.module)!.name)}: {o.name}</option>)}</select></label>
      case 'choice': return <label className="field" key={id}>{L(d.name)}<select id={id} value={String(value ?? '')} onChange={e => put(e.target.value)}>{d.options!.map(o => <option key={o.value} value={o.value}>{L(o.name)}</option>)}</select></label>
      case 'number': return <Num key={id} id={id} label={L(d.name)} unit={d.unit || (b.type === 'value' || b.type === 'if' ? scope.values.find(v => v.id === b.signal)?.unit : undefined)} min={d.min ?? 0} max={d.max} step={(d.max ?? 0) <= 60 || d.unit === 's' ? 0.1 : 1} value={Number(value ?? d.default ?? 0)} onChange={put} />
      case 'name': return <label className="field" key={id}>{L(d.name)}<input id={id} value={String(value ?? '')} maxLength={16} spellCheck={false} onChange={e => put(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_').replace(/^[0-9_]+/, ''))} /><small>{L('Danach überall verwendbar als ', 'Then usable everywhere as ')}<code>var.{String(value ?? '')}</code></small></label>
      case 'condition': return <Condition key={id} id={id} label={L(d.name)} value={String(value ?? '')} set={put} scope={scope} />
      case 'formula': return <Formula key={id} id={id} label={L(d.name) + (d.unit ? ` (${d.unit})` : '')} value={String(value ?? '')} set={put} scope={scope} />
      case 'text': return <Formula key={id} id={id} text label={L(d.name)} value={String(value ?? '')} set={put} scope={scope} hint={L('Höchstens 46 Zeichen kommen an. {{ }} fügt einen Wert ein.', 'At most 46 characters arrive. {{ }} inserts a value.')} />
    }
  })}</>
}
