// SPDX-License-Identifier: GPL-3.0-or-later
// Shopping list, drill template and what the building guide needs, derived from the project and its printed parts.
import { CARRIED } from './carrier'
import type { HopPart, Project, RocketConfig, Text } from '../api'
import type { Kit } from '../project'
import type { Rocket, Rod, Settings } from './cad'
import type { Design, Part } from './workshop'
import { guide, type Guide } from './assembly'
import { metres, plugPins, hasFlaps, outputsLeft, type Output, type Payload } from './wiring'
import { film, FILM, offsets, SENSOR, tubeScrew } from './cad'

export type Item = { id: string; group: Group; name: Text; count: number; note?: Text; price?: { amount: number; currency: string }; url?: string }
/** Opening for the battery: height above ground and width, straight across */
export type Door = { from: number; to: number; width: number }
export type Hole = { z: number; angles: number[]; size: number; what: Text }
export type Group = 'drive' | 'electronics' | 'body' | 'payload' | 'small' | 'launch' | 'tools'
export const GROUPS: Record<Group, Text> = {
  drive: { de: 'Antrieb', en: 'Propulsion' }, electronics: { de: 'Elektronik', en: 'Electronics' }, body: { de: 'Rumpf und Beine', en: 'Body and legs' }, payload: { de: 'Nutzlast', en: 'Payload' },
  small: { de: 'Kleinteile', en: 'Small parts' }, launch: { de: 'Erst für Flüge mit Feststoffmotor', en: 'Only for flights with a solid motor' }, tools: { de: 'Werkzeug und Sicherheit', en: 'Tools and safety' },
}

export function rocketOf(p: Project, kit: Kit, modules: HopPart[]): Rocket | null {
  if (p.rocket.engine) return null // nothing of it can be printed yet
  const m = kit.motor?.motor, b = kit.battery, d = kit.drive?.drive, l = kit.legs?.legs
  if (!m || !b?.battery || !d || !l) return null
  // Of the kilometre rocket only the bay with its hatch is designed. It depends on nothing else
  if (p.rocket.airframe) return { hatch: true, motor: { diameter: 0, length: 0 }, offsets: [], battery: { height: 0, width: 0, depth: 0 }, propeller: 0, fins: true, legs: { radius: 0, clearance: 0, damping: 0 }, modules: [] }
  const stack = modules.filter(x => x.height > 0 && !x.model && x.category !== 'satellite'), carried = stack.findIndex(x => CARRIED.includes(x.id))
  return {
    motor: { diameter: m.diameter, length: m.length }, offsets: offsets(p.rocket.count, m.diameter, p.rocket.stages), battery: { height: b.height, width: b.battery.width, depth: b.battery.depth }, propeller: d.diameter, fins: p.rocket.fins, largeFins: !!p.rocket.largeFins, finFlaps: hasFlaps(p.rocket), tallBay: !!p.rocket.tallBay, clearBay: !!p.rocket.clearBay, camera: kit.camera?.camera,
    legs: { radius: l.radius, clearance: l.clearance, damping: l.damping }, modules: stack.map(x => x.height), ...(carried < 0 ? {} : { carried }),
  }
}

const FPV = 'https://www.fpv24.com/de/', KLIMA = 'https://www.raketenmodellbau-klima.de/Raketenmodellbau/Zubehoer/'
const eur = (amount: number) => ({ amount, currency: 'EUR' })
const T = (en: string, de: string): Text => ({ en, de })

/** Between the flight controller and the solid motor, see docs/ignition.md */
export const ignitionItems = (): Item[] => [
  { id: 'igniter', group: 'launch', count: 1, name: T('Electric igniters, 6 pieces', 'Elektrische Zünder, 6 Stück'), price: eur(5.9), url: KLIMA + 'Anzuendmittel.htm?a=catalog&p=76' },
  { id: 'launch-box', group: 'launch', count: 1, name: T('Launch box with safety plug, Klima 7511', 'Zündgerät mit Sicherheitsstecker, Klima 7511'), price: eur(19.9), url: KLIMA + 'Startzubehoer/Zuendgeraet-f-pyrotechn-E-Zuender-Klima-.htm?a=article&ProdNr=7511&p=80', note: T('Comes with 5 m of cable. Larger motors need more distance: follow the rules of your launch site.', 'Hat 5 m Kabel. Größere Motoren brauchen mehr Abstand: Es gelten die Regeln deines Startplatzes.') },
  { id: 'relay-switch', group: 'launch', count: 1, name: T('Relay switch for servo signals, Pololu 2804', 'Relaisschalter für Servosignale, Pololu 2804'), price: { amount: 19.95, currency: 'USD' }, url: 'https://www.pololu.com/product/2804', note: T('Closes the igniter circuit when the flight controller says so. Its contact is separated from the electronics. Do not connect an igniter output to S9 without it.', 'Schließt den Zündkreis, wenn der Flugregler es sagt. Sein Kontakt ist von der Elektronik getrennt. Nie einen Zünder direkt an S9 anschließen.') },
  { id: 'safety-plug', group: 'launch', count: 2, name: T('Pair of XT30 plugs', 'Paar XT30-Stecker'), note: T('One as safety plug: join both contacts of the loose half, tie a red ribbon to it. One as pull-off plug of the cable, filed until it comes apart easily.', 'Einer als Sicherungsstecker: beide Kontakte der losen Hälfte verbinden, rotes Band daran. Einer als Abreißstecker am Kabel, so weit nachgefeilt, dass er sich leicht löst.') },
]

export function shopping(p: Project, kit: Kit, modules: { part: HopPart; name: string }[], s: Settings, printed: Part[], rods: Rod[], grams?: number): Item[] {
  const out: Item[] = [], add = (id: string, group: Group, count: number, name: Text, o: Partial<Item> = {}) => out.push({ id, group, count, name, ...o })
  const part = (group: Group, x: HopPart | undefined, count: number, o: Partial<Item> = {}) => { if (x) add(x.id, group, count, x.name, { price: x.price, url: x.source, ...o }) }
  const inch = ((kit.drive?.drive?.diameter ?? 129) / 25.4).toFixed(1), standard = kit.drive?.id === 'drive-2207-5in', mm = Math.round

  const wires = payloadOf(kit, modules, p.rocket), pins = Math.max(5, Math.ceil(plugPins(wires).length / 2)), thin = metres(wires, 26)
  part('drive', kit.drive, 4, { note: T('Motors only, the propellers are listed below.', 'Nur die Motoren, die Propeller stehen darunter.') })
  add('propellers', 'drive', 2, T(`Set of propellers ${inch} inch, 2 left and 2 right`, `Satz Propeller ${inch} Zoll, 2 links und 2 rechts`), { note: T('One set to fly, one spare.', 'Ein Satz zum Fliegen, einer als Ersatz.'), ...(standard && { price: eur(2.99), url: FPV + 'gemfan/gemfan-freestyle-4s-propeller-3-blatt-midnight-gray-51-zoll' }) })
  part('drive', kit.battery, 1)
  add('esc', 'drive', 1, T('Motor controller 4-in-1, 55 A, GEPRC Taker E55', 'Motorregler 4-in-1, 55 A, GEPRC Taker E55'), { price: eur(56.9), url: FPV + 'geprc/geprc-taker-e55-96k-bl32-4in1-55a-36s-esc' })

  add('fc', 'electronics', 1, T('Flight controller H743, OddityRC', 'Flugregler H743, OddityRC'), { price: eur(104.9), url: FPV + 'oddityrc/oddityrc-h743-fc-flight-controller', note: T('Runs ArduPilot as MatekH743. The wiring plan is drawn for this board. Another one needs five free serial ports and at least 10 outputs.', 'Läuft mit ArduPilot als MatekH743. Der Verkabelungsplan ist für diese Platine gezeichnet. Eine andere braucht fünf freie serielle Anschlüsse und mindestens 10 Ausgänge.') })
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
  add('flight-card', 'electronics', 1, T('Memory card for the flight controller, microSD, up to 32 GB', 'Speicherkarte für den Flugregler, microSD, bis 32 GB'), { note: T('Holds the flight program and the recording of every flight. Formatted as FAT32.', 'Auf ihr liegen das Flugprogramm und die Aufzeichnung jedes Flugs. Als FAT32 formatiert.') })

  if (hasFlaps(p.rocket)) {
    add('flap-servo', 'electronics', 4, T('Micro servo with metal gear, 23 x 12.2 x 29 mm, 13 g (size of an MG90S)', 'Mikroservo mit Metallgetriebe, 23 x 12,2 x 29 mm, 13 g (Größe eines MG90S)'), { note: T('Move the flaps on the tail fins. All four of the same kind. Longer arms and screws come in their bags.', 'Bewegen die Klappen an den Heckflossen. Alle vier vom selben Typ. Hebel und Schrauben liegen in der Tüte.') })
    add('flap-bec', 'electronics', 1, T('Voltage regulator (BEC) 5 V, 3 A, for 3 to 6 cells', 'Spannungsregler (BEC) 5 V, 3 A, für 3 bis 6 Zellen'), { note: T('Feeds only the four flap servos. A jammed servo draws so much current that the flight controller could switch off if they shared a supply.', 'Versorgt nur die vier Klappenservos. Ein klemmendes Servo zieht so viel Strom, dass der Flugregler ausfallen könnte, wenn beide an derselben Versorgung hängen.') })
    add('hinge-wire', 'body', 4, T('Steel wire 2 mm, 61 mm long', 'Stahldraht 2 mm, 61 mm lang'), { note: T('Hinges of the flaps.', 'Scharniere der Klappen.') })
    add('push-rod', 'body', 4, T('Spring steel wire 1.2 mm, 120 mm long', 'Federstahldraht 1,2 mm, 120 mm lang'), { note: T('From servo to flap, both ends bent by 90 degrees.', 'Vom Servo zur Klappe, beide Enden um 90 Grad gebogen.') })
  }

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
  const long = tubeScrew(s) === 'm3x10'
  if (long) add('m3x10', 'small', decks * 3, T('Screw M3 x 10', 'Schraube M3 x 10'), { note: T('Through the wall of the tube into the decks. This tube is thick, 8 mm would hold too little.', 'Durch die Rohrwand in die Platten. Dieses Rohr ist dick, 8 mm würden zu wenig fassen.') })
  add('m3x8', 'small', (long ? 0 : decks * 3) + 12 + 16 + 2 + 12 + (kit.camera ? 3 : 0), T('Screw M3 x 8', 'Schraube M3 x 8'), { note: T('Decks, spacers, bay, nose, propeller motors. Motors below size 2203 usually take M2.', 'Platten, Abstandsbolzen, Fach, Spitze, Propellermotoren. Motoren unter Größe 2203 brauchen meist M2.') })
  add('m3x20', 'small', 8, T('Screw M3 x 20 with lock nut', 'Schraube M3 x 20 mit Stoppmutter'), { note: T('One through each arm beside the body, one through each motor plate.', 'Je eine durch jeden Ausleger neben dem Rumpf und durch jede Motorplatte.') })
  const housed = printed.some(x => x.id === 'sensor-housing')
  if (housed) add('m2x8', 'small', 4, T('Screw M2 x 8', 'Schraube M2 x 8'), { note: T('Range sensor in its housing. They cut their own thread.', 'Abstandssensor in seinem Gehäuse. Sie schneiden ihr Gewinde selbst.') })
  add('m3x18', 'small', housed ? 12 : 13, housed ? T('Screw M3 x 18, eight lock nuts', 'Schraube M3 x 18, acht Stoppmuttern') : T('Screw M3 x 18, nine lock nuts', 'Schraube M3 x 18, neun Stoppmuttern'), { note: housed ? T('Struts at the body, and four without nut for the flight controller on its rubber sleeves.', 'Streben am Rumpf, und vier ohne Mutter für den Flugregler auf seinen Gummihülsen.') : T('Struts at the body, range sensor, and four without nut for the flight controller on its rubber sleeves.', 'Streben am Rumpf, Abstandssensor, und vier ohne Mutter für den Flugregler auf seinen Gummihülsen.') })
  add('m3x30', 'small', 4, T('Screw M3 x 30 with lock nut', 'Schraube M3 x 30 mit Stoppmutter'), { note: T('Struts at the feet.', 'Streben an den Füßen.') })
  add('m3-spacer', 'small', 8, T('Spacer M3 x 20, nylon', 'Abstandsbolzen M3 x 20, Nylon'), { note: T('Flight controller and motor controller.', 'Flugregler und Motorregler.') })
  if (printed.some(x => x.id === 'module-plate' || x.id === 'sensor-carrier')) add('m3-rod', 'small', 3, T('Threaded rod M3, 82 mm, nylon, with nuts', 'Gewindestange M3, 82 mm, Nylon, mit Muttern'), { note: T('Holds the payload stack.', 'Hält den Nutzlaststapel.') })
  add('cord', 'small', 1, T('Thin cord 1 m and shock cord 2 m', 'Dünne Schnur 1 m und Fangleine 2 m'), { note: T('Release of the parachute, and to tie nose, bay and body together.', 'Für die Auslösung, und um Spitze, Fach und Rumpf zusammenzuhalten.') })
  add('rubber', 'small', 4, T('Rubber disc, 30 mm', 'Gummischeibe, 30 mm'))
  add('capacitor', 'small', 1, T('Capacitor 1000 µF, 35 V, low ESR', 'Kondensator 1000 µF, 35 V, Low ESR'), { note: T('Solder it to the battery pads of the motor controller, mind the polarity. It absorbs voltage peaks.', 'An die Akkuanschlüsse des Motorreglers löten, auf die Polung achten. Er fängt Spannungsspitzen ab.') })
  add('cables', 'small', 1, T(`XT60 plug with 0.5 m of 12 AWG silicone wire, red and black, ${thin} m of 26 AWG silicone wire, heat-shrink tube, 30 cable ties 2.5 mm wide, battery strap 15 mm`, `XT60-Stecker mit 0,5 m Silikonkabel 12 AWG, rot und schwarz, ${String(thin).replace('.', ',')} m Silikonkabel 26 AWG, Schrumpfschlauch, 30 Kabelbinder mit 2,5 mm Breite, Klettband 15 mm`))
  add('motor-wire', 'small', 1, T('Silicone wire 20 AWG, 2.5 m', 'Silikonkabel 20 AWG, 2,5 m'), { note: T('From the motor controller through the arms to the motors: 12 pieces of 170 mm.', 'Vom Motorregler durch die Ausleger zu den Motoren: 12 Stücke mit 170 mm.') })
  add('loose-plug', 'small', 1, T(`Pin header and socket, 2 x ${pins} pins, 2.54 mm`, `Stiftleiste und Buchse, 2 x ${pins} Pole, 2,54 mm`), { note: T('Plug between body and payload bay. It comes apart when the parachute opens.', 'Stecker zwischen Rumpf und Nutzlastfach. Er trennt sich, wenn der Fallschirm auslöst.') })
  add('epoxy', 'small', 1, T('Epoxy glue', 'Epoxidkleber'))
  add('cleaner', 'small', 1, T('Isopropyl alcohol, a little acetone, lint-free cloths', 'Isopropanol, etwas Aceton, fusselfreie Tücher'))

  part('launch', kit.motor, p.rocket.count * (p.rocket.stages ?? 1), { note: T('Only versions without ejection charge, usually marked P. An ejection charge would destroy the rocket.', 'Nur Ausführungen ohne Ausstoßladung, meist mit P gekennzeichnet. Eine Ausstoßladung würde die Rakete zerstören.') })
  out.push(...ignitionItems())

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

/** What the payload needs from the flight controller */
export function payloadOf(kit: Kit, modules: { part: HopPart; name: string }[], rocket: RocketConfig): Payload {
  const same = (t: string): Text => ({ en: t, de: t }), sensors = modules.filter(m => m.part.driver).map(m => ({ name: m.name, driver: m.part.driver! }))
  // Outputs are numbered through the payload like in wiring.Compile, as many as this rocket has left. The cameras come last
  const xiao: Record<string, string> = kit.camera?.id === 'camera-xiao-sense' ? { video: 'D0', shutter: 'D1' } : {}
  const outputs: Output[] = modules.flatMap(m => m.part.outputs.map(o => ({ module: same(m.name), output: o.name })))
    .concat(kit.camera?.outputs.map(o => ({ module: T('Both cameras', 'Beide Kameras'), output: o.name, pin: xiao[o.id] })) ?? []).slice(0, outputsLeft(rocket))
  return { sensors, serial: modules.find(m => !m.part.driver && m.part.connection === 'serial')?.name, outputs, cameras: !!kit.camera, flaps: hasFlaps(rocket), sensor: hasFlaps(rocket) ? 0.1 : (SENSOR.z + (kit.legs?.legs?.clearance ?? 150) - 150) / 1000 }
}

/** Everything the building guide needs to know about this project */
export function guideOf(p: Project, kit: Kit, rocket: Rocket, s: Settings, d: Design, modules: { part: HopPart; name: string }[]): { guide: Guide; payload: Payload; twoPairs: boolean } {
  const same = (t: string): Text => ({ en: t, de: t }), sensors = modules.filter(m => m.part.driver).map(m => ({ name: m.name, driver: m.part.driver! })), twoPairs = p.rocket.stages === 2
  const plugged = sensors.filter(x => !(x.driver in SOLDERED)), names = plugged.map(x => x.name).join(', ')
  const soldered = [...(plugged.length ? [T(`Connect these with the plug cables, one after the other, in any order: ${names}.`, `Diese mit den Steckkabeln verbinden, einen an den anderen, Reihenfolge egal: ${names}.`)] : []),
    ...sensors.filter(x => x.driver in SOLDERED).map(x => T(`Solder ${x.name} to the QT Py: ${SOLDERED[x.driver]}, VIN - 3V, GND - GND.`, `${x.name} an den QT Py löten: ${SOLDERED[x.driver]}, VIN - 3V, GND - GND.`))]
  const payload = payloadOf(kit, modules, p.rocket)
  const stacked = modules.filter(m => m.part.height > 0 && !m.part.model && m.part.category !== 'satellite').map(m => same(m.name))
  return { payload, twoPairs, guide: guide({ rocket, settings: s, printed: d.parts, armRadius: d.armRadius, door: d.door, drill: d.drill, payload, modules: stacked, soldered, twoPairs, ownModels: modules.filter(m => m.part.model).map(m => same(m.name)) }) }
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

export function template(s: Settings, drill: Hole[], door: Door) {
  const W = Math.PI * s.tube, H = 540, x = (a: number) => ((((a % 360) + 360) % 360) / 360) * W, y = (z: number) => 690 - z, o: string[] = []
  const text = (px: number, py: number, t: string, size = 3) => o.push(`<text x="${px.toFixed(2)}" y="${py.toFixed(2)}" font-size="${size}">${t}</text>`)
  o.push(`<rect x="0" y="0" width="${W.toFixed(2)}" height="${H}"/>`)
  for (const d of drill) {
    for (const a of d.angles) { const cx = x(a), cy = y(d.z); o.push(`<circle cx="${cx.toFixed(2)}" cy="${cy}" r="${d.size / 2}"/><path d="M${(cx - 4).toFixed(2)} ${cy}h8M${cx.toFixed(2)} ${cy - 4}v8"/>`) }
    text(x(d.angles[0]) + 5, y(d.z) - 1, `${d.what.en}, ${d.size} mm`)
  }
  for (const a of [0, 90, 180, 270]) for (const off of a ? [0] : [0, W]) o.push(`<rect x="${(x(a) + off - 5.3).toFixed(2)}" y="${y(331) - 5.3}" width="10.6" height="10.6"/>`)
  text(x(90) + 7, y(331) + 1, 'arms, cut out')
  const arc = (Math.asin(door.width / s.tube) * s.tube) // the opening is as wide as the battery, measured along the tube
  o.push(`<rect x="${(x(195) - arc / 2).toFixed(2)}" y="${y(door.to).toFixed(2)}" width="${arc.toFixed(2)}" height="${(door.to - door.from).toFixed(2)}"/>`); text(x(195) - 16, y((door.from + door.to) / 2), 'battery door')
  text(4, H - 3, 'HopLab drill template, print at 100 %. This edge: bottom of the tube. Width = circumference.')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${(W + 12).toFixed(2)}mm" height="${H + 12}mm" viewBox="-6 -6 ${(W + 12).toFixed(2)} ${H + 12}" font-family="sans-serif"><g fill="none" stroke="#000" stroke-width=".25">${o.filter(t => !t.startsWith('<text')).join('')}</g>${o.filter(t => t.startsWith('<text')).join('')}</svg>`
}

const cell = (v: string) => (/[",;\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v)
export const csv = (items: Item[], have: Set<string>, L: (t: Text) => string) =>
  '\ufeff' + [['group', 'item', 'number', 'unit price', 'currency', 'have', 'link', 'note'], ...items.map(i => [L(GROUPS[i.group]), L(i.name), String(i.count), i.price ? i.price.amount.toFixed(2) : '', i.price?.currency ?? '', have.has(i.id) ? 'x' : '', i.url ?? '', i.note ? L(i.note) : ''])].map(r => r.map(cell).join(',')).join('\r\n') + '\r\n'
