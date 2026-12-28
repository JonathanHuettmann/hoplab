// SPDX-License-Identifier: GPL-3.0-or-later
// The right side of Build: settings of the selected part.
import { ThrustSource } from './ThrustSource'
import { useEffect, useState, type ReactNode } from 'react'
import type { HopPart, Info, Placed, Plan, Project, Setting } from './api'
import { phaseName, useLang } from './lang'
import { About, PartPicker } from './PartPicker'
import { CAMERA, CAMERAS, eventsOf, EVENTS, HIGH, highScale, kitOf, legsScale, moduleName, variant, AWAY, towerOf } from './project'
import { addRule, changeRule, removeModule, removeRule, rulesOf } from './rules'
import { eventOrigin } from './wire/catalog'
import { From, Choice, Panel, Slider } from './ui'
import { hasFlaps, outputsLeft } from './make/wiring'

/** What is selected: 'bay', 'motor' and so on, or 'm:' with the uid of a module. */
export type Selection = string

/** Number field that keeps what is being typed and passes on valid numbers only. */
export function Num({ id, value, onChange, label, step = 1, min, max, unit }: { id: string; value: number; onChange: (v: number) => void; label: string; step?: number; min?: number; max?: number; unit?: string }) {
  const [text, setText] = useState(String(value))
  useEffect(() => { if (+text !== value) setText(String(value)) }, [value]) // eslint-disable-line
  const ok = text !== '' && Number.isFinite(+text) && (min === undefined || +text >= min) && (max === undefined || +text <= max)
  const { L } = useLang()
  return <div className="num-field"><label htmlFor={id}>{label}</label><span><input id={id} type="number" step={step} min={min} max={max} value={text} aria-invalid={!ok}
    onChange={e => { const t = e.target.value; setText(t); if (t !== '' && Number.isFinite(+t) && (min === undefined || +t >= min) && (max === undefined || +t <= max)) onChange(+t) }} onBlur={() => { if (!ok) setText(String(value)) }} />{unit && <em>{unit}</em>}</span>
    {!ok && <small className="problem">{min !== undefined && max !== undefined ? `${min} ${L('bis', 'to')} ${max}` : L('Zahl eingeben', 'enter a number')}</small>}</div>
}

function SettingField({ uid, s, value, set }: { uid: string; s: Setting; value: Setting['default']; set: (v: Setting['default']) => void }) {
  const { L } = useLang(), id = `set-${uid}-${s.id}`
  if (s.type === 'switch') return <label className="switch"><input type="checkbox" checked={value === true} onChange={e => set(e.target.checked)} /><span>{L(s.name)}</span></label>
  if (s.type === 'choice') return <label className="field" htmlFor={id}>{L(s.name)}<select id={id} value={String(value)} onChange={e => set(e.target.value)}>{s.options?.map(o => <option key={o.value} value={o.value}>{L(o.name)}</option>)}</select></label>
  return <Num id={id} label={L(s.name)} unit={s.unit} min={s.min} max={s.max} step={s.step || 1} value={Number(value)} onChange={set} />
}

/** When the rocket switches the outputs of a module, or of the cameras. */
function Rules({ project, change, part, uid }: { project: Project; change: (p: Partial<Project>) => void; part: HopPart; uid: string }) {
  const { L } = useLang(), wire = (wiring: Project['wiring']) => change({ wiring })
  return <>{part.outputs.map(o => {
      const key = uid + '.' + o.id, { rules, other } = rulesOf(project.wiring, key)
      return <section key={o.id}><h3>{L(o.name)}</h3>
        {rules.map(r => <div className="rule" key={r.id}>
          <select aria-label={L('Wann', 'When')} value={r.phase} onChange={e => wire(changeRule(project.wiring, r, { phase: e.target.value }))}>{EVENTS.filter(p => p === r.phase || eventsOf(project.rocket).includes(p)).map(p => <option key={p} value={p}>{L(phaseName(p, variant(project.rocket)))}</option>)}</select>
          <select aria-label={L('Schalten', 'Switch')} value={r.mode} onChange={e => wire(changeRule(project.wiring, r, { mode: e.target.value }))}><option value="on">{L('an', 'on')}</option><option value="off">{L('aus', 'off')}</option><option value="pulse">{L('kurz an', 'on for')}</option></select>
          <button className="icon" onClick={() => wire(removeRule(project.wiring, r))} aria-label={L('Regel löschen', 'Delete rule')}>×</button>
          {r.mode === 'pulse' && <Num id={'pulse-' + r.id} label={L('Dauer', 'Duration')} unit="s" min={0.05} max={60} step={0.1} value={r.value} onChange={value => wire(changeRule(project.wiring, r, { value }))} />}
          <From origin={eventOrigin(r.phase, project.rocket)} />
        </div>)}
        {!rules.length && !other && <p className="quiet">{L('Wird noch nicht geschaltet.', 'Not switched yet.')}</p>}
        {other > 0 && <p className="quiet">{L('Weitere Regeln unter ', 'More rules in ')}<a href="#program">{L('Programm', 'Program')}</a>: {other}</p>}
        <button onClick={() => wire(addRule(project.wiring, key))}>{L('Regel hinzufügen', 'Add a rule')}</button>
      </section>
    })}</>
}

function ModuleSettings({ project, change, part, placed, index, removed }: { project: Project; change: (p: Partial<Project>) => void; part: HopPart; placed: Placed; index: number; removed: () => void }) {
  const { L, N } = useLang()
  const set = (p: Partial<Placed>) => change({ payload: project.payload.map((m, i) => (i === index ? { ...m, ...p } : m)) })
  return <>
    <About part={part} />
    <label className="field" htmlFor="mod-name">{L('Name', 'Name')}<input id="mod-name" value={placed.name ?? ''} maxLength={30} placeholder={L(part.name)} onChange={e => set({ name: e.target.value || undefined })} /></label>
    <Num id="mod-mass" label={L('Gewogene Masse', 'Weighed mass')} unit="g" min={0.1} max={1000} step={1} value={placed.mass ?? part.mass} onChange={v => set({ mass: v === part.mass ? undefined : v })} />
    {part.id === 'any-payload' && <Num id="mod-height" label={L('Höhe im Fach', 'Height in the bay')} unit="mm" min={1} max={500} step={1} value={placed.height ?? part.height} onChange={height => set({ height })} />}

    {part.settings.length > 0 && <section><h3>{L('Einstellungen', 'Settings')}</h3>
      {part.settings.map(s => <SettingField key={s.id} uid={placed.uid} s={s} value={placed.settings?.[s.id] ?? s.default} set={v => set({ settings: { ...placed.settings, [s.id]: v } })} />)}
      <p className="quiet">{L('Die Rakete schickt sie vor dem Start an das Modul.', 'The rocket sends them to the module before launch.')}</p></section>}

    <Rules {...{ project, change, part }} uid={placed.uid} />

    {part.signals.length > 0 && <section><h3>{L('Messwerte', 'Values')}</h3>
      {part.signals.map(s => {
        const a = placed.signals?.[s.id] ?? {}, adjust = (p: typeof a) => set({ signals: { ...placed.signals, [s.id]: { ...a, ...p } } })
        return <div key={s.id} className="signal"><label className="switch"><input type="checkbox" checked={!a.off} onChange={e => adjust({ off: !e.target.checked })} /><span>{L(s.name)}{s.unit && <small> {s.unit}</small>}</span></label>
          {!a.off && <Num id={`off-${placed.uid}-${s.id}`} label={L('Korrektur', 'Correction')} unit={s.unit} step={0.1} min={-1e6} max={1e6} value={a.offset ?? 0} onChange={offset => adjust({ offset })} />}</div>
      })}
      <p className="quiet">{L('Die Korrektur wird zu jedem Messwert addiert.', 'The correction is added to every measurement.')}</p></section>}
    {part.driver && <p className="quiet">{L('Die Sensorplatine liest diesen Sensor. Programm und Anleitung stehen unter ', 'The sensor board reads this sensor. Its program and the wiring are in ')}<a href="#make">{L('Bauplan', 'Make')}</a>.</p>}
    <p className="quiet">{N(part.height)} mm {L('hoch', 'high')}{part.connection === 'serial' ? L(', serielle Leitung', ', serial line') : part.connection === 'switch' ? L(', Schaltausgang', ', switched output') : ''}{part.author ? ', ' + part.author : ''}{part.license ? ', ' + part.license : ''}</p>
    <button onClick={() => { change(removeModule(project, placed.uid)); removed() }}>{L('Modul entfernen', 'Remove module')}</button>
  </>
}

export function Inspect({ project, change, info, plan, selected, select, mods, bay }: {
  project: Project; change: (p: Partial<Project>) => void; info: Info; plan: Plan | null; selected: Selection; select: (s: Selection) => void; mods: HopPart[]; bay: ReactNode
}) {
  const { L, N } = useLang()
  const c = project.rocket, set = (p: Partial<typeof c>) => change({ rocket: { ...c, ...p } })
  const switches = new Set(project.wiring.nodes.filter(n => n.type === 'switch').map(n => n.output)).size
  const high = variant(c) === HIGH, scale = high ? highScale : c.engine ? legsScale : { radius: 1, mass: 1 }
  const kit = kitOf(info.parts, c), of = (kind: HopPart['kind']) => info.parts.filter(p => p.kind === kind && (kind !== 'solid-motor' || p.id === c.motor || p.motor!.diameter > 30 === high))
  const figures = {
    motor: (p: HopPart) => `${N(p.motor!.propellant)} g ${L('Treibstoff', 'propellant')}, ${N(p.motor!.diameter)} mm`,
    battery: (p: HopPart) => `${p.battery!.cells}S, ${N(p.battery!.capacity)} mAh, ${N(p.mass)} g`,
    drive: (p: HopPart) => { const t = p.drive!.tests.at(0)!; return `${N(t.rows.at(-1)![1])} g ${L('Schub', 'thrust')} (${t.cells}S${p.drive!.estimate ? L(', geschätzt', ', estimate') : ''}), ${N(p.mass)} g` },
    legs: (p: HopPart) => `${L('Fuß', 'foot')} ${N(p.legs!.radius * scale.radius)} mm ${L('außen', 'out')}, ${N(p.mass * scale.mass)} g${p.legs!.folds ? L(', klappbar', ', folding') : ''}`,
  }
  const cells = (d?: HopPart) => d?.drive!.tests.map(t => t.cells) ?? [], list = (d: HopPart) => cells(d).map(n => n + 'S').join(', ')
  const clash = {
    battery: (p: HopPart) => kit.drive && !cells(kit.drive).includes(p.battery!.cells) ? L(`Der Antrieb braucht ${list(kit.drive)}`, `The drive needs ${list(kit.drive)}`) : '',
    drive: (p: HopPart) => kit.battery && !cells(p).includes(kit.battery.battery!.cells) ? L(`Braucht einen Akku mit ${list(p)}`, `Needs a battery with ${list(p)}`) : '',
    legs: (p: HopPart) => p.legs!.folds && !variant(c) ? L('Nur für die großen Raketen', 'Only for the large rockets') : '',
  }
  const lines = plan?.report.parts.filter(p => p.place === selected) ?? []
  const contents = lines.length > 0 && <table className="parts"><tbody>{lines.map((p, i) => <tr key={i}><td>{L(p.name)}</td><td>{N(p.mass)} g</td></tr>)}</tbody></table>
  const fixed = <p className="quiet">{L('In dieser Bauart fest vorgegeben, noch nicht austauschbar.', 'Fixed in this airframe, not exchangeable yet.')}</p>
  const panel = (title: string, children: ReactNode) => <Panel key={selected} title={title} className="right">{children}</Panel>

  const index = project.payload.findIndex(p => 'm:' + p.uid === selected)
  if (index >= 0) return panel(moduleName(project.payload, index, mods[index], L), <ModuleSettings {...{ project, change, index }} part={mods[index]} placed={project.payload[index]} removed={() => select('bay')} />)
  switch (selected) {
    case 'motor': return panel(L('Feststoffmotor', 'Solid motor'), <>
      <PartPicker id="motor" label={L('Typ', 'Type')} parts={of('solid-motor')} value={kit.motor} missing={c.motor} onPick={motor => set({ motor })} figures={figures.motor} />
      <About part={kit.motor} />
      {!high && <Choice label={L('Anzahl', 'Number')} value={c.stages === 2 ? 4 : c.count} onChange={n => set(n === 4 ? { count: 2, stages: 2 } : { count: n, stages: undefined })} options={[1, 2, 3, 4].map(n => ({ value: n, label: n === 4 ? '2 + 2' : String(n) }))} />}
      {c.stages === 2 && <p className="quiet">{L(`Zwei Paare nacheinander. Das zweite zündet ${N(plan?.report.gap ?? 0, 1)} s nach dem Brennschluss des ersten, und nur, wenn die Rakete dann gerade steigt.`, `Two pairs, one after the other. The second ignites ${N(plan?.report.gap ?? 0, 1)} s after the first has burnt out, and only if the rocket is climbing straight.`)}</p>}{contents}
      <p className="quiet">{L('Weitere Motoren: links eine .eng-Datei von thrustcurve.org importieren.', 'More motors: import an .eng file from thrustcurve.org on the left.')}</p></>)
    case 'propellers': return panel(L('Propeller', 'Propellers'), <>
      {high ? <p>{L('Im Steigflug liegen die Ausleger am Rumpf an. Kurz vor dem Gipfel klappen sie aus. Im Fall steuern die Propeller, zum Landen bremsen sie.', 'On the way up the arms lie along the body. Just before the top they unfold. During the fall the propellers steer, for the landing they brake.')}</p> : <>
      <Slider id="assist" label={L('Schub beim Start', 'Thrust at launch')} min={0.8} max={1.9} step={0.1} value={c.assist} show={`${N(c.assist, 1)} × ${L('Gewicht', 'weight')}`} onChange={assist => set({ assist })} />
      <p className="quiet">{L('Mehr Schub bringt mehr Höhe und Tempo. Zum Landen regelt die Rakete selbst.', 'More thrust means more height and speed. For the landing the rocket controls it by itself.')}</p></>}{contents}
      <PartPicker id="drive" label={L('Antrieb', 'Drive')} parts={of('propeller-drive')} value={kit.drive} missing={c.drive ?? ''} onPick={drive => set({ drive })} figures={figures.drive} clash={clash.drive} />
      <About part={kit.drive} />
      {kit.drive && <ThrustSource drive={kit.drive} />}</>)
    case 'fins': if (high) return panel(L('Heckflossen', 'Tail fins'), <><p>{L('Sie halten die Rakete im Steigflug gerade. Ohne sie fliegt diese Rakete nicht.', 'They keep the rocket straight on the way up. This rocket cannot fly without them.')}</p>{contents}
        {plan?.report.high && <p className="quiet">{L(`Stabil: Der Druckpunkt liegt ${N(plan.report.high.margin, 1)} Rumpfdurchmesser unter dem Schwerpunkt.`, `Stable: the centre of pressure lies ${N(plan.report.high.margin, 1)} body diameters below the centre of gravity.`)}</p>}</>)
      return panel(L('Heckflossen', 'Tail fins'), <>
      <Choice label={L('Größe', 'Size')} value={!c.fins ? 'none' : hasFlaps(c) ? 'flaps' : c.largeFins ? 'large' : 'small'} onChange={v => set({ fins: v !== 'none', largeFins: v === 'large' || v === 'flaps' || undefined, finFlaps: v === 'flaps' || undefined })}
        options={[{ value: 'none', label: L('Keine', 'None'), note: '0 g' }, { value: 'small', label: L('Normal', 'Standard'), note: '17 g' }, { value: 'large', label: L('Groß', 'Large'), note: '30 g' }, { value: 'flaps', label: L('Mit Klappen', 'With flaps'), note: '150 g' }]} />
      <p className="quiet">{L('Sie halten die Rakete im Wind gerade.', 'They keep the rocket straight in wind.')}</p>
      <p className="quiet">{L('Große Flossen sind für starke Motoren: Ist die Rakete zu schnell für ihre Propeller, führen die Flossen, und die Propeller dämpfen nur noch.', 'Large fins are for strong motors: when the rocket is too fast for its propellers, the fins lead and the propellers only damp.')}</p>
      {hasFlaps(c) && <p className="quiet">{L(`Vier Servos bewegen je eine Klappe und steuern, wo die Propeller schwach werden. Das hält auch noch schnellere Raketen gerade. Dafür bleibt ${outputsLeft(c) ? 'nur ein' : 'kein'} Schaltausgang für die Nutzlast. Bisher nur simuliert, gebaut hat es noch niemand.`, `Four servos each move a flap and steer where the propellers get weak. That keeps even faster rockets straight. In return ${outputsLeft(c) ? 'only one' : 'no'} switched output is left for the payload. Simulated only, nobody has built it yet.`)}</p>}
      {hasFlaps(c) && switches > outputsLeft(c) && <p className="problem">{L(`Deine Schritte nutzen ${switches} Schaltausgänge, das sind zu viele.`, `Your steps use ${switches} switched outputs, that is too many.`)} <a href="#program">{L('Schritte ändern', 'Change the steps')}</a></p>}</>)
    case 'cameras': {
      const all = info.parts.filter(p => p.kind === 'payload' && p.category === 'camera'), on = !!c.camera, inner = high ? 46 : 32
      const why = (p: HopPart) => !p.camera ? L('Maße unbekannt', 'Size unknown') : p.camera.height > 21.5 || Math.hypot(p.camera.width / 2, p.camera.depth + 1) > inner ? L('Zu groß für den Ring', 'Too large for the ring') : ''
      const out = removeModule({ ...project, payload: [] }, CAMERAS).wiring
      return panel(L('Kameras', 'Cameras'), <>
        <label className="switch"><input type="checkbox" checked={on} onChange={e => change({ rocket: { ...c, camera: e.target.checked ? CAMERA : undefined }, ...(!e.target.checked && { wiring: out }) })} /><span>{L('Eingebaut', 'Fitted')}</span></label>
        <p>{L('Zwei Kameras in einem Ring hinter der Spitze. Eine schaut zum Horizont, die andere über einen Spiegel am Rumpf hinunter: auf Propeller, Boden', 'Two cameras in a ring behind the nose. One looks to the horizon, the other through a mirror down along the body: at propellers, ground')}{high ? L(' und den Auswurf des Satelliten.', ' and the release of the satellite.') : L(' und Landung.', ' and landing.')}</p>
        {on && <>{contents}<PartPicker id="camera" label={L('Kamera', 'Camera')} parts={all} value={kit.camera} missing={c.camera ?? ''} onPick={camera => set({ camera })} figures={p => `2 × ${N(p.mass)} g${p.camera ? `, ${N(p.camera.width)} × ${N(p.camera.height)} × ${N(p.camera.depth)} mm` : ''}`} clash={why} />
          <About part={kit.camera} />{kit.camera && <Rules {...{ project, change }} part={kit.camera} uid={CAMERAS} />}</>}</>)
    }
    case 'pad': {
      const { rail } = towerOf(c)
      return panel(L('Startturm', 'Launch tower'), <>
        <p>{L('Eine Schiene führt die Rakete, bis sie schnell genug ist, um sich mit den Flossen selbst gerade zu halten.', 'A rail guides the rocket until it is fast enough for the fins to keep it straight.')}</p>
        <Slider id="rail" label={L('Führungslänge', 'Guided length')} min={1} max={6} step={0.1} value={rail} show={`${N(rail, 1)} m`} onChange={rail => set({ rail })} />
        {plan?.report.high && <table className="parts"><tbody><tr><td>{L('Geschwindigkeit am Schienenende', 'Speed when leaving the rail')}</td><td>{N(plan.report.high.railSpeed)} m/s</td></tr></tbody></table>}
        <Num id="toward" label={L('Landepunkt, Richtung', 'Landing point, bearing')} unit="°" step={5} min={0} max={359} value={c.toward ?? 0} onChange={toward => set({ toward })} />
        <p>{L(`Die Rakete landet ${AWAY} m neben dem Turm, 0° ist Norden. Wähle die Seite, auf der niemand steht.`, `The rocket lands ${AWAY} m beside the tower, 0° is north. Choose the side where nobody stands.`)}</p>
        <p className="quiet">{L('Aus Veranstaltungstraverse. Maße, Teile und Standsicherheit: ', 'Made of stage truss. Sizes, parts and stability: ')}<a href="https://github.com/JonathanHuettmann/hoplab/blob/main/docs/launch-tower.md" target="_blank" rel="noreferrer">launch-tower.md</a></p></>)
    }
    case 'parachute': return panel(L('Notfallschirm', 'Emergency parachute'), <><p>{L('Öffnet sich von selbst, wenn die Rakete die Kontrolle verliert.', 'Opens by itself if the rocket loses control.')}</p>{contents}{fixed}</>)
    case 'engine': {
      const e = plan?.report.engine
      return panel(L('Regelbares Triebwerk', 'Throttled engine'), <>
        <p className="tag-experiment">{L('Experiment, nur Simulation', 'Experiment, simulation only')}</p>
        <p>{L('Fester Brennstoff und flüssiges Lachgas. Ein Ventil regelt den Schub, die Brennkammer schwenkt bis 8° und lenkt. Propeller braucht diese Rakete nicht.', 'Solid fuel and liquid nitrous oxide. A valve sets the thrust, the chamber swings by up to 8° and steers. This rocket needs no propellers.')}</p>
        <Slider id="hop" label={L('Sprunghöhe', 'Height of the hop')} min={10} max={100} step={5} value={c.hop ?? 50} show={`${N(c.hop ?? 50)} m`} onChange={hop => set({ hop })} />
        <Slider id="hop-speed" label={L('Tempo', 'Speed')} min={3} max={15} step={1} value={c.speed ?? 8} show={`${N(c.speed ?? 8)} m/s`} onChange={speed => set({ speed })} />
        {e && <p className="quiet">{L(`Bis ${N(e.most)} N Schub. Der Treibstoff reicht für etwa ${N(e.burn)} s, dieser Sprung braucht etwa ${N(e.need)} s.`, `Up to ${N(e.most)} N of thrust. The propellant lasts for about ${N(e.burn)} s, this hop takes about ${N(e.need)} s.`)}</p>}
        {contents}
        <p className="quiet"><a href="#engine">{L('Ventil, Tanktemperatur und Pannen ausprobieren', 'Try out valve, tank temperature and failures')}</a></p>
        <p className="quiet"><a href="https://github.com/JonathanHuettmann/hoplab/tree/main/engines/hybrid-80n" target="_blank" rel="noreferrer">{L('Zeichnung, Annahmen und offene Fragen', 'Drawing, assumptions and open questions')}</a></p></>)
    }
    case 'tank': return panel(L('Tank und Ventile', 'Tank and valves'), <><p>{L('Das Lachgas drückt sich selbst aus dem Tank, bei 20 °C mit etwa 50 bar. Fällt etwas aus, schließt das Absperrventil und der Fallschirm öffnet.', 'The nitrous oxide pushes itself out of the tank, with about 50 bar at 20 °C. If something fails, the shut-off valve closes and the parachute opens.')}</p>{contents}
      <p className="quiet">{L('Alle Massen sind geschätzt.', 'All masses are estimates.')}</p></>)
    case 'battery': if (c.engine) return panel(L('Akku', 'Battery'), <><p>{L('Versorgt nur Ventile, Servos und Elektronik.', 'Only supplies valves, servos and electronics.')}</p>{contents}</>)
      return panel(L('Akku', 'Battery'), <><p>{high && plan?.report.high && L(`Fall und Landung brauchen etwa ${N(plan.report.high.energy)} Wh, der Akku hat ${N(kit.battery ? kit.battery.battery!.capacity / 1000 * 3.7 * kit.battery.battery!.cells : 0)} Wh.`, `Fall and landing take about ${N(plan.report.high.energy)} Wh, the battery holds ${N(kit.battery ? kit.battery.battery!.capacity / 1000 * 3.7 * kit.battery.battery!.cells : 0)} Wh.`)} {L('Reicht rechnerisch für', 'By calculation lasts for')} {N((plan?.report.hoverTime ?? 0) / 60, 1)} min {L('Schweben.', 'of hovering.')} {plan && L(`Bei Vollgas fließen etwa ${N(plan.report.fullCurrent)} A`, `Full throttle draws about ${N(plan.report.fullCurrent)} A`)}{kit.battery && L(`, dieser Akku liefert ${N(kit.battery.battery!.maxCurrent)} A.`, `, this battery delivers ${N(kit.battery.battery!.maxCurrent)} A.`)}</p>
      <PartPicker id="battery" label={L('Akku', 'Battery')} parts={of('battery')} value={kit.battery} missing={c.battery ?? ''} onPick={battery => set({ battery })} figures={figures.battery} clash={clash.battery} />
      <About part={kit.battery} /></>)
    case 'electronics': return panel(L('Bordelektronik', 'Electronics'), <>{contents}{fixed}</>)
    case 'legs': return panel(L('Landebeine', 'Landing legs'), <><p>{L('Kippt im Stand erst ab', 'Tips over only beyond')} {N(plan?.report.tipAngle ?? 0)}°.</p>
      <PartPicker id="legs" label={L('Landebeine', 'Landing legs')} parts={of('legs')} value={kit.legs} missing={c.legs ?? ''} onPick={legs => set({ legs })} figures={figures.legs} clash={clash.legs} />
      <About part={kit.legs} /></>)
    case 'body': return panel(L('Rumpf und Spitze', 'Body and nose'), <>{contents}{fixed}</>)
  }
  return panel(L('Nutzlastfach', 'Payload bay'), bay)
}
