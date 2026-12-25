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

/** Rows of name and value */
const specs = rows => `<dl class="specs">${rows.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl>`
const list = (items, c = '') => `<ul class="list ${c}">${items.map(i => `<li>${i}</li>`).join('')}</ul>`
const picture = (name, widths, w, h, alt, sizes, more = 'loading="lazy"') => `<img src="/${name}-${widths[1] ?? widths[0]}.webp" srcset="${widths.map(x => `/${name}-${x}.webp ${x}w`).join(', ')}" sizes="${sizes}" width="${w}" height="${h}" alt="${esc(alt)}" decoding="async" ${more}>`

// The curve: -1 to 34 s and 0 to 180 m, stretched to the size of its box
const { points } = JSON.parse(readFileSync(at('flight.json'))), W = 1000, H = 400, T0 = -1, T1 = 34, TOP = 180
const x = t => (t - T0) / (T1 - T0) * W, y = h => H - h / TOP * H
const line = p => p.map(([t, h], i) => `${i ? 'L' : 'M'}${x(t).toFixed(1)} ${y(h).toFixed(1)}`).join('')
const height = t => { const i = Math.max(1, points.findIndex(p => p[0] >= t)), [a, h] = points[i - 1], [b, k] = points[i]; return h + (k - h) * (t - a) / (b - a) }
const ticks = [50, 100, 150], burn = BURNS.map(([a, b]) => line([[a, height(a)], ...points.filter(p => p[0] > a && p[0] < b), [b, height(b)]])).join('')
const PHASES = [[0, '0 s', 'First pair', 'Propellers first, then two solid motors at once.'], [4.8, '4.8 s', 'Second pair', 'Two more motors light at 68 m, still climbing.'], [11, '11 s', 'Apogee', '155 m above the pad, still upright.'], [20, '20 s', 'Braking', 'Falling at 72 km/h. At 42 m the propellers catch it.'], [31.1, '31 s', 'Touchdown', 'Four feet on the ground at 0.5 m/s.']]
const chart = `<div class="chart" role="img" aria-label="Height over time: the rocket climbs to 155 metres in 11 seconds on two pairs of solid motors, brakes from 42 metres on and stands on the ground after 31 seconds."><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><path class="grid" d="${ticks.map(h => `M0 ${y(h).toFixed(1)}H${W}`).join('')}"/><path class="air" d="${line(points)}"/><path class="fire" d="${burn}"/><path class="ground" d="M0 ${H}H${W}"/></svg>
${ticks.map(h => `<span class="tick" style="top:${(y(h) / H * 100).toFixed(2)}%">${h} m</span>`).join('')}${PHASES.map(([t]) => `<i style="left:${(x(t) / W * 100).toFixed(2)}%;top:${(y(height(t)) / H * 100).toFixed(2)}%"></i>`).join('')}</div>`

// Labels of the exploded view: position in the picture, side, name, detail
const PARTS = [[.085, .37, 'up', 'Nose cone', '3D-printed'], [.2, .6, 'down', 'Payload bay', '100 g, 85 mm'], [.29, .4, 'up', 'Parachute', 'For emergencies'], [.45, .59, 'down', 'Body tube', '70 mm'], [.605, .57, 'down', 'Battery', '4S 1500 mAh'], [.657, .42, 'up', 'Flight controller', 'ArduPilot'], [.695, .62, 'down', 'Propulsion ring', '4 x 5.1 inch'], [.775, .43, 'up', 'Solid motor', '18 or 24 mm'], [.885, .3, 'up', 'Legs', 'With dampers']]

const css = readFileSync(at('style.css'), 'utf8'), js = readFileSync(at('site.js'), 'utf8'), PROMPT = readFileSync(at('install-prompt.txt'), 'utf8').trim()
const tag = s => createHash('sha256').update(s).digest('hex').slice(0, 8), CSS = `style.${tag(css)}.css`, JS = `site.${tag(js)}.js`

// Films and posters are cached for a week, so a new version gets a new address
const media = html => html.replace(/"\/((?:flight|sim)-[\w-]+\.(?:mp4|webp))"/g, (_, f) => `"/${f}?v=${tag(readFileSync(at('static/' + f)))}"`)

const shell = ({ path, title, about, head = '', body, c = '' }) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(about)}">
<link rel="canonical" href="${SITE}${path}">
<meta property="og:type" content="website"><meta property="og:site_name" content="HopLab"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(about)}"><meta property="og:url" content="${SITE}${path}">
<meta property="og:image" content="${SITE}/share.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="Rendering of the HopLab rocket lifting off from a salt flat"><meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#000000"><link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/icon-180.png">
<link rel="preload" href="/archivo.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/${CSS}">${head}
</head>
<body${c && ` class="${c}"`}>
<a class="skip" href="#main">Skip to content</a>
<header class="top"><a href="/"><img src="/logo-on-dark.svg" alt="HopLab" width="140" height="32"></a><nav><a href="/#rocket">Rocket</a><a href="/#software">Software</a><a href="/#lab">Lab</a><a href="/#specs">Tech specs</a><a href="/#install">Install</a><a class="git" href="${REPO}">GitHub</a></nav></header>
<main id="main">${body}</main>
<footer class="band"><p>HopLab is a project by <a href="${MAKER.url}">${MAKER.name}</a>.<br>Pictures and video of the rocket are computer renderings.</p><nav><a href="${REPO}">GitHub</a><a href="${DOCS}part-format.md">Part format</a><a href="${REPO}/blob/main/CONTRIBUTING.md">Contribute</a><a href="${MAKER.imprint}">Imprint</a><a href="/privacy/">Privacy</a></nav></footer>
</body>
</html>
`

const data = { '@context': 'https://schema.org', '@graph': [
  { '@type': 'WebSite', '@id': SITE + '/#site', url: SITE + '/', name: 'HopLab', inLanguage: 'en', publisher: { '@type': 'Organization', name: MAKER.name, url: MAKER.url } },
  { '@type': 'SoftwareSourceCode', '@id': SITE + '/#code', name: 'HopLab', description: ABOUT, url: SITE + '/', codeRepository: REPO, programmingLanguage: ['Go', 'TypeScript'], license: 'https://www.gnu.org/licenses/gpl-3.0.html', image: SITE + '/share.jpg', isPartOf: { '@id': SITE + '/#site' } },
] }
const FAQ = [
  ['Can I buy a kit?', 'No. HopLab is non-profit and sells nothing. You print the parts and buy the rest from ordinary shops. The software writes the shopping list.'],
  ['Why propellers and not a second rocket motor?', 'A solid motor cannot be throttled. Propellers can be controlled until the feet touch the ground.'],
  ['How high does it fly?', 'About 30 m on one small motor, about 160 m on two pairs that fire one after the other. Both in simulation.'],
  ['Do I need a permit?', 'That depends on country, motor and place. Ask your aviation authority before a real flight. The simulator and the lab work without.'],
  ['Can we fly our own experiment?', 'Yes. The payload bay takes 100 g. A part is a short text file and, if you like, a 3D model.'],
  ['Which computer do I need?', 'Linux or macOS for everything. On Windows, HopLab builds but has no simulator yet.'],
]
const half = '(max-width: 900px) 100vw, 60vw'

const home = shell({ path: '/', title: TITLE, about: ABOUT, head: `
<link rel="preload" as="image" href="/flight-poster.webp">
<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script><script src="/${JS}" defer></script>`, body: `
<section class="hero"><video id="loop" poster="/flight-poster.webp" muted autoplay loop playsinline preload="metadata" aria-label="Rendering: the rocket lifts off from a salt flat, climbs on two pairs of motors, falls and lands on its legs"><source src="/flight-tall.mp4" type="video/mp4" media="(max-width: 900px) and (orientation: portrait)"><source src="/flight-720.mp4" type="video/mp4" media="(max-width: 900px)"><source src="/flight-1080.mp4" type="video/mp4"></video>
<div class="say"><h1>HopLab <span>Open-source rocket that lands itself</span></h1><p class="lead">Up on a solid motor. Down on four propellers. Open software, open hardware and open data for universities, labs and makers.</p>
<p class="go"><a class="button" href="${REPO}">View on GitHub</a><button class="button plain" id="watch" type="button">Watch with sound</button></p><p class="stage">In development. The video is a rendering. The rocket lands in simulation and has not flown for real yet.</p></div><button id="pause" type="button" aria-label="Pause the video">Pause</button></section>
<dialog id="film" aria-label="Flight video"><form method="dialog"><button class="button" type="submit">Close</button></form><video controls playsinline preload="none" poster="/flight-poster.webp" src="/flight-sound.mp4"></video></dialog>

<section class="band duo" id="rocket"><div><h2>HopLab overview</h2><p>HopLab is a reusable model rocket and the laboratory that belongs to it. One commercial solid motor lifts it off the ground. Four electric propellers keep it upright, slow it down and set it on its legs, ready for the next battery and the next motor.</p>
${specs([['Height', '91 cm'], ['Diameter', '70 mm'], ['Lift-off mass', '1.07 kg'], ['Payload', '100 g'], ['Peak height', '33 m*'], ['With two motor pairs', '160 m*'], ['Top speed', '49 km/h*'], ['Touchdown', '0.5 m/s*']])}<p class="note">* Medians of simulated flights on one Klima D9-P, or two pairs of them, in wind up to 6 m/s. Thrust and drag are assumed until our test bench has run.</p></div>
${picture('rocket', [700, 1400], 1400, 1867, 'Rendering of the complete rocket on black: red nose cone, amber payload bay, white body, four propellers and four legs', '(max-width: 900px) 100vw, 50vw')}</section>

<section class="wide left">${picture('launch', [960, 1920, 2560], 2560, 1440, 'Rendering: the rocket lifts off on the flame of a small solid motor, above a salt flat at dusk', '100vw')}<div class="say"><h2>Up on fire</h2><p>A small solid motor from the hobby shop does the climb. The propellers spin up first and push along, so the rocket is steered from the first centimetre.</p>${specs([['Motors', '1 to 3, or 2 + 2 in series'], ['Size', '18 or 24 mm'], ['Peak height, 2 + 2', '160 m, simulated']])}</div></section>

<section class="wide right">${picture('landing', [960, 1920, 2560], 2560, 1440, 'Rendering: the rocket just above the salt, held by its propellers, without a flame', '100vw')}<div class="say"><h2>Down on propellers</h2><p>No flame, no luck, no perfect timing. The propellers brake, hover and correct until all four feet stand. If one of them fails, a parachute opens.</p>${specs([['Simulated landings', '100 of 100'], ['Propeller failure', 'Parachute, 5.4 m/s'], ['Landing control', 'On board']])}</div></section>

<section class="band"><h2>155 metres up. Four feet down.</h2><p class="intro">One simulated flight on two pairs of solid motors, calculated with the original ArduPilot flight software.</p>
<figure class="sim"><video controls muted loop playsinline preload="none" width="1920" height="1080" poster="/sim-poster.webp" aria-label="The simulated flight in HopLab next to the computer rendering, divided by a moving line"><source src="/sim-720.mp4" type="video/mp4" media="(max-width: 900px)"><source src="/sim-1080.mp4" type="video/mp4"></video><figcaption>Left the flight in HopLab, right a computer rendering made from exactly this flight. Height and speed come from the simulation. The film shortens the 31 seconds to 22.</figcaption></figure>${chart}
<p class="key"><span class="fire">Solid motors</span><span class="air">Propellers only</span></p><ol class="phases">${PHASES.map(([, t, n, s]) => `<li><b>${t}</b><h3>${n}</h3><p>${s}</p></li>`).join('')}</ol></section>

<section class="band"><h2>Every part is open</h2><p class="intro">Print it, buy it or replace it. HopLab writes STL files, a shopping list and building steps for exactly the rocket you designed.</p>
<div class="parts">${picture('parts', [900, 1800, 2600], 2600, 731, 'Rendering of all parts of the rocket floating apart along one axis', '100vw')}<ol>${PARTS.map(([px, py, side, n, d]) => `<li class="${side}" style="--x:${px};--y:${side === 'up' ? py : +(1 - py).toFixed(3)}"><b>${n}</b><span>${d}</span></li>`).join('')}</ol></div></section>

<section class="band duo flip"><div><h2>Payload bay</h2><p>Fly your own experiment. The bay behind the amber window takes sensors, cameras and your own boards. A small sensor board reads them all and sends the values to the rocket.</p>${specs([['Capacity', '100 g, 85 mm high'], ['Sensors in the library', '50'], ['Connection', 'Plug-in cable or serial'], ['Part format', `<a href="${DOCS}part-format.md">Open, plain text</a>`]])}</div>${picture('bay', [700, 1400], 1400, 1050, 'Rendering of the payload bay: circuit board, camera and sensor behind an amber tube', half)}</section>
<section class="band duo"><div><h2>Propulsion ring</h2><p>Four brushless motors on short arms, the same kind that racing drones use. Easy to find, cheap to replace. They steer by speed alone, without any moving flaps.</p>${specs([['Motors', '4 x 2207, 2450 KV'], ['Propellers', '5.1 inch, three blades'], ['Thrust to weight', '4.1, estimated'], ['Battery', '4S 1500 mAh']])}</div>${picture('drive', [700, 1400], 1400, 788, 'Rendering of the propulsion ring with four motors and red three-blade propellers', half)}</section>
<section class="band duo flip"><div><h2>Landing legs</h2><p>Four carbon tripods with dampers and rubber feet. They stand wide, so the rocket stays up on uneven ground and in a crosswind.</p>${specs([['Tilt before it falls', '25 degrees'], ['Mass', '130 g'], ['Damping', 'One damper per leg']])}</div>${picture('legs', [700, 1400], 1400, 1050, 'Rendering of the landing legs with orange dampers and the solid motor between them', half)}</section>

<section class="band line" id="software"><h2>One program for the whole mission</h2><p class="intro">HopLab runs on your own computer and opens in the browser. No account, no cloud. Your team joins over the local network.</p>${picture('build', [800, 1280], 1280, 800, 'Screenshot of HopLab: the Build page with a rocket in 3D, its parts, weight and expected height', '(max-width: 1360px) 90vw, 1240px')}
<ol class="steps">${[['Build', 'Pick from more than 160 motors, batteries, drives, sensors and cameras. Mass, balance and peak height update live.'], ['Wire', 'Connect flight events to your payload like building blocks. At apogee, trigger the camera.'], ['Check', 'Fly hundreds of test flights in wind and with failures before you cut the first tube.'], ['Make', 'STL files, shopping list, drill template and building steps, ready to download.'], ['Fly', 'Position, height, battery and payload live over Wi-Fi. Replay and export every flight.'], ['Measure', 'Use the same sensors on the desk. No rocket needed.']].map(([a, b]) => `<li><h3>${a}</h3><p>${b}</p></li>`).join('')}</ol></section>

<section class="band duo" id="lab"><div><h2>Sensor lab</h2><p>Start on the desk. A board for about 10 dollars and one sensor make a data logger with live curves. Recordings keep running when you close the browser and export with units, settings and notes.</p>${list(['Air quality, distance, acceleration, light, force and more', 'Works with Arduino: one line of text per reading', 'CSV for spreadsheets, ZIP with raw data for your own analysis'])}<p class="more"><a href="${DOCS}measure.md">Read the guide</a></p></div>${picture('measure', [800, 1280], 1280, 800, 'Screenshot of HopLab: the Measure page with live curves of a simulated sensor board', half)}</section>

<section class="band line" id="specs"><h2>Tech specs</h2><div class="sheet">
<div><h3>Airframe</h3>${specs([['Height', '91 cm'], ['Diameter', '70 mm'], ['Lift-off mass', '1.07 kg with camera and air sensor'], ['Structure', 'Tube and 3D-printed parts'], ['Recovery', 'Powered landing, emergency parachute']])}</div>
<div><h3>Avionics</h3>${specs([['Flight controller', 'H743'], ['Flight software', 'ArduPilot 4.7 with our landing program'], ['Navigation', 'IMU, barometer, GPS, range sensor'], ['Live data', 'MAVLink over Wi-Fi, USB or radio'], ['Payload program', 'Lua, written by HopLab']])}</div>
<div><h3>Sensor board</h3>${specs([['Board', 'Adafruit QT Py RP2040 or Raspberry Pi Pico'], ['Sensors', '50 types, plug and play for most'], ['Output', 'Plain text, 115200 baud'], ['Interval', '0.05 to 600 s']])}</div>
<div><h3>Software</h3>${specs([['Systems', 'Linux and macOS, Windows without simulator'], ['Interface', 'Browser, English and German'], ['Team', 'Local network with team code'], ['Simulator', 'ArduPilot with our own flight model']])}</div></div></section>

<section class="band line"><h2>Current status</h2><p class="intro">What works, and what does not yet.</p><div class="state"><div><h3>Works today</h3>${list(['100 of 100 simulated flights landed, in wind up to 6 m/s and with sensor errors', 'Build, wire, check and make, all in the browser', 'Live data through a real ESP32, sent by a simulated rocket', 'HopLab tested on Linux and macOS'], 'yes')}</div><div><h3>Up next</h3>${list(['Measure real thrust on a test bench', 'Print and assemble the first airframe', 'Hover on a tether, then land without a solid motor', 'First launch. Until then the program blocks real launches'], 'no')}</div></div></section>

<section class="band line" id="install"><h2>Let your AI install it</h2><p class="intro">Paste this into an AI assistant that can run commands on your computer, such as Claude Code, Codex or Gemini CLI. It installs HopLab, checks it and opens it.</p>
<div class="prompt"><button class="button" id="copy" type="button" hidden>Copy prompt</button><pre id="prompt" tabindex="0" aria-label="Prompt for your AI assistant">${esc(PROMPT)}</pre></div><p class="more"><a href="${REPO}#install">Install it yourself with one command</a></p><p class="more"><a href="${REPO}/blob/main/CONTRIBUTING.md#start-with-your-ai">Prompt for contributors</a></p></section>

<section class="band line"><h2>Open, down to the last screw</h2><p class="intro">Use it, change it, build it, sell it. If you pass on a changed version of the software or hardware, you share your changes under the same licence.</p>${specs([['Software', 'GPL 3.0'], ['Printed parts and plans', 'CERN-OHL-S 2.0'], ['Documentation', 'CC BY 4.0'], ['Parts library', 'CC0']])}<p class="intro">Write a sensor driver, add a part, test HopLab on your computer or bring it into your course.</p><p class="go"><a class="button" href="${REPO}">View on GitHub</a><a class="button plain" href="${REPO}/blob/main/CONTRIBUTING.md">How to contribute</a></p></section>

<section class="band line"><h2>Questions</h2><div class="faq">${FAQ.map(([q, a]) => `<div><h3>${q}</h3><p>${a}</p></div>`).join('')}</div></section>` })

const privacy = shell({ path: '/privacy/', title: 'Privacy | HopLab', about: 'How this website handles data: no cookies, no analytics, nothing from other providers.', c: 'plain', body: `<section class="band text"><h1>Privacy</h1>${['This website sets no cookies, uses no analytics and loads nothing from other providers.', 'When you open a page, the hosting provider Railway (Railway Corporation, USA) processes your IP address, the time and the address of the page to deliver it and to keep the service secure (Art. 6 (1) f GDPR).', 'Links lead to GitHub and to the website of mainly.design. Their own privacy policies apply there.', 'You have the right to access, correction, deletion, restriction and objection, and to complain to a data protection authority.', `Responsible: mainly.design GmbH, Heibach 2, 51789 Lindlar, Germany. Contact and further details are in the <a href="${MAKER.imprint}">imprint</a>.`].map(p => `<p>${p}</p>`).join('')}</section>` })

const out = (p, s) => { const u = at('dist/' + p); mkdirSync(new URL('.', u), { recursive: true }); writeFileSync(u, p.endsWith('.html') ? media(s) : s) }
rmSync(at('dist'), { recursive: true, force: true }); cpSync(at('static'), at('dist'), { recursive: true })
out(CSS, css); out(JS, js); out('index.html', home); out('privacy/index.html', privacy)
out('404.html', shell({ path: '/404', title: 'Page not found | HopLab', about: 'This page does not exist.', c: 'plain', head: '\n<meta name="robots" content="noindex">', body: '<section class="band text"><h1>Nothing landed here</h1><p><a href="/">Back to the start</a></p></section>' }))
out('robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`)
out('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${['/', '/privacy/'].map(p => `<url><loc>${SITE}${p}</loc><lastmod>${UPDATED}</lastmod></url>`).join('\n')}\n</urlset>\n`)
// Source of the preview picture for social media, see README.md in this folder
if (process.argv.includes('--share')) out('share.html', `<!DOCTYPE html><meta charset="utf-8"><link rel="stylesheet" href="/${CSS}"><body class="share"><img class="pic" src="/launch-1920.webp" alt=""><div><img src="/logo-on-dark.svg" alt=""><h1>Open-source rocket that lands itself</h1></div></body>`)
console.log('site/dist for', SITE)
