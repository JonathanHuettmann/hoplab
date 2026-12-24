// SPDX-License-Identifier: GPL-3.0-or-later
// Something is being prepared: a rocket grows layer by layer under the nozzle of a 3D printer.
const ROCKET = 'M32 4c6 6.700 8 13.200 8 20v14l8 14H37l-2-5h-6l-2 5H16l8-14V24c0-6.800 2-13.300 8-20z'

export function Printing({ text, done, of }: { text: string; done?: number; of?: number }) {
  return <div className="printing" role="status">
    <svg viewBox="0 0 64 60" aria-hidden="true">
      <path className="ghost" d={ROCKET} /><path className="grown" d={ROCKET} /><path className="bed" d="M4 53h56v3H4z" />
      <g className="lift"><path className="nozzle" d="M27 38h10v7l-3 5h-4l-3-5z" /></g>
    </svg>
    <p>{text}</p>
    {of ? <progress max={of} value={done} aria-label={text} /> : null}
  </div>
}
