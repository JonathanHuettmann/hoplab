// SPDX-License-Identifier: GPL-3.0-or-later
// The frame around the test drive: loading bar and five things to try. They tick themselves off when the visitor has done them.
const $ = id => document.getElementById(id), app = $('app'), wait = $('wait'), bar = $('bar'), say = $('say'), hint = $('hint')
const TOUR = [
  { step: 'build', name: 'Build', hint: 'Pick another motor on the left, or add a sensor to the payload bay. Height and weight follow at once.', then: 'Weight, balance, height and price are calculated again after every change.' },
  { step: 'program', name: 'Program', hint: 'Press "Trial flight" and watch which sensor triggers what in the payload.', then: 'Every step shows what triggered it and which values it got. Click one.' },
  { step: 'test', name: 'Launch', hint: 'Put the rocket on the pad, press "Launch" and watch it land. In a simulation you may skip the checklist.', then: 'Your rocket flew with the same landing program as the installed HopLab.' },
  { step: 'test/series', name: 'Break it', hint: 'Start the test flights: a motor that does not ignite, a lost propeller, a wrong height.', then: 'Each failure has to end safely, on its legs or under the parachute.' },
  { step: 'make', name: 'Print it', hint: 'Every printed part of your rocket, with shopping list and building guide.', then: 'The files are real. Download them and start your printer.' },
]
const done = new Set()
let now = 'build', first = ''
const wish = new URLSearchParams(location.search).get('rocket')
const list = TOUR.map((t, i) => {
  const li = document.createElement('li'), b = document.createElement('button'), n = document.createElement('i'), s = document.createElement('span')
  b.type = 'button'; n.textContent = i + 1; s.textContent = t.name; b.append(n, s); b.title = t.name; b.setAttribute('aria-label', t.name); li.append(b); $('tour').append(li)
  b.addEventListener('click', () => { app.contentWindow.location.hash = t.step })
  return { ...t, li, b, n }
})
const show = () => {
  for (const [i, t] of list.entries()) {
    t.li.classList.toggle('done', done.has(t.step)); t.n.textContent = done.has(t.step) ? '✓' : i + 1
    if (t.step === now) t.b.setAttribute('aria-current', 'step'); else t.b.removeAttribute('aria-current')
  }
  const t = list.find(t => t.step === now), next = list.find(t => !done.has(t.step))
  hint.textContent = !t ? 'Look around as you like. Nothing can break.' : !done.has(t.step) ? t.hint
    : done.size === list.length ? 'You have seen it all. Install HopLab to keep your projects, fly with ArduPilot and connect real hardware.' : `${t.then} Next: ${next.name}.`
}
const tick = step => { if (!done.has(step)) { done.add(step); show() } }
let printing = 0
addEventListener('message', e => {
  if (e.origin !== location.origin || e.source !== app.contentWindow || !e.data?.demo) return
  const m = e.data.demo
  if (m.what === 'loading') { bar.value = m.share * .9; if (m.share === 1) say.textContent = 'Starting' }
  else if (m.what === 'ready') { bar.value = 1; setTimeout(() => { wait.classList.add('gone'); app.focus() }, 500) }
  else if (m.what === 'failed') { wait.classList.remove('gone'); say.className = 'bad'; say.textContent = `This did not work in your browser (${m.error}). A current Chrome, Edge, Firefox or Safari should do.` }
  else if (m.what === 'at') { now = m.step; clearTimeout(printing); if (now === 'make') printing = setTimeout(() => tick('make'), 4000); show() }
  else if (m.what === 'did') {
    if (m.path === 'space/change') try { const p = JSON.parse(m.body).project, s = JSON.stringify([p.rocket, p.payload.map(x => x.module)]); if (!first) first = s; if (s !== first || !m.body.includes('"n":1')) tick('build') } catch { /* not a project */ }
    if (m.path === 'blueprint/try') tick('program')
    if (m.path === 'session/count') tick('test')
    if (m.path === 'check/start') tick('test/series')
  }
})
const begin = () => { done.clear(); first = ''; now = 'build'; bar.value = 0; say.className = ''; say.textContent = 'Loading, about 5 MB'; wait.classList.remove('gone'); show(); app.src = 'app/' + (wish ? '?rocket=' + encodeURIComponent(wish) : '') }
$('again').addEventListener('click', begin)
begin()
