// SPDX-License-Identifier: GPL-3.0-or-later
// Builds the project website into site/dist: node site/build.mjs. SITE_URL is the public address, REPO_URL the repository.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const here = new URL('.', import.meta.url), at = p => new URL(p, here)
const SITE = (process.env.SITE_URL || 'https://hoplab.space').replace(/\/$/, ''), REPO = process.env.REPO_URL || 'https://github.com/JonathanHuettmann/hoplab'
const DOCS = REPO + '/blob/main/docs/', MAKER = { name: 'mainly.design GmbH', url: 'https://www.mainly.design', imprint: 'https://www.mainly.design/impressum' }
const UPDATED = '2026-12-25', BURNS = [[0, 2], [4.8, 6.3]] // s, the two motor pairs of the flight in flight.json
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
const TITLE = 'HopLab: open-source rocket that lands itself'
const ABOUT = 'Open-source model rocket for universities, labs and makers. Climbs on a solid motor, lands on four propellers. Free software, STL files and plans.'

/** An icon from icons.svg */
const icon = n => `<svg class="i" aria-hidden="true"><use href="#i-${n}"/></svg>`
/** A link that looks like a button: text on the left, icon on the right */
const button = (href, text, i, c = '') => `<a class="button ${c}" href="${href}"><span>${text}</span>${icon(i)}</a>`
const copy = (what, text, c = '') => `<button class="button ${c}" type="button" data-copy="${what}" hidden><span aria-live="polite">${text}</span>${icon('copy')}${icon('check')}</button>`
/** Rows of name and value, with an icon if there is a third entry */
const specs = rows => `<dl class="specs">${rows.map(([a, b, i]) => `<div><dt>${i ? icon(i) : ''}${a}</dt><dd>${b}</dd></div>`).join('')}</dl>`
const list = (items, i = 'check') => `<ul class="list ${i}">${items.map(t => `<li>${icon(i)}<span>${t}</span></li>`).join('')}</ul>`
const picture = (name, widths, w, h, alt, sizes, more = 'loading="lazy"') => `<img src="/${name}-${widths[1] ?? widths[0]}.webp" srcset="${widths.map(x => `/${name}-${x}.webp ${x}w`).join(', ')}" sizes="${sizes}" width="${w}" height="${h}" alt="${esc(alt)}" decoding="async" ${more}>`

// The curve: -1 to 34 s and 0 to 180 m, stretched to the size of its box
const { points } = JSON.parse(readFileSync(at('flight.json'))), W = 1000, H = 400, T0 = -1, T1 = 34, TOP = 180
const x = t => (t - T0) / (T1 - T0) * W, y = h => H - h / TOP * H
const line = p => p.map(([t, h], i) => `${i ? 'L' : 'M'}${x(t).toFixed(1)} ${y(h).toFixed(1)}`).join('')
const height = t => { const i = Math.max(1, points.findIndex(p => p[0] >= t)), [a, h] = points[i - 1], [b, k] = points[i]; return h + (k - h) * (t - a) / (b - a) }
const ticks = [50, 100, 150], burn = BURNS.map(([a, b]) => line([[a, height(a)], ...points.filter(p => p[0] > a && p[0] < b), [b, height(b)]])).join('')
const PHASES = [[0, '0 s', 'First pair', 'Propellers first, then two solid motors at once.', 'flame'], [4.8, '4.8 s', 'Second pair', 'Two more motors light at 68 m, still climbing.', 'zap'], [11, '11 s', 'Apogee', '155 m above the pad, still upright.', 'mountain'], [20, '20 s', 'Braking', 'Falling at 72 km/h. At 42 m the propellers catch it.', 'fan'], [31.1, '31 s', 'Touchdown', 'Four feet on the ground at 0.5 m/s.', 'arrow-down-to-line']]
const chart = `<div class="chart" role="img" aria-label="Height over time: the rocket climbs to 155 metres in 11 seconds on two pairs of solid motors, brakes from 42 metres on and stands on the ground after 31 seconds."><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><path class="grid" d="${ticks.map(h => `M0 ${y(h).toFixed(1)}H${W}`).join('')}"/><path class="air" d="${line(points)}"/><path class="fire" d="${burn}"/><path class="ground" d="M0 ${H}H${W}"/></svg>
${ticks.map(h => `<span class="tick" style="top:${(y(h) / H * 100).toFixed(2)}%">${h} m</span>`).join('')}${PHASES.map(([t]) => `<i style="left:${(x(t) / W * 100).toFixed(2)}%;top:${(y(height(t)) / H * 100).toFixed(2)}%"></i>`).join('')}</div>`

// Parts of the 3D view. The key and the height above ground (mm) say where the label points, see model/model.ts
const PRINT = ['cuboid', '3D-printed'], BUY = ['shopping-cart', 'From the shop'], OWN = ['pencil', 'Your own']
const PARTS = [
  ['nose', 884, 'up', 'Nose cone', PRINT, 'A hollow pointed arch, 32 g. The GPS antenna sits right below it.'],
  ['cameras', 807, 'low', 'Cameras', PRINT, 'A ring right behind the nose. One camera looks to the horizon, one through a mirror down along the body.'],
  ['bay', 742, 'down', 'Payload bay', PRINT, 'An amber tube with 85 mm of room for your experiment. It comes off with three screws.'],
  ['modules', 722, 'low', 'Your modules', OWN, 'Sensors or your own board, up to 100 g. Each one sits on a printed plate.'],
  ['chute', 605, 'down', 'Parachute', BUY, 'For emergencies. A spring pushes it out when a propeller fails. Piston and servo deck are printed.'],
  ['tube', 470, 'up', 'Body tube', BUY, '70 mm wide, 540 mm long, made of cardboard. If you find none, print it in three pieces.'],
  ['controller', 485, 'low', 'Flight controller', BUY, 'An H743 board. It runs ArduPilot and our landing program.'],
  ['battery', 415, 'down', 'Battery', BUY, 'LiPo, 4S 1500 mAh, on a printed tray.'],
  ['drive', 345, 'up', 'Propulsion ring', BUY, 'Four 2207 drone motors with 5.1 inch propellers on square carbon arms. Hub, ring and motor plates are printed.'],
  ['mount', 185, 'low', 'Motor mount', PRINT, 'Two rings and a tube hold the solid motor, a metal disc keeps the heat away. Print it in ASA, ABS or PC.'],
  ['motor', 182, 'up', 'Solid motor', BUY, '18 or 24 mm, ready-made from the hobby shop. A new one for every flight.'],
  ['tail', 185, 'down', 'Fins', PRINT, 'Four fins and the lower leg brackets in one piece, so everything lines up.'],
  ['legs', 160, 'up', 'Landing legs', BUY, 'Carbon rods with printed ends, feet and dampers. They stand 54 cm wide.'],
]

const css = readFileSync(at('style.css'), 'utf8'), js = readFileSync(at('site.js'), 'utf8'), PROMPT = readFileSync(at('install-prompt.txt'), 'utf8').trim(), ICONS = readFileSync(at('icons.svg'), 'utf8')
const tag = s => createHash('sha256').update(s).digest('hex').slice(0, 8), CSS = `style.${tag(css)}.css`, JS = `site.${tag(js)}.js`

// Films and posters are cached for a week, so a new version gets a new address
const media = html => html.replace(/"\/((?:flight|sim|demo|model)[\w-]*\.(?:mp4|webp|js|bin))"/g, (_, f) => `"/${f}?v=${tag(readFileSync(at('static/' + f)))}"`)

const shell = ({ path, title, about, head = '', body, c = '' }) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(about)}">
<link rel="canonical" href="${SITE}${path}">
<meta property="og:type" content="website"><meta property="og:site_name" content="HopLab"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(about)}"><meta property="og:url" content="${SITE}${path}">
<meta property="og:image" content="${SITE}/share.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="Rendering of the HopLab rocket lifting off on a solid motor"><meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#000000"><link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/icon-180.png">
<link rel="preload" href="/archivo.woff2" as="font" type="font/woff2" crossorigin>
<link rel="alternate" type="text/plain" href="/llms.txt" title="HopLab in short, for language models">
<link rel="stylesheet" href="/${CSS}">${head}
</head>
<body${c && ` class="${c}"`}>
<svg width="0" height="0" style="position:absolute" aria-hidden="true">${ICONS}</svg>
<a class="skip" href="#main">Skip to content</a>
<header class="top"><a href="/"><img src="/logo-on-dark.svg" alt="HopLab" width="140" height="32"></a><nav><a href="/#install">Install</a><a href="/#rocket">Rocket</a><a href="/#parts">3D model</a><a href="/#plans">Plans</a><a href="/#software">Software</a><a href="/#lab">Lab</a><a class="git" href="${REPO}">${icon('github')}GitHub</a></nav></header>
<main id="main">${body}</main>
<footer class="band"><p>HopLab is a project by <a href="${MAKER.url}">${MAKER.name}</a>.<br>Pictures and video of the rocket are computer renderings.</p><nav><a href="${REPO}">${icon('github')}GitHub</a><a href="${DOCS}part-format.md">Part format</a><a href="${REPO}/blob/main/CONTRIBUTING.md">Contribute</a><a href="${MAKER.imprint}">Imprint</a><a href="/privacy/">Privacy</a><a href="/third-party.txt">Third-party licences</a></nav></footer>
</body>
</html>
`

const data = { '@context': 'https://schema.org', '@graph': [
  { '@type': 'WebSite', '@id': SITE + '/#site', url: SITE + '/', name: 'HopLab', inLanguage: 'en', publisher: { '@type': 'Organization', name: MAKER.name, url: MAKER.url } },
  { '@type': 'SoftwareSourceCode', '@id': SITE + '/#code', name: 'HopLab', description: ABOUT, url: SITE + '/', codeRepository: REPO, programmingLanguage: ['Go', 'TypeScript'], license: 'https://www.gnu.org/licenses/gpl-3.0.html', image: SITE + '/share.jpg', isPartOf: { '@id': SITE + '/#site' } },
] }
const FAQ = [
  ['Can I buy a kit?', 'No. HopLab is non-profit and sells nothing. You print the parts and buy the rest from ordinary shops. The software writes the shopping list, the building guide and the wiring plan.'],
  ['Why propellers and not a second rocket motor?', 'A solid motor cannot be throttled. Propellers can be controlled until the feet touch the ground.'],
  ['How high does it fly?', 'About 30 m on one small motor, about 250 m on two stronger pairs that fire one after the other, with large tail fins, and close to 1 km with the larger kilometre rocket. All in simulation.'],
  ['Do I need a permit?', 'That depends on country, motor and place. Ask your aviation authority before a real flight. The simulator and the lab work without.'],
  ['Can we fly our own experiment?', 'Yes. The payload bay takes 100 g. A part is a short text file and, if you like, a 3D model.'],
  ['Can it carry a CanSat?', 'Yes, in simulation. The tall bay takes a can satellite of 66 by 115 mm and up to 350 g. It stays on board and lands with the rocket. The larger kilometre rocket lets it out near 1 km. A PocketQube is too wide for the tube.'],
  ['Can a rocket land on its engine alone?', 'We are looking into it. A simulated 5 kg rocket with a throttled, steerable hybrid engine lands from 50 m. The engine is a concept, nobody has built it.'],
  ['Which computer do I need?', 'Linux or macOS for everything. On Windows everything works except the simulator, it is not ready there yet.'],
]
data['@graph'].push(
  { '@type': 'SoftwareApplication', '@id': SITE + '/#app', name: 'HopLab', description: ABOUT, url: SITE + '/', applicationCategory: 'EducationalApplication', operatingSystem: 'Linux, macOS, Windows', isAccessibleForFree: true, offers: { '@type': 'Offer', price: 0, priceCurrency: 'EUR' }, downloadUrl: REPO + '/releases', softwareHelp: REPO + '/tree/main/docs', license: 'https://www.gnu.org/licenses/gpl-3.0.html', isPartOf: { '@id': SITE + '/#site' } },
  { '@type': 'FAQPage', '@id': SITE + '/#faq', mainEntity: FAQ.map(([name, text]) => ({ '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text } })) })
const half = '(max-width: 900px) 100vw, 60vw'
const RAW = REPO.replace('github.com', 'raw.githubusercontent.com') + '/main/'
const WAYS = [['agent', 'Your agent', 'zap', PROMPT, 'Copy prompt'], ['unix', 'Linux and macOS', 'terminal', `curl -fsSL ${RAW}install.sh | sh`, 'Copy command'], ['windows', 'Windows', 'monitor', `irm ${RAW}install.ps1 | iex`, 'Copy command']]
/** Films of the interface. The steps switch between films or jump within one. */
const film = (name, label, more = '') => `<video muted playsinline preload="none" width="1600" height="1000" poster="/demo-${name}.webp" data-wide="/demo-${name}.mp4" data-small="/demo-${name}-small.mp4" aria-label="${esc(label)}"${more}></video>`
const player = (steps, films) => `<div class="player"><ol class="steps">${steps.map(([i, n, text, f, at], k) => `<li><button type="button" data-film="${f}" data-at="${at ?? 0}" aria-pressed="${!k}">${icon(i)}<b>${n}</b><span>${text}</span><i></i></button></li>`).join('')}</ol><div class="screen">${films}<button class="hold" type="button" aria-label="Pause the film">${icon('pause')}${icon('play')}</button></div></div>`

const home = shell({ path: '/', title: TITLE, about: ABOUT, head: `
<link rel="preload" as="image" href="/hop-poster.webp">
<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script><script src="/${JS}" defer></script>`, body: `
<section class="hero"><video id="loop" poster="/hop-poster.webp" muted autoplay playsinline preload="auto" aria-label="Rendering: in a dark workshop the rocket rises calmly on its four propellers, loses control, clears the workbench and ends up on the floor. Only the desk lamp is still standing. It turns around and looks puzzled into the camera. Then, far too late, the solid motor ignites: the rocket shoots along the floor and out of the picture, and the lamp looks after it"><source src="/hop-tall.mp4" type="video/mp4" media="(max-width: 640px) and (orientation: portrait)"><source src="/hop-720.mp4" type="video/mp4" media="(max-width: 900px)"><source src="/hop-1080.mp4" type="video/mp4"></video>
<div class="say"><h1><b data-at=".4">HopLab</b> <span><b data-at="1.1">Open-source rocket</b> <b data-at="7.3">that lands itself</b></span></h1><p class="lead" data-at="1.9">Up on a solid motor. Down on four propellers. Open software, open hardware and open data for universities, labs and makers.</p>
<p class="go" data-at="2.4">${button('#install', 'Install HopLab', 'terminal')}${button(REPO, 'View on GitHub', 'github', 'plain')}${button('#flight', 'Watch a flight', 'play', 'plain')}</p><p class="stage" data-at="12.5">Motor first, then propellers. Fine, it is still learning the order. In simulation it lands, for real it has not flown yet. The video is a rendering.</p></div><button id="pause" type="button" aria-label="Pause the video">${icon('pause')}${icon('play')}</button></section>

<section class="band install" id="install"><div><h2>Let your agent install it</h2><p>Copy the prompt and paste it into Claude Code, Codex, Gemini CLI or any other agent that can run commands. It installs HopLab, checks it and opens it in your browser.</p><p>Free, for your user only, no account and no administrator rights.</p></div>
<div class="ways"><div class="tabs" role="tablist" aria-label="Ways to install">${WAYS.map(([id, n, i], k) => `<button type="button" role="tab" id="tab-${id}" aria-controls="way-${id}" aria-selected="${!k}"${k ? ' tabindex="-1"' : ''}>${icon(i)}${n}</button>`).join('')}</div>
${WAYS.map(([id, , , text, what], k) => `<div class="way" role="tabpanel" id="way-${id}" aria-labelledby="tab-${id}"${k ? ' hidden' : ''}><pre id="text-${id}" tabindex="0">${esc(text)}</pre>${copy('text-' + id, what)}</div>`).join('')}</div></section>

<section class="band duo" id="rocket"><div><h2>HopLab overview</h2><p>HopLab is a reusable model rocket and the laboratory that belongs to it. One commercial solid motor lifts it off the ground. Four electric propellers keep it upright, slow it down and set it on its legs, ready for the next battery and the next motor.</p>
${specs([['Height', '94 cm', 'ruler'], ['Lift-off mass', '1.09 kg', 'weight'], ['Payload', '100 g', 'package'], ['Peak height', '33 m*', 'mountain'], ['With two motor pairs', '256 m*', 'flame'], ['Top speed', '49 km/h*', 'gauge'], ['Touchdown', '0.5 m/s*', 'arrow-down-to-line']])}<p class="note">* Medians of simulated flights on one Klima D9-P, or two pairs of them, in wind up to 6 m/s. Thrust and drag are assumed until our test bench has run.</p></div>
${picture('rocket', [700, 1400], 1400, 1867, 'Rendering of the complete rocket on black: red nose cone, amber payload bay, white body, four propellers and four legs', '(max-width: 900px) 100vw, 50vw')}</section>

<section class="wide left">${picture('launch', [960, 1920, 2560], 2560, 1440, 'Rendering: the rocket lifts off on the flame of a small solid motor, above a salt flat at dusk', '100vw')}<div class="say"><h2>Up on fire</h2><p>A small solid motor from the hobby shop does the climb. The propellers spin up first and push along, so the rocket is steered from the first centimetre.</p>${specs([['Motors', '1 to 3, or 2 + 2 in series', 'flame'], ['Size', '18 or 24 mm', 'ruler'], ['Peak height, 2 + 2', '160 m, simulated', 'mountain']])}</div></section>

<section class="wide right">${picture('landing', [960, 1920, 2560], 2560, 1440, 'Rendering: the rocket just above the salt, held by its propellers, without a flame', '100vw')}<div class="say"><h2>Down on propellers</h2><p>No flame, no luck, no perfect timing. The propellers brake, hover and correct until all four feet stand. If one of them fails, a parachute opens.</p>${specs([['Simulated landings', '100 of 100', 'target'], ['Propeller failure', 'Parachute, 5.4 m/s', 'umbrella'], ['Landing control', 'On board', 'cpu']])}</div></section>

<section class="band" id="flight"><h2>155 metres up. Four feet down.</h2><p class="intro">One simulated flight on two pairs of solid motors, calculated with the original ArduPilot flight software.</p>
<figure class="sim"><video controls muted loop playsinline preload="none" width="1920" height="1080" poster="/sim-poster.webp" aria-label="The simulated flight in HopLab next to the computer rendering, divided by a moving line"><source src="/sim-720.mp4" type="video/mp4" media="(max-width: 900px)"><source src="/sim-1080.mp4" type="video/mp4"></video><figcaption>Left the flight in HopLab, right a computer rendering made from exactly this flight. Height and speed come from the simulation. The film shortens the 31 seconds to 22.</figcaption></figure>${chart}
<p class="key"><span class="fire">Solid motors</span><span class="air">Propellers only</span></p><ol class="phases">${PHASES.map(([, t, n, s, i]) => `<li>${icon(i)}<b>${t}</b><h3>${n}</h3><p>${s}</p></li>`).join('')}</ol></section>

<section class="band open" id="parts"><h2>Every part is open</h2><p class="intro">Take it apart. These are the real printed parts, exactly as HopLab writes them for your 3D printer. Everything else comes from ordinary shops.</p>
<div class="model" id="model" data-model="/model.bin" data-code="/model.js"><div class="stand">${picture('parts', [900, 1800, 2600], 2600, 731, 'Rendering of all parts of the rocket floating apart along one axis', '100vw')}</div>
<ol>${PARTS.map(([key, h, side, n, [i, how], text]) => `<li class="${side}" data-key="${key}" data-at="${h}"><button type="button" aria-pressed="false" data-how="${how}" data-icon="${i}" data-text="${esc(text)}">${icon(i)}<b>${n}</b></button></li>`).join('')}</ol></div>
<div class="bench"><button class="button" id="apart" type="button" hidden><span>Put it together</span>${icon('fold-horizontal')}${icon('unfold-horizontal')}</button><label hidden>${icon('box')}<input id="spread" type="range" min="0" max="100" value="0" aria-label="How far the parts are apart">${icon('layers')}</label><p id="about" role="status">${icon('rotate-3d')}<span>Drag to turn it. Click a part to see what it is.</span></p></div></section>

<section class="band line" id="plans"><h2>Print&nbsp;it. Build&nbsp;it. Wire&nbsp;it.</h2><p class="intro">HopLab turns your design into plans for the workshop. Choose other legs, motors or modules, and the files, the steps and the wires change with them.</p>
${player([['printer', '3D printing', '65 pieces, 391 g. One STL file per part, already turned the right way for the print bed. Measure your tube, and all parts follow.', 'print'], ['layers', 'Building guide', '33 steps in 3D. New parts are orange and move to their place, with the screws you need beside them.', 'guide'], ['plug', 'Wiring plan', 'Every wire from pad to pad, for boards you can buy. With a settings file for ArduPilot.', 'plan']], film('print', 'Recording of HopLab: printed parts one after the other in 3D, with size and weight') + film('guide', 'Recording: steps of the building guide, arms, motors, legs and propellers move to their place', ' hidden') + film('plan', 'Recording: the wiring plan from the flight controller to motors, sensors and battery', ' hidden'))}
<p class="note">Numbers for the standard rocket. This is a draft: checked for fit on the computer, but nobody has built it yet. Be the first, and tell us what does not fit.</p><p class="go">${button('/building-guide.pdf', 'Open the building guide (PDF)', 'book-open')}${button('/wiring-plan.svg', 'See the wiring plan', 'plug', 'plain')}${button(DOCS + 'build-plan.md', 'All about the plans', 'file-text', 'plain')}</p></section>

<section class="band duo flip"><div><h2>Payload bay</h2><p>Fly your own experiment. The bay behind the amber window takes sensors and your own boards. Two cameras have their own ring behind the nose, so they never take up your space. A small sensor board reads them all and sends the values to the rocket.</p>${specs([['Capacity', '100 g, 85 mm high', 'package'], ['Sensors in the library', '50', 'thermometer'], ['Cameras', 'Horizon and down, on every flight', 'camera'], ['Connection', 'Plug-in cable or serial', 'plug']])}<p class="go">${button(DOCS + 'part-format.md', 'Bring your own part', 'file-text', 'plain')}</p></div>${picture('bay', [700, 1400], 1400, 1050, 'Rendering of the payload bay: circuit board, camera and sensor behind an amber tube', half)}</section>
<section class="band duo sat" id="satellites"><div><h2>Room for your satellite</h2><p>Give your student satellite a rehearsal before its big flight. The tall bay takes a CanSat, lifts it off and brings it back, ready for the next test.</p><p>The larger kilometre rocket goes further. It lets the satellite out through a side hatch near the top, falls in a controlled way and lands on its propellers.</p>${specs([['Can satellite', '66 x 115 mm, up to 350 g', 'package'], ['Standard rocket', 'About 50 m, comes back on board', 'arrow-down-to-line'], ['Kilometre rocket', 'About 1 km, released at the top', 'mountain'], ['Status', 'Simulated, not flown yet', 'circle-dashed']])}<p class="go">${button(DOCS + 'satellites.md', 'What fits, and how', 'file-text', 'plain')}${button(DOCS + 'kilometre-rocket.md', 'The kilometre rocket', 'rocket', 'plain')}</p></div>${picture('satellite', [700, 1400], 1400, 1050, 'HopLab: view into the tall payload bay with a can satellite', half)}</section>
<section class="band duo"><div><h2>Propulsion ring</h2><p>Four brushless motors on short arms, the same kind that racing drones use. Easy to find, cheap to replace. They steer by speed alone, without any moving flaps.</p>${specs([['Motors', '4 x 2207, 2450 KV', 'zap'], ['Propellers', '5.1 inch, three blades', 'fan'], ['Thrust to weight', '4.1, estimated', 'gauge'], ['Battery', '4S 1500 mAh', 'battery-charging']])}</div>${picture('drive', [700, 1400], 1400, 788, 'Rendering of the propulsion ring with four motors and red three-blade propellers', half)}</section>
<section class="band duo flip"><div><h2>Landing legs</h2><p>Four carbon tripods with dampers and rubber feet. They stand wide, so the rocket stays up on uneven ground and in a crosswind.</p>${specs([['Tilt before it falls', '25 degrees', 'activity'], ['Mass', '130 g', 'weight'], ['Damping', 'One damper per leg', 'arrow-down-to-line']])}</div>${picture('legs', [700, 1400], 1400, 1050, 'Rendering of the landing legs with orange dampers and the solid motor between them', half)}</section>

<section class="band line" id="software"><h2>One program for the whole mission</h2><p class="intro">HopLab runs on your own computer and opens in the browser. No account, no cloud. Pick a step and watch it.</p>
${player([['box', 'Build', 'Start from a ready-made rocket or choose from more than 160 parts. Mass, balance and peak height update live.', 'build'], ['workflow', 'Wire', 'Connect flight events to your payload, with filters, variables and formulas. Then watch the data flow through a simulated flight: what started what, and why.', 'wire'], ['shield-check', 'Check', 'Fly test flights in wind and with failures before you cut the first tube.', 'check'], ['printer', 'Make', 'STL files, shopping list, a 3D building guide step by step and the wiring plan.', 'make'], ['rocket', 'Fly', 'Height, speed, battery and payload live, in a ground station with windows you arrange yourself.', 'fly']], film('build', 'Recording of HopLab: a rocket is put together in 3D') + film('wire', 'Recording: five photos are added at the top of the flight, then a trial flight shows how often every step ran', ' hidden') + film('check', 'Recording: 14 simulated test flights, all passed', ' hidden') + film('make', 'Recording: printed parts in 3D and the shopping list', ' hidden') + film('fly', 'Recording: a simulated flight from countdown to soft landing', ' hidden'))}
<p class="note">Recorded in the current development version. Waiting times are shortened, the flight is simulated and runs at double speed.</p></section>

<section class="band line" id="lab"><h2>Sensor lab</h2><p class="intro">Start on the desk, no rocket needed. A board for about 10 dollars and one sensor make a data logger for air quality, distance, acceleration, light, force and more.</p>
${player([['activity', 'Watch live', 'Every value gets its own curve, right in the browser.', 'measure', 0], ['circle-dot', 'Record', 'One click. It keeps running when you close the browser.', 'measure', 2.4], ['pencil', 'Mark', 'Write down what happens: window open, motor on.', 'measure', 6.2], ['search', 'Look closer', 'Drag across a curve to enlarge it. Export as a table, or as a ZIP with raw data.', 'measure', 11.2]], film('measure', 'Recording of HopLab: live curves of a simulated sensor board, a recording with a note, and an enlarged section'))}
<p class="note">The values in the film come from a simulated board. It also works with your own Arduino: one line of text per reading.</p><p class="go">${button(DOCS + 'measure.md', 'Read the guide', 'book-open')}${button(DOCS + 'sensor-board.md', 'Which sensors work', 'thermometer', 'plain')}</p></section>

<section class="band line" id="specs"><h2>Tech specs</h2><div class="sheet">
<div><h3>${icon('rocket')}Airframe</h3>${specs([['Height', '94 cm'], ['Diameter', '70 mm'], ['Lift-off mass', '1.09 kg with cameras and air sensor'], ['Structure', 'Tube and 3D-printed parts'], ['Recovery', 'Powered landing, emergency parachute']])}</div>
<div><h3>${icon('cpu')}Avionics</h3>${specs([['Flight controller', 'H743'], ['Flight software', 'ArduPilot 4.7 with our landing program'], ['Navigation', 'IMU, barometer, GPS, range sensor'], ['Live data', 'MAVLink over Wi-Fi, USB or radio'], ['Antenna', 'Copper foil on the body tube, calculated'], ['Payload program', 'Lua, written by HopLab']])}</div>
<div><h3>${icon('thermometer')}Sensor board</h3>${specs([['Board', 'Adafruit QT Py RP2040 or Raspberry Pi Pico'], ['Sensors', '50 types, plug and play for most'], ['Output', 'Plain text, 115200 baud'], ['Interval', '0.05 to 600 s']])}</div>
<div><h3>${icon('monitor')}Software</h3>${specs([['Systems', 'Linux and macOS, Windows without simulator'], ['Interface', 'Browser, English and German'], ['Team', 'One shared project in the local network'], ['Simulator', 'ArduPilot with our own flight model']])}</div></div></section>

<section class="band duo flip" id="research"><div><h2>Research: land on the engine</h2><p>What if the engine could throttle and steer? A 5 kg rocket without propellers hops to 50 m and sets itself down, in our simulation. The engine is a concept: nitrous oxide, solid fuel, one valve, a swinging nozzle. Help us find out whether it can be real.</p>${specs([['Thrust in flight', '23 to 70 N', 'flame'], ['Simulated landings', '118 of 120', 'target'], ['Built or fired', 'Nothing yet', 'circle-dashed']])}<p class="go">${button(REPO + '/tree/main/engines/hybrid-80n', 'Drawing and open questions', 'file-text')}${button(REPO + '/blob/main/ROADMAP.md', 'Roadmap', 'activity', 'plain')}</p><p class="note">Inspired by Colibri, the rocket hopper of the Swiss student team Gruyère Space Program. We are not connected with them.</p></div><a class="sheet-pic" href="${REPO}/blob/main/engines/hybrid-80n/drawings/concept.svg"><img src="/engine.svg" width="1680" height="1188" alt="Concept drawing of the hybrid engine: section, flow diagram and test vehicle" loading="lazy" decoding="async"></a></section>
<section class="band line"><h2>Current status</h2><p class="intro">Our goal: an open, scalable rocket that takes payloads high, lands by itself and flies again. Here is what works, and what does not yet.</p><div class="state"><div><h3>Works today</h3>${list(['100 of 100 simulated flights landed, in wind up to 6 m/s and with sensor errors', 'Build, wire, check and make, all in the browser', 'Live data through a real ESP32, sent by a simulated rocket', 'Installs with one command on Linux, macOS and Windows'])}</div><div><h3>Up next</h3>${list(['Measure real thrust on a test bench', 'Print and assemble the first airframe', 'Hover on a tether, then land without a solid motor', 'First launch. Until then the program blocks real launches'], 'circle-dashed')}</div></div></section>

<section class="band line"><h2>Open, down to the last screw</h2><p class="intro">Use it, change it, build it, sell it. If you pass on a changed version of the software or hardware, you share your changes under the same licence.</p><ul class="cards">${[['terminal', 'Software', 'GPL 3.0'], ['cuboid', 'Printed parts and plans', 'CERN-OHL-S 2.0'], ['book-open', 'Documentation', 'CC BY 4.0'], ['library', 'Parts library', 'CC0']].map(([i, a, b]) => `<li>${icon(i)}<h3>${a}</h3><p>${b}</p></li>`).join('')}</ul>
<div class="join"><div><h2>Build it with us</h2><p class="intro">Write a sensor driver, add a part, test HopLab on your computer or bring it into your course. There is a prompt for your agent here too: it sets up the code and finds a first task with you.</p></div><p class="go">${button(REPO + '/blob/main/CONTRIBUTING.md#start-with-your-agent', 'Start contributing', 'git-pull-request')}${button(REPO, 'View on GitHub', 'github', 'plain')}</p></div></section>

<section class="band line"><h2>Questions</h2><div class="faq">${FAQ.map(([q, a]) => `<details name="faq"><summary>${q}${icon('chevron-down')}</summary><p>${a}</p></details>`).join('')}</div></section>` })

const privacy = shell({ path: '/privacy/', title: 'Privacy | HopLab', about: 'How this website handles data: no cookies, no analytics, nothing from other providers.', c: 'plain', body: `<section class="band text"><h1>Privacy</h1>${['This website sets no cookies, uses no analytics and loads nothing from other providers.', 'When you open a page, the hosting provider Railway (Railway Corporation, USA) processes your IP address, the time and the address of the page to deliver it and to keep the service secure (Art. 6 (1) f GDPR).', 'Links lead to GitHub and to the website of mainly.design. Their own privacy policies apply there.', 'You have the right to access, correction, deletion, restriction and objection, and to complain to a data protection authority.', `Responsible: mainly.design GmbH, Heibach 2, 51789 Lindlar, Germany. Contact and further details are in the <a href="${MAKER.imprint}">imprint</a>.`].map(p => `<p>${p}</p>`).join('')}</section>` })

const out = (p, s) => { const u = at('dist/' + p); mkdirSync(new URL('.', u), { recursive: true }); writeFileSync(u, p.endsWith('.html') ? media(s) : s) }
rmSync(at('dist'), { recursive: true, force: true }); cpSync(at('static'), at('dist'), { recursive: true })
out(CSS, css); out(JS, js); out('index.html', home); out('privacy/index.html', privacy)
out('404.html', shell({ path: '/404', title: 'Page not found | HopLab', about: 'This page does not exist.', c: 'plain', head: '\n<meta name="robots" content="noindex">', body: '<section class="band text"><h1>Nothing landed here</h1><p><a href="/">Back to the start</a></p></section>' }))
out('llms.txt', readFileSync(at('llms.txt'), 'utf8'))
out('robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`)
out('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${['/', '/privacy/'].map(p => `<url><loc>${SITE}${p}</loc><lastmod>${UPDATED}</lastmod></url>`).join('\n')}\n</urlset>\n`)
// Source of the preview picture for social media, see README.md in this folder
if (process.argv.includes('--share')) out('share.html', `<!DOCTYPE html><meta charset="utf-8"><link rel="stylesheet" href="/${CSS}"><body class="share"><img class="pic" src="/launch-1920.webp" alt=""><div><img src="/logo-on-dark.svg" alt=""><h1>Open-source rocket that lands itself</h1></div></body>`)
console.log('site/dist for', SITE)
