#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Two copper foil antennas on the body tube, computed with NEC2 (nec2c, Debian and Ubuntu: apt install nec2c).

    python3 antenna.py [path to nec2c]

One dipole runs along the tube, one around it on the other side. A receiver with two antenna inputs always uses the
better one. The model has the metal and carbon near them: propeller arms, struts, battery, and the cable to the nose.
Not in the model: the tube itself. Cardboard and glass fibre make the antennas a few per cent too long, so they are cut
a little longer and trimmed with an antenna analyser.
"""
import math, subprocess, sys, tempfile, pathlib

NEC = sys.argv[1] if len(sys.argv) > 1 else 'nec2c'
C, R, FOIL = 299.792458, 0.035, 0.006  # m/us, tube radius, width of the foil
CENTRE = 0.60                          # m above ground, beside the parachute: no electronics there

def wires(length, both, metal, radius=R):
    w, seg = [], 21
    a = math.radians(45)  # between two propeller arms
    x, y = radius * math.cos(a), radius * math.sin(a)
    w.append((seg, (x, y, CENTRE - length[0] / 2), (x, y, CENTRE + length[0] / 2), FOIL / 4))
    if both:
        n, half = seg, length[1] / 2 / radius
        pts = [(radius * math.cos(a + math.pi + t), radius * math.sin(a + math.pi + t), CENTRE) for t in (half * (2 * i / n - 1) for i in range(n + 1))]
        w += [(1, pts[i], pts[i + 1], FOIL / 4) for i in range(n)]
    if metal:
        w.append((25, (0.03 * math.cos(2.4), 0.03 * math.sin(2.4), 0.48), (0.03 * math.cos(2.4), 0.03 * math.sin(2.4), 0.81), 0.0015))  # cable to nose and cameras
        for bx, by in ((.017, .015), (-.017, .015), (.017, -.015), (-.017, -.015)): w.append((7, (bx, by, .377), (bx, by, .453), .002))  # battery
        w += [(21, (-.128, 0, .331), (.128, 0, .331), .005), (21, (0, -.128, .336), (0, .128, .336), .005)]
        for k in range(4):
            c, s = math.cos(a + k * math.pi / 2), math.sin(a + k * math.pi / 2)
            w += [(21, (.0435 * c, .0435 * s, .32), (.27 * c, .27 * s, .01), .003), (19, (.0435 * c, .0435 * s, .17), (.265 * c, .265 * s, .012), .003)]
    return w

def run(f, w, feed, pattern=True):
    deck = ['CE']
    for i, (n, p, q, r) in enumerate(w): deck.append('GW %d %d %s %g' % (i + 1, n, ' '.join('%.5f' % v for v in p + q), r))
    deck += ['GE 0', 'FR 0 1 0 0 %g 0' % f, 'EX 0 %d %d 0 1 0' % feed]
    deck += ['RP 0 37 36 1000 0 0 5 10' if pattern else 'XQ', 'EN', '']
    with tempfile.TemporaryDirectory() as d:
        a, b = pathlib.Path(d, 'a.nec'), pathlib.Path(d, 'a.out'); a.write_text('\n'.join(deck))
        subprocess.run([NEC, '-i', str(a), '-o', str(b)], check=True); text = b.read_text().split('\n')
    k = next(i for i, l in enumerate(text) if 'ANTENNA INPUT PARAMETERS' in l)
    v = next(l.split() for l in text[k + 1:] if l.split() and l.split()[0].isdigit())
    z, gain = complex(float(v[6]), float(v[7])), {}
    for l in text:
        p = l.split()
        if pattern and len(p) >= 11 and p[0].replace('.', '').isdigit() and p[1].replace('.', '').isdigit() and p[4].replace('.', '').replace('-', '').isdigit():
            gain[(float(p[0]), float(p[1]))] = float(p[4])
    return z, gain

def swr(z): g = abs((z - 50) / (z + 50)); return (1 + g) / (1 - g)

def resonance(f, which):
    lo, hi = 0.40 * C / f, 0.56 * C / f
    for _ in range(18):
        m = (lo + hi) / 2; w = wires((m, m), True, False)
        z, _g = run(f, [w[0]] if which == 0 else w[1:], (1, 11) if which == 0 else (11, 1), False)
        if z.imag > 0: hi = m
        else: lo = m
    return m

if __name__ == '__main__':
    out = {}
    for f in (868.0, 2442.0):
        L = resonance(f, 0), resonance(f, 1)
        w = wires(L, True, True)
        zv, gv = run(f, w, (1, 11)); zh, gh = run(f, w, (12, 1))
        print('%g MHz: along %.0f mm, %.0f%+.0fj ohm, SWR %.1f; around %.0f mm, %.0f%+.0fj ohm, SWR %.1f' % (f, L[0] * 1e3, zv.real, zv.imag, swr(zv), L[1] * 1e3, zh.real, zh.imag, swr(zh)))
        print('  angle from straight down | along: worst, middle | around: worst, middle | better one: worst, middle   (dBi over a full roll)')
        for down in (0, 5, 10, 20, 30, 45, 60, 75, 90, 120):
            t = 180.0 - down; phis = [p for (a, p) in gv if a == t]
            rows = [sorted(g[(t, p)] for p in phis) for g in (gv, gh)] + [sorted(max(gv[(t, p)], gh[(t, p)]) for p in phis)]
            print('  %3d  ' % down + '   '.join('%6.1f %6.1f' % (r[0], r[len(r) // 2]) for r in rows)); out[(f, down)] = rows
    print('\nSignal at the ground in dBm: 1 km high, ground station 100 m from the pad (6 degrees from straight down), ground antenna 2 dBi, worst roll angle')
    for f, power, name in ((868.0, 14, '25 mW at 868 MHz'), (2442.0, 20, '100 mW at 2.4 GHz')):
        loss = 20 * math.log10(1.005) + 20 * math.log10(f) + 32.44
        r = out[(f, 5)]; print('  %-20s along only %.0f, both %.0f' % (name, power - loss + r[0][0] + 2, power - loss + r[2][0] + 2))
