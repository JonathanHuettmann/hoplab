// SPDX-License-Identifier: GPL-3.0-or-later
// How to calculate: where formulas go, working examples to add, and every function with a result.
import { createContext, useState } from 'react'
import { post, type Project } from '../api'
import { useLang } from '../lang'
import { Dialog } from '../Projects'
import { Mark } from '../ui'
import type { Answer } from './Blueprint'
import { catalog, step } from './catalog'

/** Opens the dialog from anywhere on the page */
export const Help = createContext<() => void>(() => {})

export function MathHelp({ project, apply, close }: { project: Project; apply: (p: Partial<Project>) => void; close: () => void }) {
  const { L } = useLang(), c = catalog(), [added, setAdded] = useState(''), [failed, setFailed] = useState('')
  const add = async (id: string, xml: string) => {
    setFailed('')
    try {
      const a = await post<Answer>('blueprint/import', { project, xml, add: true })
      if (!a.wiring) return setFailed(a.problems.map(p => L(p.text)).join(' '))
      apply({ payload: a.payload!, wiring: { nodes: a.wiring.nodes ?? [], edges: a.wiring.edges ?? [] } }); setAdded(id)
    } catch (e) { setFailed((e as Error).message) }
  }
  return <Dialog wide title={L('So rechnest du', 'How to calculate')} close={close}><div className="math-help">
    <section><p>{L('Eine Formel rechnet mit den Messwerten der Rakete, so wie in einer Tabelle:', 'A formula calculates with the values of the rocket, like in a spreadsheet:')} <code>round(height * 3.281; 0)</code> {L('ist die Höhe in Fuß.', 'is the height in feet.')}</p>
      <h3>{L('Drei Bausteine unter Rechnen', 'Three steps under Calculate')}</h3>
      <dl>{['set', 'count', 'aggregate'].map(t => <div key={t}><dt>{L(step(t)!.name)}</dt><dd>{L(step(t)!.about)}</dd></div>)}</dl>
      <p>{L('Ihr Ergebnis bekommt einen Namen, zum Beispiel top. Ab dann heißt es überall ', 'Their result gets a name, for example top. From then on it is called ')}<code>var.top</code>{L('.', ' everywhere.')}</p>
      <h3>{L('Wo Formeln noch gehen', 'Where else formulas work')}</h3>
      <dl>
        <div><dt>{L('Filter auf einer Verbindung', 'Filter on a connection')}</dt><dd><code>height &gt; 20 and speed &lt; 0</code></dd></div>
        <div><dt>{L('Bedingung wird wahr', 'Condition becomes true')}</dt><dd><code>var.top - height &gt; 10</code></dd></div>
        <div><dt>{L('Meldung, in doppelten Klammern', 'Message, in double braces')}</dt><dd><code>{L('Höhe {{round(height)}} m', 'Height {{round(height)}} m')}</code></dd></div>
        <div><dt>{L('Ausgang auf einen Wert, 0 bis 100 %', 'Output to a level, 0 to 100 %')}</dt><dd><code>scale(height; 0; 50; 0; 100)</code></dd></div>
      </dl></section>
    <section><h3>{L('Beispiele zum Übernehmen', 'Examples to add')}</h3>
      <p className="quiet">{L('Jedes läuft so, wie es ist. Es kommt unter deine Schritte, danach zeigt ein Probelauf, was es tut.', 'Each works as it is. It goes below your steps, then a trial flight shows what it does.')}</p>
      {failed && <p className="problem" role="alert">{failed}</p>}
      <ul className="recipes">{c.recipes.map(r => <li key={r.id}><div><b>{L(r.name)}</b><p>{L(r.about)}</p></div>
        {added === r.id ? <span className="ok-line"><Mark kind="good" />{L('Hinzugefügt', 'Added')}</span> : <button onClick={() => add(r.id, L(r.xml))} aria-label={L(`Hinzufügen: ${L(r.name)}`, `Add: ${L(r.name)}`)}>{L('Hinzufügen', 'Add')}</button>}</li>)}</ul></section>
    <section><h3>{L('Alle Funktionen', 'All functions')}</h3>
      <div className="scroll"><table><thead><tr><th>{L('Funktion', 'Function')}</th><th>{L('Was sie tut', 'What it does')}</th><th>{L('Beispiel', 'Example')}</th></tr></thead>
        <tbody>{c.math.map(f => <tr key={f.name}><td><code>{f.use}</code></td><td>{L(f.about)}</td><td><code>{f.example}</code> {f.gives && <>= <b>{f.gives === 'true' ? L('stimmt', 'true') : f.gives}</b></>}</td></tr>)}</tbody></table></div></section>
    <section><h3>{L('Gut zu wissen', 'Good to know')}</h3><ul>
      <li>{L('Rechnen mit ', 'Calculate with ')}<code>+ - * / % ^</code>{L(', vergleichen mit ', ', compare with ')}<code>&gt; &lt; &gt;= &lt;= = !=</code>{L(', verbinden mit ', ', combine with ')}<code>and or not</code>.</li>
      <li>{L('Dezimalzahlen haben einen Punkt, Angaben trennt ein Semikolon: ', 'Decimals have a point, a semicolon separates the arguments: ')}<code>round(2.5; 1)</code></li>
      <li>{L('Fehlt ein Messwert, ist er leer. Rechnen mit Leerem bleibt leer, ein Vergleich damit stimmt nie. Dagegen hilft ', 'A missing value is empty. Calculations with it stay empty and comparisons with it are never true. ')}<code>ifempty</code>{L('.', ' helps.')}</li>
      <li>{L('Eine Variable ist leer, bis ein Schritt sie setzt. Ein Zähler beginnt bei 0.', 'A variable is empty until a step sets it. A counter starts at 0.')}</li>
      <li>{L('Winkel sind in Grad. ', 'Angles are in degrees. ')}<code>pi</code>{L(' gibt es auch.', ' is there too.')}</li>
    </ul></section>
  </div></Dialog>
}
