// SPDX-License-Identifier: GPL-3.0-or-later
// Building steps and shopping list of the payload bay with side hatch. The part itself is in hatch.ts.
import type { Text } from '../api'
import type { Add, Guide, Place, Step, Thing, Vec } from './assembly'
import { HATCH as H } from './hatch'
import { ignitionItems, type Item } from './plan'

const T = (en: string, de: string): Text => ({ en, de }), v = (z: number): Vec => [0, 0, z]
const METAL = '#aeb4b8', BLUE = '#2f6db5', GOLD = '#b98a2f'

const OPEN = 105 // degrees

export function hatchGuide(printed: { id: string; name: Text; count: number }[], rods: { length: number }[]): Guide {
  const things = new Map<string, Thing>(), thing = (id: string, name: Text, count: number, o: Partial<Thing>) => { things.set(id, { id, name, count, ...o }) }
  for (const p of printed) things.set(p.id, { id: p.id, name: p.name, count: p.count, printed: true })
  // Second place of the moving parts: hatch open, pin down
  const a = (OPEN * Math.PI) / 180, c = Math.cos(a), n = Math.sin(a), { x: hx, y: hy } = H.hinge, down: Place[] = [{ at: v(0) }, { at: v(-H.travel) }]
  things.get('hatch')!.places = [{ at: v(0) }, { at: [hx - c * hx + n * hy, hy - n * hx - c * hy, 0], x: [c, n, 0] }]
  things.get('latch-slider')!.places = down
  const s = H.servo, l = H.latch, up = s.z + H.travel / 2, top = l.z + 7.5, mid = (H.floor + H.roof) / 2
  thing('servo', T('Micro servo with metal gears', 'Mikroservo mit Metallgetriebe'), 1, { solids: [{ box: [22.8, 22.7, 12.2], at: [s.x - 5.4, -19.4, s.z], colour: BLUE }, { box: [32.2, 2.5, 12], at: [s.x - 5.4, -25.4, s.z], colour: BLUE }, { rod: 2.8, from: [s.x, -30.7, s.z], to: [s.x, -34, s.z], colour: METAL }] })
  thing('horn', T('Servo horn with M2 screw, 10 mm from its axis', 'Servohorn mit M2-Schraube, 10 mm von der Achse'), 1, { solids: [{ rod: 1.6, from: [s.x, -35, s.z], to: [s.x + 7.6, -35, up], colour: '#eceae6' }, { rod: 1, from: [s.x + 7.6, -34, up], to: [s.x + 7.6, -40, up], colour: METAL }] })
  thing('latch-pin', T(`Latch pin, steel wire 2 mm, ${rods[1].length} mm`, `Riegelstift, Stahldraht 2 mm, ${rods[1].length} mm`), 1, { solids: [{ rod: 1, from: [l.x, l.y, top - rods[1].length], to: [l.x, l.y, top], colour: METAL }], places: down })
  thing('hinge-pin', T(`Hinge pin, carbon rod 2 mm, ${rods[0].length} mm`, `Scharnierstift, Carbonstab 2 mm, ${rods[0].length} mm`), 1, { solids: [{ rod: 1, from: [H.hinge.x, H.hinge.y, mid - rods[0].length / 2], to: [H.hinge.x, H.hinge.y, mid + rods[0].length / 2], colour: METAL }] })
  thing('eject-spring', T('Compression spring, 12 mm wide, 38 mm long', 'Druckfeder, 12 mm breit, 38 mm lang'), 2, { solids: [{ spring: 5.5, from: [H.spring.seat, 0, 0], to: [H.spring.face, 0, 0], wire: 0.6, turns: 7, colour: METAL }], places: H.spring.z.map(z => ({ at: v(z) })) })
  thing('satellite', T('Can satellite', 'Dosensatellit (CanSat)'), 1, { solids: [{ rod: H.can.r, from: [H.can.x, 0, H.floor], to: [H.can.x, 0, H.floor + H.can.height], colour: GOLD }] })

  const F = T('Floor with latch', 'Boden mit Riegel'), B = T('Bay and hatch', 'Fach und Klappe'), C = T('Loading and testing', 'Beladen und testen'), below = { z: 1424, size: 150, turn: 30, up: -14 }, front = { z: 1520, size: 300, turn: 78, up: 14 }
  const wide = { z: 1515, size: 330, turn: 48, up: 18 }
  const opened: Add[] = ['hatch-bay', 'eject-spring', 'pusher', 'hatch-roof', 'hatch-floor', 'servo', 'hinge-pin'].map((id): Add => ({ id, done: true })).concat(['hatch', 'latch-slider', 'latch-pin'].map(id => ({ id, done: true, only: [1] })))
  const steps: Step[] = [
    { chapter: F, stage: 'floor', title: T('Servo', 'Servo'), look: below, fix: [['m2x8', 2]], add: [{ id: 'hatch-floor' }, { id: 'servo', from: [0, 45, 0] }], text: [
      T('Push the servo from the inside through the window of the floor and screw it on. Its axis points outwards.', 'Das Servo von innen durch das Fenster am Boden schieben und festschrauben. Seine Achse zeigt nach außen.')] },
    { chapter: F, stage: 'floor', title: T('Slider and latch pin', 'Schieber und Riegelstift'), look: { z: 1462, size: 240, turn: 30, up: -8 }, fix: [['m2x8', 1]], add: [{ id: 'latch-slider', only: [0], from: v(-40) }, { id: 'latch-pin', only: [0], from: v(-60) }, { id: 'horn', from: [0, -40, 0] }], text: [
      T('Glue the pin into latch-slider.stl, flush at the bottom. Round off its upper end, polish it and put a little wax on it.', 'Den Stift in latch-slider.stl einkleben, unten bündig. Das obere Ende abrunden, den Stift polieren und dünn wachsen.'),
      T('Switch the servo on at 1500 µs and put the horn on level, pointing to the pin. At 1000 µs the pin is up (locked), at 2000 µs it is down (open). If it runs the other way, reverse the output of the servo.', 'Das Servo mit 1500 µs einschalten und das Horn waagerecht aufstecken, zum Stift hin. Bei 1000 µs ist der Stift oben (zu), bei 2000 µs unten (offen). Läuft es andersherum, den Ausgang umkehren.')] },
    { chapter: B, stage: 'bay', title: T('Springs and pusher', 'Federn und Auswerfer'), look: front, add: [{ id: 'hatch-bay' }, { id: 'eject-spring', from: [90, 0, 0] }, { id: 'pusher', from: [130, 0, 0] }], text: [
      T('Glue both springs on the pegs of the bay and the pusher on the springs. Tie it back with thin cord as well: it may move 26 mm and has to stay in the bay.', 'Beide Federn auf die Zapfen im Fach kleben und den Auswerfer auf die Federn. Zusätzlich mit dünner Schnur sichern: Er darf sich 26 mm bewegen und muss im Fach bleiben.')] },
    { chapter: B, stage: 'bay', title: T('Hatch', 'Klappe'), look: front, add: [{ id: 'hatch', only: [0], from: [90, 0, 0] }, { id: 'hinge-pin', from: v(190) }], text: [
      T('Hold the hatch in the opening and push the hinge pin through all knuckles from above. A drop of glue at both ends. The hatch has to fall open by its own weight.', 'Die Klappe in die Öffnung halten und den Scharnierstift von oben durch alle Ösen schieben. An beiden Enden ein Tropfen Kleber. Die Klappe muss von allein auffallen.')] },
    { chapter: B, stage: 'bay', title: T('Upper ring', 'Oberer Ring'), look: front, fix: [['m3x8', 3]], add: [{ id: 'hatch-roof', from: v(70) }], text: [
      T('Tape the cables to the nose along the back wall first, clear of the pusher.', 'Vorher die Kabel zur Spitze an der Rückwand festkleben, neben dem Auswerfer.')] },
    { chapter: B, stage: 'bay', title: T('Floor', 'Boden'), look: { ...front, z: 1500, size: 400, up: 0 }, fix: [['m3x8', 3]], add: [{ id: 'hatch-floor', done: true, from: v(-110) }, { id: 'servo', done: true, from: v(-110) }, { id: 'latch-slider', only: [0], done: true, from: v(-110) }, { id: 'latch-pin', only: [0], done: true, from: v(-110) }, { id: 'horn', done: true, from: v(-110) }], text: [
      T('Pin down, hatch closed. Push the floor in from below, the pin finds its way through the lower guide. Then move the servo to 1000 µs: the pin has to slide through the tongue of the hatch without force.', 'Stift unten, Klappe zu. Den Boden von unten einschieben, der Stift findet durch die untere Führung. Dann das Servo auf 1000 µs fahren: Der Stift muss ohne Kraft durch die Zunge der Klappe gleiten.')] },
    { chapter: C, stage: 'open', title: T('Open it for the first time', 'Zum ersten Mal öffnen'), look: wide, add: opened, text: [
      T('Move the servo to 2000 µs, still without a satellite. The pin goes down and the hatch swings open.', 'Das Servo auf 2000 µs fahren, noch ohne Satellit. Der Stift geht nach unten, die Klappe schwingt auf.')] },
    { chapter: C, stage: 'open', title: T('Satellite', 'Satellit'), look: wide, add: [{ id: 'satellite', from: [150, 0, 0] }], text: [
      T('Hatch open: press the satellite against the springs, its parachute lies folded on top of it. Close the hatch, lock it with the servo.', 'Klappe auf: den Satelliten gegen die Federn drücken, sein Fallschirm liegt gefaltet obendrauf. Klappe schließen und mit dem Servo verriegeln.')],
      warn: T('The springs push with about 50 N. Keep your face away from the opening.', 'Die Federn drücken mit etwa 50 N. Gesicht weg von der Öffnung.') },
    { chapter: C, stage: 'open', title: T('Test on the ground', 'Test am Boden'), look: wide, add: [], text: [
      T('Lay the bay on its back, catch the satellite with a blanket and open it 20 times: standing, lying, and with a weight of 2 kg pressing on the hatch from inside. It has to open every time.', 'Das Fach auf den Rücken legen, den Satelliten mit einer Decke auffangen und 20 Mal öffnen: stehend, liegend und mit 2 kg, die von innen auf die Klappe drücken. Sie muss jedes Mal aufgehen.'),
      T('Film it from the side with 240 pictures per second and measure how fast the satellite leaves. The simulation expects 1.5 m/s. Tell us what you measured.', 'Von der Seite mit 240 Bildern pro Sekunde filmen und messen, wie schnell der Satellit herauskommt. Die Simulation rechnet mit 1,5 m/s. Schreib uns, was du gemessen hast.')] },
  ]
  return { things, steps }
}

export function hatchShopping(rods: { length: number }[], grams?: number): Item[] {
  const g = grams ? Math.round(grams * 1.2 / 10) * 10 : 0
  return [
    { id: 'hatch-filament', group: 'body', count: 1, name: g ? T(`Filament ASA or PETG, about ${g} g`, `Filament ASA oder PETG, etwa ${g} g`) : T('Filament ASA or PETG', 'Filament ASA oder PETG'), note: T('With 20 % for failed prints. ASA makes the bay 15 % lighter, for flights that matters.', 'Mit 20 % für Fehldrucke. Mit ASA wird das Fach 15 % leichter, für Flüge zählt das.') },
    { id: 'hatch-spring', group: 'body', count: 2, name: T('Compression spring 1.0 x 12 x 38 mm, about 1 N/mm', 'Druckfeder 1,0 x 12 x 38 mm, etwa 1 N/mm'), note: T('Has to go down to 13 mm without touching itself: at most 10 coils in total.', 'Muss sich auf 13 mm zusammendrücken lassen: höchstens 10 Windungen insgesamt.') },
    { id: 'hatch-wire', group: 'body', count: 1, name: T(`Spring steel wire 2 mm, ${rods[1].length} mm`, `Federstahldraht 2 mm, ${rods[1].length} mm`), note: T('Latch pin.', 'Riegelstift.') },
    { id: 'hatch-rod', group: 'body', count: 1, name: T(`Carbon rod 2 mm, ${rods[0].length} mm`, `Carbonstab 2 mm, ${rods[0].length} mm`), note: T('Hinge pin.', 'Scharnierstift.') },
    { id: 'hatch-servo', group: 'electronics', count: 1, name: T('Micro servo with metal gears, MG90S size', 'Mikroservo mit Metallgetriebe, Größe MG90S'), note: T('At least 1.8 kg cm. Pulls the latch pin.', 'Mindestens 1,8 kg cm. Zieht den Riegelstift.') },
    { id: 'hatch-screws', group: 'small', count: 1, name: T('Screws: 6 x M3 x 8, 3 x M2 x 8', 'Schrauben: 6 x M3 x 8, 3 x M2 x 8') },
    { id: 'hatch-small', group: 'small', count: 1, name: T('Foam 1 mm, thin cord 0.5 m, epoxy glue', 'Schaumstoff 1 mm, dünne Schnur 0,5 m, Epoxidkleber') },
    ...ignitionItems(),
  ]
}
