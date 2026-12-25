// SPDX-License-Identifier: GPL-3.0-or-later
// The background video can be paused and stays still for people who prefer less motion. The film with sound loads on request.
const loop = document.getElementById('loop'), pause = document.getElementById('pause'), film = document.getElementById('film')
const show = () => { pause.textContent = loop.paused ? 'Play' : 'Pause'; pause.setAttribute('aria-label', loop.paused ? 'Play the video' : 'Pause the video') }
loop.addEventListener('play', show); loop.addEventListener('pause', show)
pause.addEventListener('click', () => loop.paused ? loop.play() : loop.pause())
if (matchMedia('(prefers-reduced-motion: reduce)').matches) { loop.autoplay = false; loop.pause() }
let was = false
document.getElementById('watch').addEventListener('click', () => { was = !loop.paused; loop.pause(); film.showModal(); film.querySelector('video').play().catch(() => {}) })
film.addEventListener('close', () => { film.querySelector('video').pause(); if (was) loop.play().catch(() => {}) })
show()
