// SPDX-License-Identifier: GPL-3.0-or-later
// Builds the project website into site/dist: node site/build.mjs. SITE_URL is the public address, REPO_URL the repository.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const here = new URL('.', import.meta.url), at = p => new URL(p, here)
const SITE = (process.env.SITE_URL || 'https://hoplab.up.railway.app').replace(/\/$/, ''), REPO = process.env.REPO_URL || 'https://github.com/mainlydesign/hoplab'
const MAKER = { name: 'mainly.design GmbH', url: 'https://www.mainly.design', imprint: 'https://www.mainly.design/impressum' }
const UPDATED = '2026-12-25', BURN = 2.2 // s, the solid motor of the flight in flight.json
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')

const TEXT = {
  en: {
    path: '/', other: ['Deutsch', '/de/', 'de'], locale: 'en_US',
    title: 'HopLab: the open model rocket that lands again',
    about: 'Open source model rocket for universities, labs and makers: climbs on a solid motor, lands on four propellers. Free software, STL files and plans.',
    h1: 'The open model rocket that lands again', lead: 'HopLab climbs on a solid motor, steers with four propellers and sets down on its own legs. Software, print files and building plans are open, for universities, labs and makers.',
    github: 'View on GitHub', how: 'See a flight', stage: 'Early prototype: HopLab lands in simulation. The real rocket has not flown yet.',
    alt: 'Rendering of the HopLab rocket: white body, red nose cone, a payload bay with a sensor board, four propellers and four landing legs', caption: 'Rendering',
    flightTitle: 'Up on fire, down on propellers', flightIntro: 'Height during one simulated flight with a small Klima D9-P motor, calculated with the ArduPilot flight software.',
    burning: 'solid motor burning', flying: 'propellers only', seconds: 's', metres: 'm', chart: 'Height over time: the rocket climbs to 32 metres in 4.3 seconds, brakes from 16 metres on and stands on the ground after 15 seconds.',
    phases: [['0 s', 'Lift-off', 'The propellers spin up first. Only then the solid motor fires.'], ['4.3 s', 'Peak at 32 m', 'The motor has burnt out. The propellers keep the rocket upright.'], ['7 s', 'Braking', 'At 16 m the propellers catch the fall.'], ['15 s', 'Landing', 'The last metre goes down slowly, until all four feet stand.']],
    softTitle: 'From the first idea to the flight, in one program', softIntro: 'HopLab runs on your own computer and opens in the browser. A team can work in it together over the local network.', softAlt: 'The Build page of HopLab: a rocket in 3D with its parts, weight and expected height',
    steps: [['Build', 'Choose from more than 160 motors, batteries, propellers, sensors and cameras. Weight, balance and height follow at once.'], ['Wire', 'Connect events and payload like building blocks: at the peak, trigger the camera.'], ['Check', 'Fly test series with wind and failures before anything is built.'], ['Make', 'Get STL files, a shopping list, a drill template and building steps for exactly your rocket.'], ['Fly', 'Watch position, height, battery and sensor values live and export them.'], ['Measure', 'Record sensors at the desk, without any rocket.']],
    labTitle: 'Start with a sensor, not with a rocket', labIntro: 'A small RP2040 board and a sensor on a plug-in cable make a data logger. HopLab draws live curves, records in the background and exports open files with units, settings and notes.', labAlt: 'The Measure page of HopLab with live curves of temperature and humidity',
    labPoints: ['Air quality, distance, acceleration, light, force and more: 50 sensors from the library', 'Arduino boards work too, one line of text per reading is enough', 'CSV for a spreadsheet, or a ZIP with raw data for your own analysis'],
    stateTitle: 'Where the project stands', works: 'Works today', missing: 'Still missing', stateIntro: 'We show what is tested and what is not. All flights so far are simulated, with assumed thrust and drag.',
    done: ['100 of 100 simulated flights landed, with wind up to 6 m/s and sensor errors', 'Building, wiring, checking and the build plan in the browser', 'Live data over Wi-Fi, tested with a real ESP32 and a simulated rocket', 'The program runs on Linux and macOS'],
    todo: ['Measured thrust from a test stand', 'Test prints of the parts', 'Hovering on a tether, then landings without a solid motor', 'Real launches, which the program blocks until then'],
    openTitle: 'Open, down to the last screw', openIntro: 'Use it, change it, build it and sell it. Whoever passes on changed software or hardware shares the changes under the same licence.',
    licences: [['Software', 'GPL 3.0'], ['Printed parts and plans', 'CERN-OHL-S 2.0'], ['Documentation', 'CC BY 4.0'], ['Parts library', 'CC0']],
    join: 'Build a sensor driver, add parts, test on your computer or bring HopLab into your course.', joinLink: 'How to contribute',
    faqTitle: 'Questions',
    faq: [['Can I buy a HopLab kit?', 'Not yet. A kit is planned once the prototype has landed reliably. Until then you can use the software and all files for free.'], ['Why does the rocket land on propellers?', 'A solid motor cannot be throttled, so a gentle landing on one takes a lot of luck. Propellers can be controlled until the feet touch the ground.'], ['How high does it fly?', 'About 30 metres with one small motor, about 160 metres with two pairs that fire one after the other. Both values come from the simulation.'], ['Do I need a permit?', 'That depends on the country, the motor and the place. Ask your aviation authority before a real flight. The simulation and the sensors work without.'], ['Can students add their own experiments?', 'Yes. The payload bay takes modules up to 100 g, and the part format is open: a short text file and, if you like, a 3D model.']],
    privacy: 'Privacy', imprint: 'Imprint', made: 'A project by', skip: 'Skip to content', privacyPath: '/privacy/',
  },
  de: {
    path: '/de/', other: ['English', '/', 'en'], locale: 'de_DE',
    title: 'HopLab: die offene Modellrakete, die wieder landet',
    about: 'Open-Source-Modellrakete für Hochschulen, Labore und Maker: startet mit Feststoffmotor, landet auf vier Propellern. Software, STL-Dateien und Pläne sind frei.',
    h1: 'Die offene Modellrakete, die wieder landet', lead: 'HopLab steigt mit einem Feststoffmotor, steuert mit vier Propellern und setzt auf den eigenen Beinen auf. Software, Druckdateien und Baupläne sind offen, für Hochschulen, Labore und Maker.',
    github: 'Auf GitHub ansehen', how: 'So fliegt sie', stage: 'Früher Prototyp: HopLab landet in der Simulation. Die echte Rakete ist noch nicht geflogen.',
    alt: 'Rendering der HopLab-Rakete: weißer Rumpf, rote Spitze, Nutzlastfach mit Sensorplatine, vier Propeller und vier Landebeine', caption: 'Rendering',
    flightTitle: 'Mit Feuer hoch, auf Propellern runter', flightIntro: 'Höhe während eines simulierten Flugs mit dem kleinen Motor Klima D9-P, berechnet mit der Flugsoftware ArduPilot.',
    burning: 'Feststoffmotor brennt', flying: 'nur Propeller', seconds: 's', metres: 'm', chart: 'Höhe über der Zeit: Die Rakete steigt in 4,3 Sekunden auf 32 Meter, bremst ab 16 Metern und steht nach 15 Sekunden am Boden.',
    phases: [['0 s', 'Start', 'Zuerst laufen die Propeller an, erst dann zündet der Feststoffmotor.'], ['4,3 s', 'Gipfel bei 32 m', 'Der Motor ist ausgebrannt. Die Propeller halten die Rakete aufrecht.'], ['7 s', 'Bremsen', 'In 16 m Höhe fangen die Propeller den Fall ab.'], ['15 s', 'Landung', 'Der letzte Meter geht langsam, bis alle vier Füße stehen.']],
    softTitle: 'Von der ersten Idee bis zum Flug in einem Programm', softIntro: 'HopLab läuft auf deinem eigenen Rechner und öffnet sich im Browser. Ein Team kann über das lokale Netz gemeinsam damit arbeiten.', softAlt: 'Die Seite Bauen in HopLab: eine Rakete in 3D mit Teilen, Gewicht und erwarteter Höhe',
    steps: [['Bauen', 'Wähle aus über 160 Motoren, Akkus, Propellern, Sensoren und Kameras. Gewicht, Schwerpunkt und Höhe ändern sich sofort mit.'], ['Verschalten', 'Verbinde Ereignisse und Nutzlast wie Bausteine: am Gipfel die Kamera auslösen.'], ['Prüfen', 'Fliege Testserien mit Wind und Pannen, bevor etwas gebaut wird.'], ['Fertigen', 'STL-Dateien, Einkaufsliste, Bohrschablone und Bauanleitung für genau deine Rakete.'], ['Fliegen', 'Lage, Höhe, Akku und Messwerte live sehen und exportieren.'], ['Messen', 'Sensoren am Schreibtisch aufzeichnen, ganz ohne Rakete.']],
    labTitle: 'Fang mit einem Sensor an, nicht mit einer Rakete', labIntro: 'Eine kleine RP2040-Platine und ein Sensor am Steckkabel werden zum Datenlogger. HopLab zeigt Livekurven, zeichnet im Hintergrund auf und exportiert offene Dateien mit Einheiten, Einstellungen und Notizen.', labAlt: 'Die Seite Messen in HopLab mit Livekurven von Temperatur und Luftfeuchte',
    labPoints: ['Luftqualität, Abstand, Beschleunigung, Licht, Kraft und mehr: 50 Sensoren aus der Bibliothek', 'Auch Arduinos funktionieren, eine Textzeile je Messung genügt', 'CSV für die Tabelle oder ZIP mit Rohdaten für eigene Auswertungen'],
    stateTitle: 'Wo das Projekt steht', works: 'Funktioniert heute', missing: 'Fehlt noch', stateIntro: 'Wir zeigen, was getestet ist und was nicht. Alle Flüge sind bisher simuliert, mit angenommenen Werten für Schub und Luftwiderstand.',
    done: ['100 von 100 simulierten Flügen gelandet, mit Wind bis 6 m/s und Sensorfehlern', 'Bauen, Verschalten, Prüfen und der Bauplan im Browser', 'Livedaten über WLAN, getestet mit echtem ESP32 und simulierter Rakete', 'Das Programm läuft auf Linux und macOS'],
    todo: ['Gemessener Schub vom Prüfstand', 'Probedruck der Teile', 'Schweben an der Leine, danach Landungen ohne Feststoffmotor', 'Echte Starts, das Programm sperrt sie bis dahin'],
    openTitle: 'Offen bis zur letzten Schraube', openIntro: 'Nutzen, ändern, nachbauen, verkaufen: alles erlaubt. Wer geänderte Software oder Hardware weitergibt, teilt die Änderungen unter derselben Lizenz.',
    licences: [['Software', 'GPL 3.0'], ['Druckteile und Baupläne', 'CERN-OHL-S 2.0'], ['Anleitungen', 'CC BY 4.0'], ['Teilebibliothek', 'CC0']],
    join: 'Schreib einen Sensortreiber, ergänze Teile, teste auf deinem Rechner oder nutze HopLab in deinem Kurs.', joinLink: 'So kannst du mitmachen',
    faqTitle: 'Fragen',
    faq: [['Kann ich einen HopLab-Bausatz kaufen?', 'Noch nicht. Ein Bausatz ist geplant, sobald der Prototyp zuverlässig landet. Bis dahin kannst du die Software und alle Dateien kostenlos nutzen.'], ['Warum landet die Rakete auf Propellern?', 'Ein Feststoffmotor lässt sich nicht drosseln, eine sanfte Landung damit braucht viel Glück. Propeller lassen sich regeln, bis die Füße den Boden berühren.'], ['Wie hoch fliegt sie?', 'Etwa 30 Meter mit einem kleinen Motor, etwa 160 Meter mit zwei Paaren, die nacheinander zünden. Beide Werte stammen aus der Simulation.'], ['Brauche ich eine Genehmigung?', 'Das hängt von Land, Motor und Ort ab. Frag vor einem echten Flug deine Luftfahrtbehörde. Simulation und Sensoren funktionieren ohne.'], ['Können Studierende eigene Experimente mitfliegen lassen?', 'Ja. Das Nutzlastfach nimmt Module bis zusammen 100 g auf, und das Teileformat ist offen: eine kurze Textdatei und auf Wunsch ein 3D-Modell.']],
    privacy: 'Datenschutz', imprint: 'Impressum', made: 'Ein Projekt der', skip: 'Zum Inhalt', privacyPath: '/de/datenschutz/',
  },
}
const PRIVACY = {
  en: ['Privacy', ['This website sets no cookies, uses no analytics and loads nothing from other providers.', 'When you open a page, the hosting provider Railway (Railway Corporation, USA) processes your IP address, the time and the address of the page to deliver it and to keep the service secure (Art. 6 (1) f GDPR).', 'Links lead to GitHub and to the website of mainly.design. Their own privacy policies apply there.', 'You have the right to access, correction, deletion, restriction and objection, and to complain to a data protection authority.'], 'Responsible: mainly.design GmbH, Heibach 2, 51789 Lindlar, Germany. Contact and further details are in the'],
  de: ['Datenschutz', ['Diese Website setzt keine Cookies, nutzt keine Analyse und lädt nichts von anderen Anbietern.', 'Beim Aufruf verarbeitet der Hosting-Anbieter Railway (Railway Corporation, USA) deine IP-Adresse, den Zeitpunkt und die Adresse der Seite, um sie auszuliefern und den Dienst abzusichern (Art. 6 Abs. 1 lit. f DSGVO).', 'Links führen zu GitHub und zur Website von mainly.design. Dort gelten deren eigene Datenschutzhinweise.', 'Du hast das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung und Widerspruch sowie auf Beschwerde bei einer Datenschutzbehörde.'], 'Verantwortlich: mainly.design GmbH, Heibach 2, 51789 Lindlar. Kontakt und weitere Angaben stehen im'],
}

// The curve: 0 to 16 s and 0 to 36 m, stretched to the size of its box
const { points } = JSON.parse(readFileSync(at('flight.json'))), W = 1000, H = 400, T0 = -0.5, T1 = 16.5, TOP = 38
const x = t => (t - T0) / (T1 - T0) * W, y = h => H - h / TOP * H
const line = p => p.map(([t, h], i) => `${i ? 'L' : 'M'}${x(t).toFixed(1)} ${y(h).toFixed(1)}`).join('')
const height = t => { const i = points.findIndex(p => p[0] >= t); return points[i][1] }
const cut = points.findIndex(p => p[0] >= BURN)
const ROCKET = 'M16 1c3 3.400 4 6.600 4 10v11h-8V11c0-3.400 1-6.600 4-10z', LEGS = 'M4 12h6v3H4zM22 12h6v3h-6zM12 17 3 29h4l5-6.700zM20 17l9 12h-4l-5-6.700z'
const rocket = (t, fire) => `<svg class="r" style="left:${(x(t) / W * 100).toFixed(2)}%;top:${(y(height(t)) / H * 100).toFixed(2)}%" viewBox="0 0 32 40" aria-hidden="true"><path d="${LEGS}" fill="#fff"/><path d="${ROCKET}" fill="#fe3a04"/>${fire ? '<path d="M13 23h6l-3 14z" fill="#fff"/>' : ''}</svg>`

const css = readFileSync(at('style.css'), 'utf8')
const hash = createHash('sha256').update(css).digest('hex').slice(0, 8)
const alternates = (en, de) => `<link rel="alternate" hreflang="en" href="${SITE}${en}"><link rel="alternate" hreflang="de" href="${SITE}${de}"><link rel="alternate" hreflang="x-default" href="${SITE}${en}">`

function shell(lang, { path, title, about, en, de, extra = '', preload = '' }, body) {
  const t = TEXT[lang], other = lang === 'en' ? de : en
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(about)}">
<link rel="canonical" href="${SITE}${path}">${alternates(en, de)}
<meta property="og:type" content="website"><meta property="og:site_name" content="HopLab"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(about)}"><meta property="og:url" content="${SITE}${path}"><meta property="og:locale" content="${t.locale}">
<meta property="og:image" content="${SITE}/share-${lang}.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="${esc(t.alt)}"><meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#f3f2f2"><link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/icon-180.png">
<link rel="preload" href="/archivo.woff2" as="font" type="font/woff2" crossorigin>${preload}
<link rel="stylesheet" href="/style.${hash}.css">${extra}
</head>
<body>
<a class="skip" href="#main">${t.skip}</a>
<header class="top"><a href="${t.path}"><img src="/logo.svg" alt="HopLab" width="166" height="38"></a><nav><a href="${other}" hreflang="${t.other[2]}" lang="${t.other[2]}">${t.other[0]}</a><a href="${REPO}">GitHub</a></nav></header>
<main id="main">${body}</main>
<footer class="band dark"><img src="/logo-on-dark.svg" alt="HopLab" width="166" height="38"><p>${t.made} <a href="${MAKER.url}">${MAKER.name}</a></p><nav><a href="${REPO}">GitHub</a><a href="${MAKER.imprint}">${t.imprint}</a><a href="${t.privacyPath}">${t.privacy}</a></nav></footer>
</body>
</html>
`
}
const picture = (name, alt) => `<img src="/${name}-1280.webp" srcset="/${name}-800.webp 800w, /${name}-1280.webp 1280w" sizes="(max-width: 900px) 100vw, 62vw" width="1280" height="800" alt="${esc(alt)}" loading="lazy" decoding="async">`

function home(lang) {
  const t = TEXT[lang]
  const data = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'WebSite', '@id': SITE + '/#site', url: SITE + '/', name: 'HopLab', inLanguage: ['en', 'de'], publisher: { '@type': 'Organization', name: MAKER.name, url: MAKER.url } },
    { '@type': 'SoftwareSourceCode', '@id': SITE + '/#code', name: 'HopLab', description: t.about, url: SITE + t.path, codeRepository: REPO, programmingLanguage: ['Go', 'TypeScript'], license: 'https://www.gnu.org/licenses/gpl-3.0.html', image: `${SITE}/share-${lang}.png`, isPartOf: { '@id': SITE + '/#site' } },
  ] }
  const sizes = '(max-width: 800px) 100vw, 640px', set = [640, 1000, 1500].map(w => `/rocket-${w}.webp ${w}w`).join(', ')
  return shell(lang, { path: t.path, title: t.title, about: t.about, en: '/', de: '/de/', preload: `<link rel="preload" as="image" href="/rocket-1000.webp" imagesrcset="${set}" imagesizes="${sizes}">`, extra: `\n<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>` }, `
<section class="hero"><div class="say"><h1>${t.h1}</h1><p class="lead">${t.lead}</p><p class="go"><a class="button" href="${REPO}">${t.github}</a><a class="button plain" href="#flight">${t.how}</a></p><p class="stage">${t.stage}</p></div>
<figure><img src="/rocket-1000.webp" srcset="${set}" sizes="${sizes}" width="1500" height="2000" alt="${esc(t.alt)}" fetchpriority="high"><figcaption>${t.caption}</figcaption></figure></section>

<section class="band dark" id="flight"><h2>${t.flightTitle}</h2><p class="intro">${t.flightIntro}</p>
<div class="chart" role="img" aria-label="${esc(t.chart)}"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><path class="grid" d="${[10, 20, 30].map(h => `M0 ${y(h).toFixed(1)}H${W}`).join('')}"/><path class="air" d="${line(points.slice(cut))}"/><path class="fire" d="${line(points.slice(0, cut + 1))}"/><path class="ground" d="M0 ${H}H${W}"/></svg>
${[10, 20, 30].map(h => `<span class="tick" style="top:${(y(h) / H * 100).toFixed(2)}%">${h} ${t.metres}</span>`).join('')}${rocket(1.1, true)}${rocket(4.3)}${rocket(7.1)}${rocket(14.8)}</div>
<p class="key"><span class="fire">${t.burning}</span><span class="air">${t.flying}</span></p>
<ol class="phases">${t.phases.map(([time, name, text]) => `<li><b class="time">${time}</b><h3>${name}</h3><p>${text}</p></li>`).join('')}</ol></section>

<section class="band"><h2>${t.softTitle}</h2><p class="intro">${t.softIntro}</p><div class="pair wide">${picture('build', t.softAlt)}<dl>${t.steps.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl></div></section>

<section class="band grey"><div class="pair"><div><h2>${t.labTitle}</h2><p class="intro">${t.labIntro}</p><ul class="points">${t.labPoints.map(p => `<li>${p}</li>`).join('')}</ul></div>${picture('measure', t.labAlt)}</div></section>

<section class="band"><h2>${t.stateTitle}</h2><p class="intro">${t.stateIntro}</p><div class="state"><div><h3>${t.works}</h3><ul class="yes">${t.done.map(p => `<li>${p}</li>`).join('')}</ul></div><div><h3>${t.missing}</h3><ul class="no">${t.todo.map(p => `<li>${p}</li>`).join('')}</ul></div></div></section>

<section class="band dark"><h2>${t.openTitle}</h2><p class="intro">${t.openIntro}</p><dl class="licences">${t.licences.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl><p class="intro">${t.join}</p><p class="go"><a class="button" href="${REPO}">${t.github}</a><a class="button plain" href="${REPO}/blob/main/CONTRIBUTING.md">${t.joinLink}</a></p></section>

<section class="band"><h2>${t.faqTitle}</h2><div class="faq">${t.faq.map(([q, a]) => `<div><h3>${q}</h3><p>${a}</p></div>`).join('')}</div></section>
`)
}
function privacy(lang) {
  const t = TEXT[lang], [title, text, who] = PRIVACY[lang]
  return shell(lang, { path: t.privacyPath, title: `${title} | HopLab`, about: text[0], en: TEXT.en.privacyPath, de: TEXT.de.privacyPath }, `<section class="band text"><h1>${title}</h1>${text.map(p => `<p>${p}</p>`).join('')}<p>${who} <a href="${MAKER.imprint}">${t.imprint}</a>.</p></section>`)
}

const out = (p, s) => { const u = at('dist/' + p); mkdirSync(new URL('.', u), { recursive: true }); writeFileSync(u, s) }
rmSync(at('dist'), { recursive: true, force: true }); cpSync(at('static'), at('dist'), { recursive: true })
out(`style.${hash}.css`, css)
for (const l of ['en', 'de']) { out(TEXT[l].path.slice(1) + 'index.html', home(l)); out(TEXT[l].privacyPath.slice(1) + 'index.html', privacy(l)) }
out('404.html', shell('en', { path: '/404', title: 'Page not found | HopLab', about: 'This page does not exist.', en: '/', de: '/de/', extra: '\n<meta name="robots" content="noindex">' }, '<section class="band text"><h1>This page has not landed here</h1><p><a href="/">Back to the start</a></p></section>'))
out('robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`)
const pages = [['/', '/de/'], [TEXT.en.privacyPath, TEXT.de.privacyPath]]
out('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${pages.flatMap(([en, de]) => [en, de].map(p => `<url><loc>${SITE}${p}</loc><lastmod>${UPDATED}</lastmod><xhtml:link rel="alternate" hreflang="en" href="${SITE}${en}"/><xhtml:link rel="alternate" hreflang="de" href="${SITE}${de}"/><xhtml:link rel="alternate" hreflang="x-default" href="${SITE}${en}"/></url>`)).join('\n')}\n</urlset>\n`)
// Source of the preview pictures for social media, see README.md in this folder
if (process.argv.includes('--share')) for (const l of ['en', 'de']) out(`share-${l}.html`, `<!DOCTYPE html><meta charset="utf-8"><link rel="stylesheet" href="/style.${hash}.css"><body class="share"><div><img src="/logo.svg" alt=""><h1>${TEXT[l].h1}</h1></div><img class="pic" src="/rocket-1000.webp" alt=""></body>`)
console.log('site/dist for', SITE)
