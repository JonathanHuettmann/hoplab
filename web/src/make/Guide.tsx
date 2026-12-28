// SPDX-License-Identifier: GPL-3.0-or-later
// The building guide on the page, and the same as a booklet to print or to take to the workshop.
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import type { Text } from '../api'
import { useLang } from '../lang'
import { FIX, type Guide, type Step } from './assembly'
import { draw } from './boards'
import { Lines } from './Lines'
import { Model } from './Model'
import { devices, german, type Payload } from './wiring'
import type { Design, Made } from './workshop'

type L = (de: string | Text, en?: string) => string
export type Pictures = { steps: string[]; icons: Map<string, string> }

/** Steps with a drawing instead of the 3D picture */
const flat = (s: Step) => !!s.plan || !!s.figure
const webgl = () => { const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); return r }

/** What goes into the box of a step: parts with number, then screws */
const box = (g: Guide, n: number) => g.steps[n].add.filter(a => !a.done).map(a => ({ id: a.id, name: g.things.get(a.id)!.name, count: a.n ?? g.things.get(a.id)!.count }))

/** All pictures for the booklet: parts half way to their place. One after the other, so that the page stays usable, and tells how far it is */
export async function pictures(g: Guide, d: Design, made: (Made | undefined)[], tell: (done: number, of: number) => void): Promise<Pictures> {
  const r = webgl(); r.setPixelRatio(1)
  const m = new Model(r, g, d, made, false)
  try {
    m.size(1000, 760)
    const steps: string[] = []
    for (const [i, s] of g.steps.entries()) {
      tell(i, g.steps.length); await new Promise(f => setTimeout(f))
      if (flat(s)) steps.push(''); else { m.show(i); m.at(0.32); steps.push(m.picture()) }
    }
    return { steps, icons: icons(g, m) }
  } finally { m.dispose(); r.forceContextLoss() }
}
function icons(g: Guide, m: Model) {
  const out = new Map<string, string>(); m.size(160, 160)
  for (const s of g.steps) for (const a of s.add) if (!a.done && !out.has(a.id)) out.set(a.id, m.icon(a.id))
  return out
}

/** The step this browser was at, by its title: another rocket may have more or fewer steps */
const MARK = 'hoplab-guide-'
const left = (g: Guide, id: string) => { try { const t = localStorage.getItem(MARK + id); return Math.max(0, g.steps.findIndex(s => s.title.en === t)) } catch { return 0 } }

export function GuideView({ guide, keep, design, made, payload }: { guide: Guide; keep: string; design: Design; made: (Made | undefined)[]; payload: Payload }) {
  const { L } = useLang(), [n, setN] = useState(() => left(guide, keep)), host = useRef<HTMLDivElement>(null), words = useRef<HTMLDivElement>(null), strip = useRef<HTMLOListElement>(null), model = useRef<Model | null>(null), [broken, setBroken] = useState(false)
  const step = guide.steps[n], list = box(guide, n), go = (i: number) => { const k = Math.max(0, Math.min(guide.steps.length - 1, i)); setN(k); try { localStorage.setItem(MARK + keep, guide.steps[k].title.en) } catch { /* private mode */ } }
  const small = useMemo(() => {
    try { const r = webgl(); r.setPixelRatio(1); const m = new Model(r, guide, design, made, false); const all = icons(guide, m); m.dispose(); r.forceContextLoss(); return all } catch { return new Map<string, string>() }
  }, [guide])
  useEffect(() => {
    const at = host.current!
    let r: THREE.WebGLRenderer
    try { r = webgl() } catch { setBroken(true); return }
    r.setPixelRatio(Math.min(2, devicePixelRatio)); at.append(r.domElement)
    const m = model.current = new Model(r, guide, design, made, true), fit = () => { if (at.clientWidth && at.clientHeight) m.size(at.clientWidth, at.clientHeight) }
    const seen = new ResizeObserver(fit); seen.observe(at); fit()
    return () => { model.current = null; seen.disconnect(); m.dispose(); r.domElement.remove() }
  }, [guide])
  // On a narrow screen the row of chapters follows
  useEffect(() => { const row = strip.current, now = row?.querySelector<HTMLElement>('[aria-current]'); if (row && now) row.scrollTo({ left: now.offsetLeft - row.offsetLeft - 12, behavior: 'smooth' }) }, [n])
  useEffect(() => { words.current?.scrollTo({ top: 0 }) }, [n])
  useEffect(() => { if (!flat(step)) { model.current?.show(n); model.current?.play() } }, [n, guide])
  const chapters = guide.steps.reduce<{ title: Text; first: number; last: number }[]>((all, s, i) => { const c = all.at(-1); if (c && c.title.en === s.chapter.en) c.last = i; else all.push({ title: s.chapter, first: i, last: i }); return all }, [])
  return <div className="guide" tabIndex={0} onKeyDown={e => { if (e.key === 'ArrowRight') { go(n + 1); e.preventDefault() } if (e.key === 'ArrowLeft') { go(n - 1); e.preventDefault() } }}>
    <ol className="chapters" ref={strip}>{chapters.map(c => <li key={c.first}><button aria-current={n >= c.first && n <= c.last ? 'step' : undefined} onClick={() => go(c.first)}>{L(c.title)}<small>{c.first === c.last ? c.first + 1 : `${c.first + 1}-${c.last + 1}`}</small></button></li>)}</ol>
    <div className={flat(step) ? 'guide-stage drawn' : 'guide-stage'}>
      <div className="guide-view" ref={host} hidden={flat(step)} role="img" aria-label={L('Bild zum Schritt: ', 'Picture of the step: ') + L(step.title)} />
      {step.plan && <Lines payload={payload} keep={keep} />}
      {step.figure && <div className="board" role="img" aria-label={L('Zeichnung zum Schritt: ', 'Drawing of the step: ') + L(step.title)} dangerouslySetInnerHTML={{ __html: draw(step.figure, payload, t => L(t)) }} />}
      {broken && !flat(step) && <p className="problem">{L('Dieser Browser zeigt kein 3D. Der Text darunter reicht zum Bauen.', 'This browser shows no 3D. The text below is enough to build.')}</p>}
      <b className="guide-number" aria-hidden="true">{n + 1}</b>
      {(list.length > 0 || step.fix) && <ul className="guide-parts" aria-label={L('Dafür brauchst du', 'You need')}>
        {list.map(p => <li key={p.id}>{small.get(p.id) && <img src={small.get(p.id)} alt="" />}<span><b>{p.count} ×</b> {L(p.name)}</span></li>)}
        {step.fix?.map(([id, count]) => <li key={id} className="screw"><span><b>{count} ×</b> {L(FIX[id])}</span></li>)}</ul>}
      {!flat(step) && step.add.some(a => a.from || a.out) && <button className="guide-again" onClick={() => model.current?.play()}>{L('Noch einmal zeigen', 'Show again')}</button>}
    </div>
    <div className="guide-text" ref={words}><h3>{n + 1}. {L(step.title)}</h3>{step.warn && <p className="warning">{L(step.warn)}</p>}{step.text.map((t, i) => <p key={i}>{L(t)}</p>)}</div>
    <div className="guide-steps"><button onClick={() => go(n - 1)} disabled={n === 0}>{L('Zurück', 'Back')}</button><span>{L(`Schritt ${n + 1} von ${guide.steps.length}`, `Step ${n + 1} of ${guide.steps.length}`)}</span><button className="primary" onClick={() => go(n + 1)} disabled={n === guide.steps.length - 1}>{L('Weiter', 'Next')}</button></div>
  </div>
}

export const markdown = (name: string, g: Guide, L: L) => `# ${name}\n\n${g.steps.map((s, i) => `## ${i + 1}. ${L(s.title)}\n\n${[...box(g, i).map(p => `- ${p.count} x ${L(p.name)}`), ...(s.fix ?? []).map(([id, n]) => `- ${n} x ${L(FIX[id])}`)].join('\n')}\n\n${s.warn ? `**${L(s.warn)}**\n\n` : ''}${s.text.map(t => L(t)).join('\n\n')}`).join('\n\n')}\n`

const safe = (t: string) => t.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

/** One file with everything in it. Opens in any browser, two to three steps on a page of paper. */
export function booklet(name: string, g: Guide, p: Pictures, circuit: string, payload: Payload, L: L, lang: string) {
  const t = (x: Text) => safe(L(x)), words = (s: Step) => `<div class="words">${s.warn ? `<p class="w">${t(s.warn)}</p>` : ''}${s.text.map(x => `<p>${t(x)}</p>`).join('')}</div>`
  const ticks = `<div class="ticks">${devices(payload).map(d => `<div><b>${t(d.name)}</b>${d.wires.map(w => `<span>☐ ${safe(lang === 'de' ? german(w.pin) : w.pin)}<b>${safe(w.pad)}</b></span>`).join('')}</div>`).join('')}</div>`
  return `<!doctype html><html lang="${lang}"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${safe(name)}: ${L('Bauanleitung', 'Building guide')}</title><style>
@page{size:A4;margin:12mm}*{box-sizing:border-box}body{font:10pt/1.4 "Archivo Variable",Archivo,Helvetica,Arial,sans-serif;color:#15191b;margin:0 auto;max-width:190mm;-webkit-print-color-adjust:exact;print-color-adjust:exact}
h1{font-size:28pt;line-height:1.05;margin:0 0 4mm}h2{font-size:14pt;margin:0 0 2mm}p{margin:0 0 2mm}section{break-inside:avoid;border-top:.5mm solid #15191b;padding:3mm 0 6mm}
.figure svg{display:block;width:100%;height:auto;max-height:84mm;margin-bottom:3mm}.row{display:grid;grid-template-columns:80mm 1fr;gap:6mm}.row>img{display:block;width:80mm;height:61mm;object-fit:contain}.words p:last-child{margin:0}.figure+.words{columns:2;column-gap:8mm}.figure+.words p{break-inside:avoid}
.ticks{columns:3;column-gap:7mm;font-size:9pt;margin-bottom:3mm}.ticks div{break-inside:avoid;margin-bottom:3mm}.ticks span{display:flex;gap:2mm;border-bottom:.2mm solid #b9c4c9;padding:.8mm 0}.ticks span b{margin-left:auto}
ul{list-style:none;margin:0 0 3mm;padding:2mm;border:.3mm solid #15191b;display:flex;flex-wrap:wrap;gap:1mm 5mm;font-size:9pt}li{display:flex;align-items:center;gap:2mm}li img{width:13mm;height:13mm}
.w{background:#fff0ea;border-left:1.2mm solid #fe3a04;padding:2mm 3mm;font-weight:600}.plan{break-before:page}.plan svg{width:100%;height:auto}.q{color:#566065;font-size:9.5pt}</style>
<h1>${safe(name)}</h1><p>${L('Bauanleitung', 'Building guide')}. ${L(`${g.steps.length} Schritte. Orange ist neu, grau ist schon eingebaut.`, `${g.steps.length} steps. Orange is new, grey is already in place.`)}</p>
<p class="w">${L('Entwurf: Diese Rakete hat noch niemand gebaut. Prüfe jeden Schritt, und schreib uns, was nicht passt.', 'Draft: nobody has built this rocket yet. Check every step, and tell us what does not fit.')} github.com/JonathanHuettmann/hoplab</p>
${g.steps.map((s, i) => { const need = box(g, i); return `<section><h2>${i + 1}. ${t(s.title)}</h2>${need.length || s.fix ? `<ul>${need.map(x => `<li>${p.icons.get(x.id) ? `<img src="${p.icons.get(x.id)}" alt="">` : ''}<span><b>${x.count} ×</b> ${t(x.name)}</span></li>`).join('')}${(s.fix ?? []).map(([id, n]) => `<li><span><b>${n} ×</b> ${t(FIX[id])}</span></li>`).join('')}</ul>` : ''}${s.plan ? ticks : s.figure ? `<div class="figure">${draw(s.figure, payload, x => L(x))}</div>` : ''}${s.plan || s.figure ? words(s) : `<div class="row"><img src="${p.steps[i]}" alt="">${words(s)}</div>`}</section>` }).join('\n')}
<section class="plan">${circuit}</section><p class="q">CERN-OHL-S-2.0, Copyright the HopLab contributors</p></html>`
}
