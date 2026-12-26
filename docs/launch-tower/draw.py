#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Draws tower.svg: launch tower for the kilometre rocket, sizes in mm. Also prints how firmly it stands.

python3 docs/launch-tower/draw.py
"""
import math, pathlib

HERE = pathlib.Path(__file__).parent
INK, RED, SOFT, PAPER, ALU, DARK = "#15191b", "#fe3a04", "#5b6468", "#ffffff", "#d7dcde", "#3a4245"

HEIGHT = 4000                            # truss
TRUSS, CHORD, BRACE = 287, 48.3, 16      # H30V: outside, chords, braces
PLATE, AWAY = 800, 620                   # base plate, rocket axis to truss axis
RAIL, PROFILE = 200, 40                  # rocket axis to rail, 40 x 40 profile
BODY, TOP, STAND = 98, 1935, 300         # rocket, its tail stands 300 mm above the plate
GRIP = (815, 1390)                       # heights at which the carriage holds the body, above the feet of the rocket
END = HEIGHT - 60                        # end stop
GUIDED = END - 60 - STAND - GRIP[1]      # way of the carriage

o = []
def a(s): o.append(s)
def line(x1, y1, x2, y2, c=INK, w=1.5, dash=""): a(f'<path d="M{x1:.1f} {y1:.1f}L{x2:.1f} {y2:.1f}" stroke="{c}" stroke-width="{w}" fill="none"{f" stroke-dasharray={chr(34)}{dash}{chr(34)}" if dash else ""}/>')
def rect(x, y, w, h, fill="none", c=INK, sw=1.5): a(f'<rect x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h:.1f}" fill="{fill}" stroke="{c}" stroke-width="{sw}"/>')
def poly(p, fill="none", c=INK, sw=1.5, close=True): a(f'<path d="M{"L".join(f"{x:.1f} {y:.1f}" for x, y in p)}{"Z" if close else ""}" fill="{fill}" stroke="{c}" stroke-width="{sw}" stroke-linejoin="round"/>')
def circle(x, y, r, fill="none", c=INK, sw=1.5, dash=""): a(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r:.1f}" fill="{fill}" stroke="{c}" stroke-width="{sw}"{f" stroke-dasharray={chr(34)}{dash}{chr(34)}" if dash else ""}/>')
def text(x, y, s, size=15, c=INK, anchor="start", bold=False): a(f'<text x="{x:.1f}" y="{y:.1f}" font-size="{size}" fill="{c}" text-anchor="{anchor}"{" font-weight=" + chr(34) + "600" + chr(34) if bold else ""}>{s}</text>')
def ball(x, y, n): circle(x, y, 13, PAPER, RED, 2); text(x, y + 5, n, 14, RED, "middle", True)
def lead(x1, y1, x2, y2, n): line(x1, y1, x2, y2, RED, 1.2); circle(x1, y1, 2.5, RED, RED, 0); ball(x2, y2, n)
def hdim(x1, x2, y, s):
    line(x1, y, x2, y, SOFT, 1)
    for x, d in ((x1, 1), (x2, -1)): poly([(x, y), (x + 8 * d, y - 3), (x + 8 * d, y + 3)], SOFT, SOFT, 0)
    text((x1 + x2) / 2, y - 6, s, 14, INK, "middle")
def vdim(x, y1, y2, s):
    line(x, y1, x, y2, SOFT, 1)
    for y, d in ((y1, 1), (y2, -1)): poly([(x, y), (x - 3, y + 8 * d), (x + 3, y + 8 * d)], SOFT, SOFT, 0)
    a(f'<text transform="translate({x - 7:.1f} {(y1 + y2) / 2:.1f}) rotate(-90)" font-size="14" fill="{INK}" text-anchor="middle">{s}</text>')

W, H = 1680, 1188
a(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" font-family="Archivo Variable, Archivo, Helvetica, Arial, sans-serif">')
rect(0, 0, W, H, PAPER, PAPER, 0); rect(24, 24, W - 48, H - 48)
text(56, 74, "Launch tower for the kilometre rocket", 30, INK, bold=True)
text(56, 100, "Concept from stage truss. Not built, not tested. Have somebody qualified check how it stands before you use it.", 16, RED, bold=True)

# 1 Side view
k, x0, y0 = .215, 560, 1090
X, Y = lambda x: x0 + x * k, lambda z: y0 - z * k
text(56, 150, "1  Side view, 1 : 20 on A3", 17, INK, bold=True)
line(X(-1750), Y(0), X(1500), Y(0), INK, 2)
rect(X(AWAY - PLATE / 2), Y(10), PLATE * k, 10 * k + 2, DARK)
for s in (-1, 1): rect(X(AWAY + s * (TRUSS - CHORD) / 2 - CHORD / 2), Y(HEIGHT), CHORD * k, HEIGHT * k, ALU)
n = 16
for i in range(n):
    z0, z1 = 40 + i * (HEIGHT - 80) / n, 40 + (i + 1) * (HEIGHT - 80) / n
    d = (TRUSS - 2 * CHORD) / 2 * (1 if i % 2 else -1)
    line(X(AWAY - d), Y(z0), X(AWAY + d), Y(z1), SOFT, 3)
for z in (1000, 2000, 3000): line(X(AWAY - TRUSS / 2 - 12), Y(z), X(AWAY + TRUSS / 2 + 12), Y(z), INK, 2)
rect(X(RAIL), Y(HEIGHT - 60), PROFILE * k, (HEIGHT - 60 - 420) * k, DARK)
for z in (560, 1500, 2500, 3500): rect(X(RAIL + PROFILE), Y(z + 20), (AWAY - TRUSS / 2 - RAIL - PROFILE) * k, 40 * k, ALU)
rect(X(RAIL - 14), Y(END), 54 * k, 50 * k, RED, RED)
# rocket
def rocket(dz, ghost=False):
    c, f, dash = (SOFT, "none", "5 4") if ghost else (INK, PAPER, "")
    r = BODY / 2
    p = [(-r, 150), (-r, 1655)] + [(-r * math.cos(t * math.pi / 16) ** .8, 1655 + (TOP - 1655) * math.sin(t * math.pi / 16)) for t in range(1, 8)] + [(0, TOP)]
    p += [(-x, z) for x, z in reversed(p[:-1])]
    a(f'<path d="M{"L".join(f"{X(x):.1f} {Y(z + dz):.1f}" for x, z in p)}Z" fill="{f}" stroke="{c}" stroke-width="1.5"{f" stroke-dasharray={chr(34)}{dash}{chr(34)}" if dash else ""}/>')
    if ghost: return
    poly([(X(x), Y(z + dz)) for x, z in p if z >= 1655], RED, INK)
    for s in (-1, 1):
        poly([(X(s * r), Y(330 + dz)), (X(s * r), Y(180 + dz)), (X(s * (r + 60)), Y(180 + dz)), (X(s * (r + 60)), Y(235 + dz))], RED)
        line(X(s * (r + 12)), Y(330 + dz), X(s * (r + 12)), Y(790 + dz), DARK, 3)
        line(X(s * (r + 10)), Y(1010 + dz), X(s * (r + 10)), Y(1180 + dz), DARK, 3)
        rect(X(s * (r + 22)) - 3, Y(1210 + dz), 6, 100 * k, DARK)
rocket(STAND)
for z in GRIP:
    z += STAND; rect(X(BODY / 2), Y(z + 20), (RAIL - BODY / 2) * k, 40 * k, PAPER, RED, 2); rect(X(-BODY / 2 - 14), Y(z + 22), (BODY + 28) * k, 44 * k, "none", RED, 2)
rect(X(RAIL - 16), Y(STAND + GRIP[1] + 60), 16 * k + 3, (GRIP[1] - GRIP[0] + 120) * k, PAPER, RED, 2)
rect(X(RAIL - 40), Y(STAND + GRIP[0] - 62), 60 * k, 26 * k, INK, INK)
# flame plate, guy wires, sandbags
poly([(X(-420), Y(30)), (X(300), Y(230)), (X(300), Y(210)), (X(-420), Y(10))], DARK)
line(X(180), Y(190), X(180), Y(0), DARK, 3)
line(X(AWAY - 150), Y(3200), X(AWAY - 1150), Y(0), SOFT, 1.5, "9 5"); line(X(AWAY + 150), Y(3200), X(1480), Y(2210), SOFT, 1.5, "9 5")
for x in (AWAY + 200, AWAY - 390): rect(X(x), Y(150), 190 * k, 140 * k, "#c9bda6")
vdim(X(AWAY + 420), Y(0), Y(HEIGHT), f"{HEIGHT}"); 
hdim(X(0), X(AWAY), Y(HEIGHT) - 20, f"{AWAY}"); line(X(0), Y(HEIGHT) - 30, X(0), Y(2300), SOFT, .8, "4 4")
vdim(X(-330), Y(STAND + GRIP[0]), Y(STAND + GRIP[1]), f"{GRIP[1] - GRIP[0]}"); vdim(X(-130), Y(STAND + GRIP[1] + 60), Y(END), f"guided {GUIDED}")
for (x, z, dx, dz, n) in ((AWAY + 120, 2700, 420, 180, "1"), (RAIL + 20, 3350, -760, 260, "2"), (BODY / 2 + 60, STAND + GRIP[1], -640, 330, "3"), (RAIL - 10, STAND + GRIP[0] - 50, 900, -250, "4"), (-200, 85, -520, 420, "5"), (AWAY + 300, 90, 420, 330, "6"), (-240, 950, -760, 420, "7"), (RAIL + 10, HEIGHT - 85, -480, 60, "8")):
    lead(X(x), Y(z), X(x + dx), Y(z + dz), n)

# 2 View from above, folded and open
k2, cx, cy = .52, 1135, 372
P = lambda x, y: (cx + x * k2, cy + y * k2)
text(900, 150, "2  From above, arms folded, legs folded", 17, INK, bold=True)
a(f'<g>'); circle(*P(0, 0), BODY / 2 * k2, PAPER, INK, 2)
for i in range(4):
    t = i * math.pi / 2; c, s = math.cos(t), math.sin(t)
    rx, ry = 72 * c, 72 * s; px, py = -s, c
    line(*P(rx + 64.5 * px, ry + 64.5 * py), *P(rx - 64.5 * px, ry - 64.5 * py), RED, 4)       # folded propeller, seen from its edge
    q = t + math.pi / 4; circle(*P(63 * math.cos(q), 63 * math.sin(q)), 8 * k2, DARK)            # folded leg
tx, ty = P(AWAY - TRUSS / 2, -TRUSS / 2); rect(tx, ty, TRUSS * k2, TRUSS * k2, "none", SOFT, 1.2)
for sx in (-1, 1):
    for sy in (-1, 1): circle(*P(AWAY + sx * 119.5, sy * 119.5), CHORD / 2 * k2, ALU)
x, y = P(RAIL, -20); rect(x, y, 40 * k2, 40 * k2, DARK)
x, y = P(RAIL + 40, -20); rect(x, y, (AWAY - 143 - RAIL - 40) * k2, 40 * k2, ALU)
circle(*P(0, 0), 60 * k2, "none", RED, 3); x, y = P(62, -14); rect(x, y, (RAIL - 62) * k2, 28 * k2, PAPER, RED, 2)
a('</g>')
hdim(P(0, 0)[0], P(RAIL, 0)[0], P(0, -190)[1], f"{RAIL}"); line(*P(0, -60), *P(0, -200), SOFT, .8, "4 4"); line(*P(RAIL, -24), *P(RAIL, -200), SOFT, .8, "4 4")
for i, s in enumerate(("Legs (black) sit between the propellers (red).", "A rail right at the body would catch one of them.", "So the rail runs 200 mm away, and a carriage", "holds the body above and below the arms.")): text(900, 520 + i * 21, s, 15)

# 3 Carriage
text(900, 650, "3  Carriage opens at the end of the rail", 17, INK, bold=True)
def ring(x, y, open_, label):
    r = 46
    circle(x, y, r, PAPER, INK, 2); text(x, y + 5, "body", 14, SOFT, "middle")
    for s in (-1, 1):
        g = -62 * s if open_ else 0
        pts = [(x + (r + 7) * math.cos(math.radians(t * s)), y + (r + 7) * math.sin(math.radians(t * s))) for t in range(18, 181, 6)]
        hx, hy = pts[0]; ca, sa = math.cos(math.radians(g)), math.sin(math.radians(g))
        poly([(hx + (px - hx) * ca - (py - hy) * sa, hy + (px - hx) * sa + (py - hy) * ca) for px, py in pts], "none", RED, 5, False); circle(hx, hy, 5, PAPER, RED, 2)
    rect(x + r + 16, y - 16, 60, 32, PAPER, RED, 2); rect(x + r + 76, y - 20, 40, 40, DARK); text(x + 20, y + 128, label, 14, INK, "middle")
ring(985, 728, False, "on the rail: held shut by it"); ring(1300, 728, True, "past the end stop: springs open it")

# 4 Parts
text(900, 890, "Parts", 17, INK, bold=True)
for i, (n, s) in enumerate((("1", "Truss 290 mm, 4 chords, 2 x 2 m (Prolyte H30V, X30V or similar)"), ("2", "Aluminium profile 40 x 40, 3.5 m, on 4 brackets, joint filed flush"), ("3", "Carriage, about 0.5 kg, lined with felt. It stays on the tower"), ("4", "Rest for the carriage. It carries the rocket, tail free"), ("5", "Steel sheet 2 mm, 750 x 400, slanted: turns the exhaust away"), ("6", "Base plate 800 x 800 and at least 100 kg of sandbags on it"), ("7", "Guy wires at 3.2 m: one straight back, two forward, 60 degrees to either side"), ("8", "End stop with rubber"))):
    ball(914, 922 + i * 29, n); text(938, 927 + i * 29, s, 15)
a("</svg>")
(HERE / "tower.svg").write_text("\n".join(o))

# How firmly it stands: wind on chords, braces and rail, all of them in full wind
def moment(height, wind): return 1.2 * (4 * CHORD + 2 * 1.45 * BRACE + PROFILE) / 1000 * height * .5 * 1.225 * wind ** 2 * height / 2
def holds(height, extra): return (6.3 * height + 36 + extra) * 9.81 * PLATE / 2000
if __name__ == "__main__":
    for height in (3, 4):
        for extra in (0, 100, 200):
            print(f"{height} m, {extra:3} kg on the plate, no guy wires: " + ", ".join(f"{w} m/s {holds(height, extra) / moment(height, w):.1f}" for w in (8, 15, 20)))
