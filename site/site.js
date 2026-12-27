// SPDX-License-Identifier: GPL-3.0-or-later
// Everything works without this script except the 3D view, the films of the interface and the copy buttons.
const $ = (s, o = document) => o.querySelector(s), all = (s, o = document) => [...o.querySelectorAll(s)]
const still = matchMedia('(prefers-reduced-motion: reduce)').matches

// The film at the top plays once and stops at the lamp. The words follow it. Whoever scrolls, clicks or types gets them at once, and it stays still for people who prefer less motion.
const loop = $('#loop'), pause = $('#pause')
const holds = (video, button, what) => { const show = () => { button.classList.toggle('stopped', video.paused); button.setAttribute('aria-label', (video.paused ? 'Play ' : 'Pause ') + what) }; video.addEventListener('play', show); video.addEventListener('pause', show); show() }
holds(loop, pause, 'the video')
pause.addEventListener('click', () => loop.paused ? loop.play() : loop.pause())
const words = all('.hero [data-at]'), say = t => words.forEach(w => +w.dataset.at <= t && w.classList.add('on')), sayAll = () => say(1e9)
if (still) { loop.autoplay = false; loop.pause(); sayAll() }
else {
  const follow = () => { say(loop.currentTime); if (words.some(w => !w.classList.contains('on'))) requestAnimationFrame(follow) }
  follow()
  for (const e of ['ended', 'error']) loop.addEventListener(e, sayAll)
  // At the end the picture of the standing rocket comes back
  loop.addEventListener('ended', () => loop.parentElement.classList.add('over')); loop.addEventListener('play', () => loop.parentElement.classList.remove('over'))
  for (const e of ['keydown', 'pointerdown', 'wheel', 'touchmove']) addEventListener(e, sayAll, { once: true, passive: true })
  loop.play().catch(sayAll) // the browser does not allow it, for example to save power
}

// Copy buttons
for (const b of all('[data-copy]')) {
  const text = $('#' + b.dataset.copy), label = $('span', b), name = label.textContent
  let id
  b.hidden = false
  b.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(text.textContent); label.textContent = 'Copied'; b.classList.add('done') }
    catch { getSelection().selectAllChildren(text); label.textContent = 'Selected, now press Ctrl+C or Cmd+C' }
    clearTimeout(id); id = setTimeout(() => { label.textContent = name; b.classList.remove('done') }, 3000)
  })
}

// Ways to install. Arrow keys move between the tabs
const tabs = all('[role=tab]')
const pick = (t, focus) => { for (const o of tabs) { const on = o === t; o.setAttribute('aria-selected', on); o.tabIndex = on ? 0 : -1; $('#' + o.getAttribute('aria-controls')).hidden = !on } if (focus) t.focus() }
tabs.forEach((t, i) => { t.addEventListener('click', () => pick(t)); t.addEventListener('keydown', e => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) pick(tabs[(i + d + tabs.length) % tabs.length], true) }) })

// Films of the interface: the steps switch between films or jump within one
for (const p of all('.player')) {
  const steps = all('.steps button', p), films = all('video', p), hold = $('.hold', p), of = s => films.find(f => f.poster.includes(`demo-${s.dataset.film}.`))
  let now = steps[0], seen = false, stopped = still
  const end = s => { const n = steps[steps.indexOf(s) + 1]; return n && n.dataset.film === s.dataset.film ? +n.dataset.at : of(s).duration || 1e9 }
  const mark = s => { now = s; for (const o of steps) o.setAttribute('aria-pressed', o === s) }
  const load = f => { if (!f.src) f.src = matchMedia('(max-width: 900px)').matches ? f.dataset.small : f.dataset.wide }
  const play = () => { const f = of(now); for (const o of films) { o.hidden = o !== f; if (o !== f) o.pause() } load(f); if (seen && !stopped) f.play().catch(() => {}); else f.pause(); hold.classList.toggle('stopped', stopped); hold.setAttribute('aria-label', stopped ? 'Play the film' : 'Pause the film') }
  const go = s => { const f = of(s); mark(s); load(f); f.currentTime = +s.dataset.at; play() }
  steps.forEach(s => s.addEventListener('click', () => { stopped = false; go(s) }))
  hold.addEventListener('click', () => { stopped = !stopped; play() })
  for (const f of films) {
    f.addEventListener('timeupdate', () => {
      if (f !== of(now) || f.seeking) return
      const s = steps.filter(s => of(s) === f && +s.dataset.at <= f.currentTime + .05).at(-1); if (s && s !== now) mark(s)
      now.style.setProperty('--p', Math.min(1, (f.currentTime - now.dataset.at) / (end(now) - now.dataset.at)))
    })
    f.addEventListener('ended', () => go(steps[(steps.indexOf(now) + 1) % steps.length]))
  }
  new IntersectionObserver(e => { seen = e.at(-1).isIntersecting; if (seen || films.some(f => !f.paused)) play() }, { threshold: .35 }).observe($('.screen', p))
}

// The rocket in 3D. It loads shortly before it comes into view and comes apart once
const model = $('#model'), about = $('#about'), apart = $('#apart'), spread = $('#spread'), labels = all('li', model)
const start = async () => {
  let chosen = '', open = false, view
  const hint = about.innerHTML
  const choose = key => {
    const l = labels.find(l => l.dataset.key === key), b = l && $('button', l)
    chosen = !l || key === chosen ? '' : key; view.choose(chosen)
    for (const o of labels) $('button', o).setAttribute('aria-pressed', o.dataset.key === chosen)
    if (!chosen) { about.innerHTML = hint; return }
    about.innerHTML = '<svg class="i" aria-hidden="true"><use/></svg><span><b></b> <span></span></span>'
    $('use', about).setAttribute('href', '#i-' + b.dataset.icon); $('b', about).textContent = `${b.textContent}. ${b.dataset.how}.`; $('span span', about).textContent = b.dataset.text
    if (!open) set(1)
  }
  const show = () => { apart.classList.toggle('shut', !open); $('span', apart).textContent = open ? 'Put it together' : 'Take it apart' }
  const set = t => { open = t > .5; view.apart(t); show() }
  try { view = await (await import(model.dataset.code)).mount(model, { labels, picked: choose, moved: t => { spread.value = Math.round(t * 100) }, still }) } catch (e) { console.warn('No 3D view, the picture stays', e); return }
  model.classList.add('ready'); apart.hidden = false; spread.parentElement.hidden = false; show()
  labels.forEach(l => $('button', l).addEventListener('click', () => choose(l.dataset.key)))
  apart.addEventListener('click', () => { if (open && chosen) choose(chosen); set(open ? 0 : 1) })
  spread.addEventListener('input', () => { view.apart(spread.value / 100, true); open = spread.value > 50; show() })
  const once = new IntersectionObserver(e => { if (e.at(-1).isIntersecting) { once.disconnect(); setTimeout(() => set(1), still ? 0 : 700) } }, { threshold: .6 }); once.observe(model)
}
const near = new IntersectionObserver(e => { if (e.at(-1).isIntersecting) { near.disconnect(); start() } }, { rootMargin: '900px' }); near.observe(model)
