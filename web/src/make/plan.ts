// SPDX-License-Identifier: GPL-3.0-or-later
// Shopping list and building steps, derived from the project and its printed parts.
import type { HopPart, Project, Text } from '../api'
import type { Kit } from '../project'
import type { Rocket, Rod, Settings } from './cad'
import type { Part } from './workshop'
import { film, FILM, offsets } from './cad'

export type Item = { id: string; group: Group; name: Text; count: number; note?: Text; price?: { amount: number; currency: string }; url?: string }
export type Hole = { z: number; angles: number[]; size: number; what: Text }
export type Group = 'drive' | 'electronics' | 'body' | 'payload' | 'small' | 'launch' | 'tools'
export const GROUPS: Record<Group, Text> = {
  drive: { de: 'Antrieb', en: 'Propulsion' }, electronics: { de: 'Elektronik', en: 'Electronics' }, body: { de: 'Rumpf und Beine', en: 'Body and legs' }, payload: { de: 'Nutzlast', en: 'Payload' },
  small: { de: 'Kleinteile', en: 'Small parts' }, launch: { de: 'Erst für Flüge mit Feststoffmotor', en: 'Only for flights with a solid motor' }, tools: { de: 'Werkzeug und Sicherheit', en: 'Tools and safety' },
}

export function rocketOf(p: Project, kit: Kit, modules: HopPart[]): Rocket | null {
  if (p.rocket.engine || p.rocket.airframe) return null // nothing of it can be printed yet
  const m = kit.motor?.motor, b = kit.battery, d = kit.drive?.drive, l = kit.legs?.legs
  if (!m || !b?.battery || !d || !l) return null
  return {
    motor: { diameter: m.diameter, length: m.length }, offsets: offsets(p.rocket.count, m.diameter, p.rocket.stages), battery: { height: b.height, width: b.battery.width, depth: b.battery.depth }, propeller: d.diameter, fins: p.rocket.fins, tallBay: !!p.rocket.tallBay, clearBay: !!p.rocket.clearBay, camera: kit.camera?.camera,
    legs: { radius: l.radius, clearance: l.clearance, damping: l.damping }, modules: modules.filter(x => x.height > 0 && !x.model && x.category !== 'satellite').map(x => x.height),
  }
}

const FPV = 'https://www.fpv24.com/de/', KLIMA = 'https://www.raketenmodellbau-klima.de/Raketenmodellbau/Zubehoer/'
const eur = (amount: number) => ({ amount, currency: 'EUR' })
const T = (en: string, de: string): Text => ({ en, de })

export function shopping(p: Project, kit: Kit, modules: { part: HopPart; name: string }[], s: Settings, printed: Part[], rods: Rod[], grams?: number): Item[] {
  const out: Item[] = [], add = (id: string, group: Group, count: number, name: Text, o: Partial<Item> = {}) => out.push({ id, group, count, name, ...o })
  const part = (group: Group, x: HopPart | undefined, count: number, o: Partial<Item> = {}) => { if (x) add(x.id, group, count, x.name, { price: x.price, url: x.source, ...o }) }
  const inch = ((kit.drive?.drive?.diameter ?? 129) / 25.4).toFixed(1), standard = kit.drive?.id === 'drive-2207-5in', mm = Math.round

  part('drive', kit.drive, 4, { note: T('Motors only, the propellers are listed below.', 'Nur die Motoren, die Propeller stehen darunter.') })
  add('propellers', 'drive', 2, T(`Set of propellers ${inch} inch, 2 left and 2 right`, `Satz Propeller ${inch} Zoll, 2 links und 2 rechts`), { note: T('One set to fly, one spare.', 'Ein Satz zum Fliegen, einer als Ersatz.'), ...(standard && { price: eur(2.99), url: FPV + 'gemfan/gemfan-freestyle-4s-propeller-3-blatt-midnight-gray-51-zoll' }) })
  part('drive', kit.battery, 1)
  add('esc', 'drive', 1, T('Motor controller 4-in-1, 55 A, GEPRC Taker E55', 'Motorregler 4-in-1, 55 A, GEPRC Taker E55'), { price: eur(56.9), url: FPV + 'geprc/geprc-taker-e55-96k-bl32-4in1-55a-36s-esc' })

  add('fc', 'electronics', 1, T('Flight controller H743, OddityRC', 'Flugregler H743, OddityRC'), { price: eur(104.9), url: FPV + 'oddityrc/oddityrc-h743-fc-flight-controller', note: T('Needs ArduPilot, five free serial ports and 10 outputs, 14 to use all payload outputs. Check its pin plan before buying.', 'Braucht ArduPilot, fünf freie serielle Anschlüsse und 10 Ausgänge, 14 für alle Nutzlastausgänge. Vor dem Kauf den Anschlussplan prüfen.') })
  add('gps', 'electronics', 1, T('GPS with compass, HGLRC M100 Pro', 'GPS mit Kompass, HGLRC M100 Pro'), { price: eur(24.9), url: FPV + 'hglrc/hglrc-m100-pro-gps-qmc5883l-compass-fpv' })
  add('range', 'electronics', 1, T('Range and flow sensor MicoAir MTF-01', 'Abstands- und Driftsensor MicoAir MTF-01'), { price: eur(26.69), url: 'https://www.rotorama.com/product/micoair-mtf-01-optical-flow-a-range-sensor' })
  add('esp32', 'electronics', 1, T('ESP32 board with antenna connector for live data', 'ESP32-Platine mit Antennenanschluss für Livedaten'), { note: T('S3, C3, C5, C6 or S2. See docs/live-data.md.', 'S3, C3, C5, C6 oder S2. Siehe docs/live-data.md.') })
  const xr3 = { price: eur(35.99), url: 'https://www.rotorama.com/product/radiomaster-xr3-nano' }
  if (s.antenna) {
    add('receiver', 'electronics', 1, T('Radio receiver Radiomaster XR3 Nano (ELRS), two antenna sockets', 'Funkempfänger Radiomaster XR3 Nano (ELRS), zwei Antennenbuchsen'), { ...xr3, note: T('Stops the rocket by hand and carries the live data (MAVLink mode). Needs a matching remote control.', 'Stoppt die Rakete von Hand und überträgt die Livedaten (MAVLink-Modus). Braucht eine passende Fernsteuerung.') })
    add('foil', 'electronics', 1, T('Copper foil tape, 6 mm wide, 0.5 m', 'Kupferfolienband, 6 mm breit, 0,5 m'), { note: T('For two antennas on the body tube.', 'Für zwei Antennen auf dem Rumpfrohr.') })
    add('pigtail', 'electronics', 2, T('Coax cable with IPEX-1 plug, 20 cm, other end open', 'Koaxkabel mit IPEX-1-Stecker, 20 cm, anderes Ende offen'))
  } else add('receiver', 'electronics', 1, T('Radio receiver Radiomaster RP1 (ELRS)', 'Funkempfänger Radiomaster RP1 (ELRS)'), { price: eur(24.9), url: FPV + 'radiomaster/radiomaster-rp1-elrs-24ghz-nano-receiver', note: T('To stop the rocket by hand. Needs a matching remote control.', 'Um die Rakete von Hand zu stoppen. Braucht eine passende Fernsteuerung.') })
  add('servo', 'electronics', 1, T('Micro servo, 9 g', 'Mikroservo, 9 g'), { note: T('Releases the parachute.', 'Löst den Fallschirm aus.') })

  if (!s.printTube) add('tube', 'body', 1, T(`Cardboard or glass fibre tube, ${s.tube} mm outside, ${s.wall} mm wall, 540 mm long`, `Rohr aus Pappe oder GFK, ${s.tube} mm außen, ${s.wall} mm Wand, 540 mm lang`), { note: T('Enter the size you really got on the right, all printed parts follow.', 'Trag rechts das Maß ein, das du wirklich bekommst, alle Druckteile passen sich an.') })
  for (const r of rods) add('rod-' + r.name.en, 'body', r.count, r.name, { note: T(`Cut to ${r.length} mm each, ${mm(r.count * r.length / 10) / 100} m in total.`, `Je ${r.length} mm lang zuschneiden, zusammen ${String(mm(r.count * r.length / 10) / 100).replace('.', ',')} m.`) })
  add('filament', 'body', 1, grams ? T(`Filament PETG, about ${mm(grams * 1.2 / 10) * 10} g`, `Filament PETG, etwa ${mm(grams * 1.2 / 10) * 10} g`) : T('Filament PETG', 'Filament PETG'), { note: T('With 20 % for failed prints. The solid motor tube needs ASA, ABS or PC.', 'Mit 20 % für Fehldrucke. Das Motorrohr braucht ASA, ABS oder PC.') })
  add('chute', 'body', 1, T('Parachute, 100 cm', 'Fallschirm, 100 cm'), { price: eur(28.9), url: KLIMA + 'Ersatz-Bauteile/Fallschirme-Flatterbaender.htm?a=catalog&p=88' })
  add('chute-spring', 'body', 1, T('Compression spring, 50 to 60 mm wide, 100 mm long, light', 'Druckfeder, 50 bis 60 mm breit, 100 mm lang, leicht'), { note: T('Pushes out the parachute. Find the strength by testing.', 'Wirft den Fallschirm aus. Die Stärke im Versuch ermitteln.') })
  const rate = ((kit.legs?.legs?.stiffness ?? 0) * 6.1 / 1000).toFixed(1) // the damper is a lever: force x 2.5, travel / 2.5
  if (kit.legs?.legs && kit.legs.legs.damping > 10) add('leg-spring', 'body', 4, T('Compression spring 1.5 x 10.7 x 50.8 mm, 4 N/mm', 'Druckfeder 1,5 x 10,7 x 50,8 mm, 4 N/mm'), { price: eur(7.99), url: 'https://www.sodemann-federn.de/c04200592000s', note: T(`For the dampers, at most 12 mm wide. Design value: ${rate} N/mm, 3.5 also landed safely in the simulation. The damper moves 0.4 mm per mm at the foot, so the design value is ${kit.legs.legs.stiffness} N/m at the foot.`, `Für die Dämpfer, höchstens 12 mm breit. Entwurfswert: ${rate.replace('.', ',')} N/mm, mit 3,5 klappten die Landungen in der Simulation auch. Der Dämpfer bewegt sich 0,4 mm je mm am Fuß, der Entwurfswert ergibt also ${kit.legs.legs.stiffness} N/m am Fuß.`) })
  add('shield', 'body', 1, T(`Aluminium sheet 0.5 mm, disc of ${mm(2 * (s.tube / 2 - s.wall) - 1)} mm`, `Alublech 0,5 mm, Scheibe mit ${mm(2 * (s.tube / 2 - s.wall) - 1)} mm`), { note: T('Heat shield above the solid motor.', 'Hitzeschott über dem Feststoffmotor.') })

  if (printed.some(x => x.id === 'bay-frame')) {
    const c = film(p.rocket, s)
    add('film', 'payload', 1, T(`Clear film, PETG or polycarbonate, ${FILM} mm, cut to ${c.length} x ${c.height} mm`, `Klare Folie, PETG oder Polycarbonat, ${String(FILM).replace('.', ',')} mm, Zuschnitt ${c.length} x ${c.height} mm`), { note: T('Windows of the payload bay. Buy a sheet that gives a spare. Not acrylic, it splinters.', 'Fenster des Nutzlastfachs. Einen Bogen kaufen, der für ein Ersatzstück reicht. Kein Acryl, das splittert.') })
  }
  modules.forEach(({ part: m, name }, i) => add(`${m.id}-${i}`, 'payload', 1, { en: name, de: name }, { price: m.price, url: m.source }))
  if (kit.camera) {
    part('payload', kit.camera, 2, { note: T('One looks to the horizon, one down.', 'Eine schaut zum Horizont, eine nach unten.') })
    add('mirror', 'payload', 1, T('First surface mirror, 25 x 25 mm, 1 mm thick', 'Oberflächenspiegel, 25 x 25 mm, 1 mm dick'), { note: T('An ordinary mirror works for a test, but shows a faint second image.', 'Ein normaler Spiegel geht zum Testen, zeigt aber ein schwaches Doppelbild.') })
    add('window', 'payload', 1, T('Clear plastic sheet, 25 x 25 mm, 0.5 to 1 mm', 'Klare Kunststoffscheibe, 25 x 25 mm, 0,5 bis 1 mm'))
    add('card', 'payload', 2, T('Memory card for the camera', 'Speicherkarte für die Kamera'), { note: T('For the XIAO: microSD up to 32 GB, formatted as FAT32.', 'Für den XIAO: microSD bis 32 GB, als FAT32 formatiert.') })
  }
  const sensors = modules.filter(m => m.part.driver), plugs = sensors.filter(m => !(m.part.driver! in SOLDERED)).length
  if (sensors.length) add('sensor-board', 'payload', 1, T('Sensor board, Adafruit QT Py RP2040', 'Sensorplatine, Adafruit QT Py RP2040'), { price: { amount: 9.95, currency: 'USD' }, url: 'https://www.adafruit.com/product/4900', note: T('Reads all sensors and sends their values to the flight controller. A Raspberry Pi Pico works too, but has no plug for the sensors.', 'Liest alle Sensoren und schickt ihre Werte an den Flugregler. Ein Raspberry Pi Pico geht auch, hat aber keinen Stecker für die Sensoren.') })
  if (plugs) add('stemma', 'payload', plugs, T('Cable STEMMA QT / Qwiic, 50 or 100 mm', 'Kabel STEMMA QT / Qwiic, 50 oder 100 mm'), { price: { amount: 0.95, currency: 'USD' }, url: 'https://www.adafruit.com/product/4210', note: T('From sensor to sensor, no soldering.', 'Von Sensor zu Sensor, ohne Löten.') })

  const decks = printed.filter(x => ['servo-deck', 'controller-deck', 'battery-tray', 'arm-hub', 'motor-ring-low', 'motor-ring-high', 'shield-ring'].includes(x.id)).length
  add('m3x8', 'small', decks * 3 + 6 + 16 + 2 + (kit.camera ? 3 : 0), T('Screw M3 x 8', 'Schraube M3 x 8'), { note: T('Decks, bay, nose, propeller motors. Motors below size 2203 usually take M2.', 'Platten, Fach, Spitze, Propellermotoren. Motoren unter Größe 2203 brauchen meist M2.') })
  add('m3x20', 'small', 8, T('Screw M3 x 20 with lock nut', 'Schraube M3 x 20 mit Stoppmutter'), { note: T('Propeller arms.', 'Ausleger.') })
  add('m3x18', 'small', 8, T('Screw M3 x 18 with lock nut', 'Schraube M3 x 18 mit Stoppmutter'), { note: T('Struts at the body.', 'Streben am Rumpf.') })
  add('m3x30', 'small', 4, T('Screw M3 x 30 with lock nut', 'Schraube M3 x 30 mit Stoppmutter'), { note: T('Struts at the feet.', 'Streben an den Füßen.') })
  add('m3-spacer', 'small', 8, T('Spacer M3 x 20, nylon', 'Abstandsbolzen M3 x 20, Nylon'), { note: T('Flight controller and motor controller.', 'Flugregler und Motorregler.') })
  if (printed.some(x => x.id === 'module-plate')) add('m3-rod', 'small', 3, T('Threaded rod M3, 90 mm, nylon, with nuts', 'Gewindestange M3, 90 mm, Nylon, mit Muttern'), { note: T('Holds the payload stack.', 'Hält den Nutzlaststapel.') })
  add('cord', 'small', 1, T('Thin cord 1 m and shock cord 2 m', 'Dünne Schnur 1 m und Fangleine 2 m'), { note: T('Release of the parachute, and to tie nose, bay and body together.', 'Für die Auslösung, und um Spitze, Fach und Rumpf zusammenzuhalten.') })
  add('rubber', 'small', 4, T('Rubber disc, 30 mm', 'Gummischeibe, 30 mm'))
  add('capacitor', 'small', 1, T('Capacitor 1000 µF, 35 V, low ESR', 'Kondensator 1000 µF, 35 V, Low ESR'), { note: T('Solder it to the battery pads of the motor controller, mind the polarity. It absorbs voltage peaks.', 'An die Akkuanschlüsse des Motorreglers löten, auf die Polung achten. Er fängt Spannungsspitzen ab.') })
  add('cables', 'small', 1, T('XT60 plug with 12 AWG silicone wire, 26 AWG silicone wire, cable ties, battery strap 15 mm', 'XT60-Stecker mit Silikonkabel 12 AWG, Silikonkabel 26 AWG, Kabelbinder, Klettband 15 mm'))
  add('epoxy', 'small', 1, T('Epoxy glue', 'Epoxidkleber'))

  part('launch', kit.motor, p.rocket.count * (p.rocket.stages ?? 1), { note: T('Only versions without ejection charge, usually marked P. An ejection charge would destroy the rocket.', 'Nur Ausführungen ohne Ausstoßladung, meist mit P gekennzeichnet. Eine Ausstoßladung würde die Rakete zerstören.') })
  add('igniter', 'launch', 1, T('Electric igniters, 6 pieces', 'Elektrische Zünder, 6 Stück'), { price: eur(5.9), url: KLIMA + 'Anzuendmittel.htm?a=catalog&p=76' })

  add('charger', 'tools', 1, T(`LiPo charger for ${kit.battery?.battery?.cells ?? 4} cells`, `LiPo-Ladegerät für ${kit.battery?.battery?.cells ?? 4} Zellen`))
  add('lipo-bag', 'tools', 1, T('Fireproof bag for the battery', 'Feuerfeste Tasche für den Akku'))
  add('glasses', 'tools', 1, T('Safety glasses for everybody', 'Schutzbrillen für alle'))
  add('tools', 'tools', 1, T('Soldering iron, multimeter, scale, 3 mm drill, fine saw', 'Lötkolben, Multimeter, Waage, 3-mm-Bohrer, feine Säge'))
  return out
}

/** Sensors without a plug: what goes to which pin of the QT Py. The same as in firmware/sensor-board/pins.h */
const SOLDERED: Record<string, string> = {
  pa1616d: 'TX - A0, RX - A1', hx711: 'DAT - A2, CLK - A3', max31855: 'CLK - SCK, DO - MI, CS - SDA', max31865: 'CLK - SCK, SDO - MI, SDI - MO, CS - SCL', sph0645: 'BCLK - SDA, LRCL - SCL, DOUT - MI, SEL - GND',
}

/** Building steps. The names of printed parts match the files. */
export function steps(p: Project, s: Settings, printed: Part[], outputs: { module: Text; output: Text }[], drill: Hole[], sensors: { name: string; driver: string }[]): { title: Text; text: Text[] }[] {
  const has = (id: string) => printed.some(x => x.id === id)
  const f = (id: string) => `${id}.stl`
  return [
    { title: T('Print a test fit', 'Passung testen'), text: [
      T(`Measure the tube and enter its size. Print ${f('controller-deck')} first: it has to slide into the tube without force and without rattling. If not, change the play and load the files again.`, `Rohr messen und das Maß eintragen. Zuerst ${f('controller-deck')} drucken: Die Platte muss ohne Kraft und ohne Klappern ins Rohr gleiten. Passt es nicht, das Spiel ändern und die Dateien neu laden.`),
      T('Then print the rest. The files already lie the right way up. 0.2 mm layers, 3 walls, 25 % infill, unless a part says otherwise.', 'Dann den Rest drucken. Die Dateien liegen schon richtig herum. 0,2 mm Schichthöhe, 3 Wandlinien, 25 % Füllung, wenn beim Teil nichts anderes steht.')] },
    { title: T('Prepare the body tube', 'Rumpfrohr vorbereiten'), text: [s.printTube
      ? T(`Glue ${f('tube-1')}, ${f('tube-2')} and ${f('tube-3')} together with the two couplers. All holes are already there.`, `${f('tube-1')}, ${f('tube-2')} und ${f('tube-3')} mit den zwei Verbindern verkleben. Alle Löcher sind schon drin.`)
      : T('Print drill-template.svg at 100 %, wrap it around the tube and drill. Cut the four openings for the arms and the battery door.', 'drill-template.svg in 100 % drucken, um das Rohr wickeln und bohren. Die vier Öffnungen für die Ausleger und die Akkuklappe ausschneiden.'),
      ...(s.printTube ? [] : [T('The template is larger than A4. Print it on several sheets, or measure: distance from the bottom of the tube, and around the tube from a vertical line (propeller 1).', 'Die Schablone ist größer als A4. Auf mehrere Blätter drucken, oder abmessen: Abstand von der Unterkante des Rohrs und auf dem Umfang ab einer senkrechten Linie (Propeller 1).'),
        ...[...drill].sort((a, b) => a.z - b.z).map(d => { const at = d.angles.map(a => Math.round((a / 360) * Math.PI * s.tube)).join(', '); return T(`${Math.round(d.z - 150)} mm: ${d.what.en}, holes of ${d.size} mm at ${at} mm.`, `${Math.round(d.z - 150)} mm: ${d.what.de}, Löcher mit ${String(d.size).replace('.', ',')} mm bei ${at} mm.`) }),
        T(`181 mm: arms, four openings of 10.6 x 10.6 mm at ${[0, 1, 2, 3].map(i => Math.round((i * Math.PI * s.tube) / 4)).join(', ')} mm.`, `181 mm: Ausleger, vier Öffnungen mit 10,6 x 10,6 mm bei ${[0, 1, 2, 3].map(i => Math.round((i * Math.PI * s.tube) / 4)).join(', ')} mm.`)])] },
    ...(s.antenna ? [{ title: T('Antennas on the tube', 'Antennen auf dem Rohr'), text: [
      T(`Only on cardboard or glass fibre: carbon and metallic paint block the radio. Print antennas.svg at 100 %, put it around the tube, 350 mm above the bottom, and stick the four strips of copper foil below it. One antenna runs along the tube, one around it.`, `Nur auf Pappe oder GFK: Carbon und Metalliclack schirmen den Funk ab. antennas.svg in 100 % drucken, 350 mm über der Unterkante um das Rohr legen und danach die vier Kupferstreifen aufkleben. Eine Antenne läuft am Rohr entlang, eine um das Rohr herum.`),
      T('Lead a coax cable through each hole. Solder its core to one strip and its shield to the other. Plug both into the receiver.', 'Durch jedes Loch ein Koaxkabel führen. Die Seele an den einen Streifen löten, den Schirm an den anderen. Beide am Empfänger einstecken.'),
      T(`Measure with an antenna analyser and shorten both ends evenly until the match is best at ${s.antenna === '868' ? 868 : 2442} MHz (SWR below 2). Never switch on the radio without antennas. More in docs/antenna.md.`, `Mit einem Antennenanalysator messen und beide Enden gleichmäßig kürzen, bis die Anpassung bei ${s.antenna === '868' ? 868 : 2442} MHz am besten ist (SWR unter 2). Den Funk nie ohne Antennen einschalten. Mehr in docs/antenna.md.`)] }] : []),
    { title: T('Tail and motor mount', 'Heck und Motorhalterung'), text: [
      T(`Glue ${f('tail')} on the tube, level with the holes. The leg brackets point between the arms.`, `${f('tail')} auf das Rohr kleben. Die Beinhalter zeigen zwischen die Ausleger.`),
      T(`Glue ${f('motor-ring-low')} and ${f('motor-ring-high')} on ${f('motor-tube')}, slide it in and screw it down. Screw the aluminium disc on ${f('shield-ring')} and mount it above.`, `${f('motor-ring-low')} und ${f('motor-ring-high')} auf ${f('motor-tube')} kleben, einschieben und verschrauben. Die Aluscheibe auf ${f('shield-ring')} schrauben und darüber einbauen.`)] },
    { title: T('Arms', 'Ausleger'), text: [
      T(`Screw the motor controller below ${f('arm-hub')} with four spacers and slide both into the tube. Put ${f('arm-ring')} on from outside. Push the four carbon arms through ring, tube and hub and secure them with M3 x 20.`, `Den Motorregler mit vier Abstandsbolzen unter ${f('arm-hub')} schrauben und beides einschieben. ${f('arm-ring')} von außen aufsetzen. Die vier Carbonausleger durch Ring, Rohr und Nabe schieben und mit M3 x 20 sichern.`),
      T(`Mount ${f('motor-plate')} and the motors. Do not mount propellers yet.`, `${f('motor-plate')} und Motoren montieren. Noch keine Propeller.`)] },
    { title: T('Battery and flight controller', 'Akku und Flugregler'), text: [T(`Screw in ${f('battery-tray')}, then ${f('controller-deck')} with the flight controller on four spacers. Its arrow has to point along the arm of motor 3.`, `${f('battery-tray')} einschrauben, dann ${f('controller-deck')} mit dem Flugregler auf vier Abstandsbolzen. Sein Pfeil zeigt entlang des Auslegers von Motor 3.`), T('Its top side points to the nose.', 'Seine Oberseite zeigt zur Spitze.')] },
    { title: T('Wiring', 'Verkabelung'), text: [
      T('Motors seen from above: 1 right, 2 left, 3 front, 4 back. 1 and 2 turn anticlockwise, 3 and 4 clockwise.', 'Motoren von oben gesehen: 1 rechts, 2 links, 3 vorn, 4 hinten. 1 und 2 drehen gegen den Uhrzeigersinn, 3 und 4 im Uhrzeigersinn.'),
      T('Flight controller and motor controller sit about 15 cm apart, the cable in the box is shorter. Extend it with 26 AWG wire. Compare the pin order of both boards first, it often differs.', 'Flugregler und Motorregler liegen etwa 15 cm auseinander, das beiliegende Kabel ist kürzer. Mit Kabel 26 AWG verlängern. Vorher die Belegung beider Platinen vergleichen, sie ist oft verschieden.'),
      T('Outputs 1 to 4: motor controller. Output 9: igniter, leave it open. Output 10: parachute servo.', 'Ausgang 1 bis 4: Motorregler. Ausgang 9: Zünder, bleibt frei. Ausgang 10: Servo für den Fallschirm.'),
      ...outputs.map((o, i) => T(`Output ${11 + i}: ${o.module.en}, ${o.output.en}.`, `Ausgang ${11 + i}: ${o.module.de}, ${o.output.de}.`)),
      ...(p.rocket.stages === 2 ? [T('Output 15: igniter of the second pair, leave it open. Check that your flight controller has this output.', 'Ausgang 15: Zünder des zweiten Paars, bleibt frei. Prüfe, ob dein Flugregler diesen Ausgang hat.')] : []),
      T('One serial port each for GPS, range sensor, ESP32, receiver and the payload boards. See docs/live-data.md for the ESP32.', 'Je ein serieller Anschluss für GPS, Abstandssensor, ESP32, Empfänger und die Nutzlastplatinen. Zum ESP32 siehe docs/live-data.md.')] },
    ...(sensors.length ? [{ title: T('Sensor board', 'Sensorplatine'), text: [
      T('Hold BOOT on the QT Py while you plug it into the computer. A drive called RPI-RP2 appears. Drag sensor-board-qtpy.uf2 onto it (sensor-board-pico.uf2 for a Raspberry Pi Pico). That is all, there is nothing to program.', 'BOOT auf dem QT Py gedrückt halten und ihn an den Rechner stecken. Ein Laufwerk namens RPI-RP2 erscheint. sensor-board-qtpy.uf2 darauf ziehen (sensor-board-pico.uf2 für einen Raspberry Pi Pico). Das ist alles, programmieren musst du nichts.'),
      ...(sensors.some(x => !(x.driver in SOLDERED)) ? [T(`Connect these with the plug cables, one after the other, in any order: ${sensors.filter(x => !(x.driver in SOLDERED)).map(x => x.name).join(', ')}.`, `Diese mit den Steckkabeln verbinden, einen an den anderen, Reihenfolge egal: ${sensors.filter(x => !(x.driver in SOLDERED)).map(x => x.name).join(', ')}.`)] : []),
      ...sensors.filter(x => x.driver in SOLDERED).map(x => T(`Solder ${x.name} to the QT Py: ${SOLDERED[x.driver]}, VIN - 3V, GND - GND.`, `${x.name} an den QT Py löten: ${SOLDERED[x.driver]}, VIN - 3V, GND - GND.`)),
      T('Test it on the desk before you mount it: "hoplab sensors" shows all values over USB.', 'Vor dem Einbau am Schreibtisch testen: „hoplab sensors“ zeigt alle Werte über USB.'),
      T('To the payload port of the flight controller: TX to RX, RX to TX, GND to GND, 5V to 5V. This port needs SERIALn_PROTOCOL 28 (scripting) in ArduPilot.', 'An den Nutzlastanschluss des Flugreglers: TX an RX, RX an TX, GND an GND, 5V an 5V. Der Anschluss braucht in ArduPilot SERIALn_PROTOCOL 28 (Scripting).')] }] : []),
    { title: T('Parachute', 'Fallschirm'), text: [
      T(`Screw the servo on ${f('servo-deck')} and mount it. Then spring, ${f('piston')} and the folded parachute.`, `Servo auf ${f('servo-deck')} schrauben und einbauen. Darauf Feder, ${f('piston')} und der gefaltete Fallschirm.`),
      T(`Tie the cord to ${f('bay-floor')}, lead it down past the parachute and hook it on the servo. When the servo turns, the spring pushes everything out. Tie body, bay and parachute together with the shock cord. Test it 20 times on the ground.`, `Die Schnur an ${f('bay-floor')} knoten, am Fallschirm vorbei nach unten führen und am Servo einhängen. Dreht das Servo, wirft die Feder alles aus. Rumpf, Fach und Fallschirm mit der Fangleine verbinden. 20 Mal am Boden testen.`)] },
    { title: T('Payload and nose', 'Nutzlast und Spitze'), text: [
      ...(has('module-plate') ? [T('Stack the modules on three threaded rods, with a plate below each and the spacers in between, in the order shown in Build.', 'Die Module auf drei Gewindestangen stapeln, unter jedem eine Platte, dazwischen die Abstandshalter, in der Reihenfolge aus Bauen.')] : []),
      ...(has('camera-ring') ? [T(`Glue the mirror into ${f('mirror-hood')} and the clear sheet into ${f('camera-hood')}, then both hoods over the openings of ${f('camera-ring')}. Put the cameras back to back into ${f('camera-tray')}, lenses outwards, and set it into the ring. Check both pictures before you go on. The one from the mirror is reversed, flip it on the computer.`, `Den Spiegel in ${f('mirror-hood')} und die klare Scheibe in ${f('camera-hood')} kleben, dann beide Hauben über die Öffnungen von ${f('camera-ring')}. Die Kameras Rücken an Rücken in ${f('camera-tray')} stellen, Linsen nach außen, und in den Ring setzen. Beide Bilder prüfen, bevor es weitergeht. Das Bild aus dem Spiegel ist seitenverkehrt, am Rechner spiegeln.`), T('Screw the ring between bay and nose.', 'Den Ring zwischen Fach und Spitze schrauben.')] : []),
      ...(has('bay-frame') ? [T(`Cut the clear film, roll it up and put it into ${f('bay-frame')} from above. It springs outwards against the struts. Turn it until the gap is behind a strut. Floor and nose hold it, no glue is needed.`, `Die klare Folie zuschneiden, einrollen und von oben in ${f('bay-frame')} stecken. Sie drückt von selbst nach außen an die Streben. So drehen, dass der Spalt hinter einer Strebe liegt. Boden und Spitze halten sie, Kleber ist nicht nötig.`)] : []),
      T(`Screw ${f(has('bay-frame') ? 'bay-frame' : 'bay')} on the floor. Press the GPS into ${f('gps-plate')} and screw nose, bay and plate together.`, `${f(has('bay-frame') ? 'bay-frame' : 'bay')} auf den Boden schrauben. GPS in ${f('gps-plate')} drücken und Spitze, Fach und Platte zusammenschrauben.`)] },
    { title: T('Legs', 'Beine'), text: [
      T(`Glue a ${f('strut-end')} on each open end of the struts. ${has('damper') ? `Glue the upper struts into ${f('damper')} and ${f('damper-piston')}, with ${f('damper-spacer')} and a spring in between and ${f('damper-cap')} at the end.` : ''}`, `Auf jedes offene Strebenende ein ${f('strut-end')} kleben. ${has('damper') ? `Die oberen Streben in ${f('damper')} und ${f('damper-piston')} kleben, dazwischen ${f('damper-spacer')} und die Feder, am Ende ${f('damper-cap')}.` : ''}`),
      T(`Screw struts and feet together and clamp ${f('sensor-holder')} on a lower strut, 100 mm above the ground.`, `Streben und Füße verschrauben und ${f('sensor-holder')} an eine untere Strebe klemmen, 100 mm über dem Boden.`)] },
    { title: T('Weigh and compare', 'Wiegen und vergleichen'), text: [T('Weigh the finished rocket and find the point where it balances. Compare both with Build. Enter the weighed mass of the modules there and run Check again.', 'Die fertige Rakete wiegen und den Punkt suchen, an dem sie im Gleichgewicht liegt. Beides mit Bauen vergleichen. Dort die gewogene Masse der Module eintragen und Prüfen noch einmal laufen lassen.')] },
    { title: T('Test step by step', 'Schritt für Schritt testen'), text: [
      T('Without propellers: check motor directions, sensors, parachute and the stop switch. Then with propellers on a test bench, then hovering on a tether.', 'Ohne Propeller: Drehrichtungen, Sensoren, Fallschirm und Notstopp prüfen. Dann mit Propellern auf dem Prüfstand, dann schweben an der Leine.'),
      T('Do not connect an igniter. HopLab does not allow launches with a solid motor on real hardware yet.', 'Keinen Zünder anschließen. HopLab erlaubt Starts mit Feststoffmotor auf echter Hardware noch nicht.')] },
  ]
}

/** Drill template to wrap around the tube, 1:1. The bottom edge is the bottom of the tube. */
const FOIL = { 868: { along: 167, around: 171, name: '868 MHz' }, 2440: { along: 58, around: 58, name: '2.4 GHz' } } // computed length plus 5 % for trimming, see tools/antenna
/** Two foil antennas to wrap around the tube, 1:1. The bottom edge is 350 mm above the bottom of the tube. */
export function antennas(s: Settings) {
  const f = FOIL[s.antenna ?? '868'], W = Math.PI * s.tube, H = 200, y = H - 100, x1 = W / 8 - 6, x2 = x1 + W / 2, o: string[] = []
  const bar = (x: number, y0: number, w: number, h: number) => o.push(`<rect x="${x.toFixed(2)}" y="${y0.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" fill="#d98b4a"/>`)
  const text = (x: number, y0: number, t: string) => o.push(`<text x="${x.toFixed(2)}" y="${y0.toFixed(2)}" font-size="3">${t}</text>`)
  o.push(`<rect x="0" y="0" width="${W.toFixed(2)}" height="${H}" fill="none" stroke="#000" stroke-width=".25"/>`)
  bar(x1 - 3, y - f.along / 2, 6, f.along / 2 - 1); bar(x1 - 3, y + 1, 6, f.along / 2 - 1)
  bar(x2 - f.around / 2, y - 3, f.around / 2 - 1, 6); bar(x2 + 1, y - 3, f.around / 2 - 1, 6)
  for (const x of [x1, x2]) o.push(`<circle cx="${x.toFixed(2)}" cy="${y + (x === x2 ? 6 : 0)}" r="1.5" fill="#fff" stroke="#000" stroke-width=".25"/>`)
  text(x1 + 6, y - 20, `along, ${f.along} mm`); text(x2 - 20, y - 6, `around, ${f.around} mm`); text(x2 - 20, y + 14, 'circles: 3 mm hole for the coax cable')
  text(4, 6, `HopLab antennas ${f.name}, print at 100 %. Width = circumference.`); text(4, H - 3, 'This edge: 350 mm above the bottom of the tube.')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${(W + 12).toFixed(2)}mm" height="${H + 12}mm" viewBox="-6 -6 ${(W + 12).toFixed(2)} ${H + 12}" font-family="sans-serif">${o.join('')}</svg>`
}

export function template(s: Settings, drill: Hole[]) {
  const W = Math.PI * s.tube, H = 540, x = (a: number) => ((((a % 360) + 360) % 360) / 360) * W, y = (z: number) => 690 - z, o: string[] = []
  const text = (px: number, py: number, t: string, size = 3) => o.push(`<text x="${px.toFixed(2)}" y="${py.toFixed(2)}" font-size="${size}">${t}</text>`)
  o.push(`<rect x="0" y="0" width="${W.toFixed(2)}" height="${H}"/>`)
  for (const d of drill) {
    for (const a of d.angles) { const cx = x(a), cy = y(d.z); o.push(`<circle cx="${cx.toFixed(2)}" cy="${cy}" r="${d.size / 2}"/><path d="M${(cx - 4).toFixed(2)} ${cy}h8M${cx.toFixed(2)} ${cy - 4}v8"/>`) }
    text(x(d.angles[0]) + 5, y(d.z) - 1, `${d.what.en}, ${d.size} mm`)
  }
  for (const a of [0, 90, 180, 270]) for (const off of a ? [0] : [0, W]) o.push(`<rect x="${(x(a) + off - 5.3).toFixed(2)}" y="${y(331) - 5.3}" width="10.6" height="10.6"/>`)
  text(x(90) + 7, y(331) + 1, 'arms, cut out')
  o.push(`<rect x="${(x(195) - 20).toFixed(2)}" y="${y(465)}" width="40" height="80"/>`); text(x(195) - 16, y(425), 'battery door')
  text(4, H - 3, 'HopLab drill template, print at 100 %. This edge: bottom of the tube. Width = circumference.')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${(W + 12).toFixed(2)}mm" height="${H + 12}mm" viewBox="-6 -6 ${(W + 12).toFixed(2)} ${H + 12}" font-family="sans-serif"><g fill="none" stroke="#000" stroke-width=".25">${o.filter(t => !t.startsWith('<text')).join('')}</g>${o.filter(t => t.startsWith('<text')).join('')}</svg>`
}

const cell = (v: string) => (/[",;\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v)
export const csv = (items: Item[], have: Set<string>, L: (t: Text) => string) =>
  '\ufeff' + [['group', 'item', 'number', 'unit price', 'currency', 'have', 'link', 'note'], ...items.map(i => [L(GROUPS[i.group]), L(i.name), String(i.count), i.price ? i.price.amount.toFixed(2) : '', i.price?.currency ?? '', have.has(i.id) ? 'x' : '', i.url ?? '', i.note ? L(i.note) : ''])].map(r => r.map(cell).join(',')).join('\r\n') + '\r\n'
