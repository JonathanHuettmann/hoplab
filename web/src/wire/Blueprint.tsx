// SPDX-License-Identifier: GPL-3.0-or-later
// Blueprints as XML: import, and a prompt that lets any AI agent write one.
import { useEffect, useState } from 'react'
import { post, type Project, type Text } from '../api'
import { useLang } from '../lang'
import { Dialog } from '../Projects'
import { Mark } from '../ui'

export type Answer = { problems: { line: number; text: Text }[]; payload?: Project['payload']; camera?: string; wiring?: Project['wiring'] }

/** Works without https as well, where browsers offer no clipboard */
function copy(text: string) {
  if (navigator.clipboard) return navigator.clipboard.writeText(text)
  const t = document.createElement('textarea'), home = document.querySelector('dialog[open]') ?? document.body
  t.value = text; home.append(t); t.select()
  const ok = document.execCommand('copy')
  t.remove()
  return ok ? Promise.resolve() : Promise.reject(new Error('copy'))
}
/** Agents like to wrap their answer in words and code fences */
const bare = (s: string) => /(<\?xml[^>]*>\s*)?(<!--[^]*?-->\s*)*<blueprint[^]*<\/blueprint>/.exec(s)?.[0] ?? s

function Load({ project, apply, close }: { project: Project; apply: (p: Partial<Project>) => void; close: () => void }) {
  const { L } = useLang(), [xml, setXml] = useState(''), [add, setAdd] = useState(false), [bad, setBad] = useState<Answer['problems']>([]), [busy, setBusy] = useState(false)
  const go = async () => {
    setBusy(true)
    try {
      const a = await post<Answer>('blueprint/import', { project, xml: bare(xml), add })
      setBad(a.problems)
      if (a.wiring) { apply({ payload: a.payload!, rocket: { ...project.rocket, camera: a.camera || undefined }, wiring: { nodes: a.wiring.nodes ?? [], edges: a.wiring.edges ?? [] } }); close() }
    } catch (e) { setBad([{ line: 0, text: { de: (e as Error).message, en: (e as Error).message } }]) }
    setBusy(false)
  }
  return <>
    <label className="field">{L('Bauplan (XML)', 'Blueprint (XML)')}<textarea id="blueprint-xml" rows={8} spellCheck={false} placeholder="<blueprint format=&quot;hoplab-blueprint/0.1&quot;>" value={xml} onChange={e => { setXml(e.target.value); setBad([]) }}
      onDragOver={e => e.preventDefault()} onDrop={async e => { const f = e.dataTransfer.files[0]; if (f) { e.preventDefault(); setXml(await f.text()) } }} /></label>
    <label className="button file">{L('Datei wählen', 'Choose a file')}<input type="file" accept=".xml,text/xml" hidden onChange={async e => { const f = e.target.files?.[0]; if (f) { setXml(await f.text()); setBad([]) } }} /></label>
    {bad.length > 0 && <ul className="issues">{bad.map((b, i) => <li key={i} className="error"><Mark kind="bad" /><span>{b.line > 0 && <b>{L('Zeile', 'Line')} {b.line}: </b>}{L(b.text)}</span></li>)}</ul>}
    {project.wiring.nodes.length > 0 && <label className="switch"><input type="checkbox" checked={add} onChange={e => setAdd(e.target.checked)} /><span>{L('Vorhandene Schritte behalten und den Bauplan darunter anfügen', 'Keep the steps there are and add the blueprint below')}</span></label>}
    <div className="actions"><button className="go" disabled={!xml.trim() || busy} onClick={go}>{L('Übernehmen', 'Import')}</button></div>
  </>
}

export function ImportDialog(p: Parameters<typeof Load>[0]) {
  const { L } = useLang()
  return <Dialog title={L('Bauplan importieren', 'Import a blueprint')} close={p.close}>
    <p className="quiet">{L('Fehlende Module kommen mit ins Nutzlastfach. Vorhandene werden weiterverwendet.', 'Missing modules are added to the payload bay. Those already there are used.')}</p><Load {...p} /></Dialog>
}

const prompt = (task: string, guide: string, xml: string) => `Write a payload blueprint for HopLab, an open-source control centre for a model rocket that lands itself.

## Task

${task.trim() || '(describe here what the payload should do during the flight)'}

## How to work

- Use only steps, events, values, outputs and functions from the reference below. Do not invent any.
- If the task needs a sensor that is not in the payload bay, add its module.
- If something in the task is not possible with the reference, say so instead of guessing.
- If you can run commands and HopLab is installed, save the blueprint to a file and test it until it does what the task asks:
  \`hoplab blueprint check FILE.xml\` finds every mistake, \`hoplab blueprint fly FILE.xml\` flies it in the simulator and prints what each step did. Both accept \`--project PROJECT.hoplab.json\` or \`--rocket ID\`.
- Answer with the complete XML and one or two sentences about what it does.

## Current blueprint

\`\`\`xml
${xml.trim()}
\`\`\`

${guide}`

export function AgentDialog(p: Parameters<typeof Load>[0]) {
  const { L } = useLang(), [task, setTask] = useState(''), [ref, setRef] = useState<{ guide: string; xml: string } | null>(null), [done, setDone] = useState(''), [failed, setFailed] = useState('')
  useEffect(() => {
    Promise.all([post<{ guide: string }>('blueprint/guide', p.project), post<{ xml: string }>('blueprint/export', p.project)]).then(([g, x]) => setRef({ guide: g.guide, xml: x.xml })).catch(e => setFailed(e.message))
  }, []) // eslint-disable-line
  const text = ref ? prompt(task, ref.guide, ref.xml) : ''
  return <Dialog title={L('Mit einem KI-Agenten programmieren', 'Program it with an AI agent')} close={p.close}>
    <label className="field">{L('1. Was soll die Nutzlast im Flug tun?', '1. What should the payload do in flight?')}<textarea id="agent-task" rows={3} value={task} onChange={e => { setTask(e.target.value); setDone('') }} placeholder={L('Zum Beispiel: Ab 20 m Höhe jede Sekunde ein Foto, höchstens 10. Nach der Landung die höchste Temperatur melden.', 'For example: From 20 m on take a photo every second, 10 at most. After landing report the highest temperature.')} /></label>
    <div className="field"><span>{L('2. Auftrag kopieren und deinem Agenten geben', '2. Copy the prompt and give it to your agent')}</span>
      <div className="actions"><button className="go" disabled={!ref} onClick={() => copy(text).then(() => setDone(L('Kopiert.', 'Copied.')), () => setFailed(L('Kopieren hat nicht geklappt. Markiere den Text unten und kopiere ihn selbst.', 'Copying failed. Select the text below and copy it yourself.')))}>{L('Auftrag kopieren', 'Copy prompt')}</button>{done && <span className="ok-line"><Mark kind="good" />{done}</span>}</div>
      {failed && <small className="problem">{failed}</small>}
      <details><summary>{L('Auftrag ansehen', 'Show the prompt')}</summary><textarea rows={8} readOnly value={text} aria-label={L('Auftrag', 'Prompt')} /></details>
      <small>{L('Er enthält alle Schritte, Messwerte und Ausgänge dieser Rakete und den jetzigen Bauplan. HopLab selbst schickt nichts an eine KI.', 'It contains all steps, values and outputs of this rocket and the current blueprint. HopLab itself sends nothing to an AI.')}</small></div>
    <h3>{L('3. Antwort einfügen', '3. Paste the answer')}</h3>
    <Load {...p} />
  </Dialog>
}
