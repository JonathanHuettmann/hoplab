#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Draws concept.svg from engine.json, so that drawing and simulation always show the same engine.

python3 drawings/draw.py    (then for example: rsvg-convert -f pdf -o drawings/concept.pdf drawings/concept.svg)
"""
import json, math, pathlib

HERE = pathlib.Path(__file__).parent
E = json.loads((HERE.parent / "engine.json").read_text())
INK, RED, SOFT, PAPER = "#15191b", "#fe3a04", "#5b6468", "#ffffff"
o = []
def a(s): o.append(s)
def line(x1, y1, x2, y2, c=INK, w=2, dash=""): a(f'<path d="M{x1:.1f} {y1:.1f}L{x2:.1f} {y2:.1f}" stroke="{c}" stroke-width="{w}" fill="none"{f" stroke-dasharray={chr(34)}{dash}{chr(34)}" if dash else ""}/>')
def rect(x, y, w, h, fill="none", c=INK, sw=2): a(f'<rect x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h:.1f}" fill="{fill}" stroke="{c}" stroke-width="{sw}"/>')
def poly(p, fill="none", c=INK, sw=2, close=True): a(f'<path d="M{"L".join(f"{x:.1f} {y:.1f}" for x, y in p)}{"Z" if close else ""}" fill="{fill}" stroke="{c}" stroke-width="{sw}" stroke-linejoin="round"/>')
def text(x, y, s, size=15, c=INK, anchor="start", bold=False): a(f'<text x="{x:.1f}" y="{y:.1f}" font-size="{size}" fill="{c}" text-anchor="{anchor}"{" font-weight=" + chr(34) + "600" + chr(34) if bold else ""}>{s}</text>')
def ball(x, y, n): a(f'<circle cx="{x}" cy="{y}" r="13" fill="{PAPER}" stroke="{RED}" stroke-width="2"/>'); text(x, y + 5, n, 14, RED, "middle", True)
def lead(x1, y1, x2, y2, n): line(x1, y1, x2, y2, RED, 1.2); a(f'<circle cx="{x1}" cy="{y1}" r="2.500" fill="{RED}"/>'); ball(x2, y2, n)
def hdim(x1, x2, y, s, up=True):
    line(x1, y, x2, y, SOFT, 1)
    for x, d in ((x1, 1), (x2, -1)): poly([(x, y), (x + 8 * d, y - 3), (x + 8 * d, y + 3)], SOFT, SOFT, 0)
    text((x1 + x2) / 2, y - 6 if up else y + 17, s, 14, INK, "middle")
def vdim(x, y1, y2, s):
    line(x, y1, x, y2, SOFT, 1)
    for y, d in ((y1, 1), (y2, -1)): poly([(x, y), (x - 3, y + 8 * d), (x + 3, y + 8 * d)], SOFT, SOFT, 0)
    a(f'<text transform="translate({x - 7:.1f} {(y1 + y2) / 2:.1f}) rotate(-90)" font-size="14" fill="{INK}" text-anchor="middle">{s}</text>')

W, H = 1680, 1188
a(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" font-family="Archivo Variable, Archivo, Helvetica, Arial, sans-serif">')
a('<defs><pattern id="h" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="9" height="9" fill="#e9ebea"/><path d="M0 0V9" stroke="#15191b" stroke-width="1.300"/></pattern><pattern id="g" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><rect width="12" height="12" fill="#cfd4d2"/><path d="M0 0V12" stroke="#7a8386" stroke-width="1.500"/></pattern></defs>')
rect(0, 0, W, H, PAPER, PAPER, 0); rect(24, 24, W - 48, H - 48)
text(56, 74, E["name"], 30, INK, bold=True)
text(56, 100, "Concept for simulation and discussion. Calculated, not built, not measured. Not for construction.", 16, RED, bold=True)

# 1 Section through chamber and nozzle, 3 px per mm
k, cx, top = 2.7, 300, 215
g, noz = E["grain"], E["nozzle"]
Ro, Rp, L, wall = g["outer"] / 2, g["port"] / 2, g["length"], 5
pre, post, conv, div = 24, 34, 30, 14
rt, re = noz["throat"] / 2, noz["throat"] / 2 * math.sqrt(noz["expansion"])
X, y = lambda r: cx + r * k, lambda mm: top + mm * k
text(56, 148, "A  Section, chamber and nozzle", 19, bold=True); text(56, 170, "dimensions in mm", 14, SOFT)
yi, yg0, yg1, yn, yt, ye = 14, 14 + pre, 14 + pre + L, 14 + pre + L + post, 14 + pre + L + post + conv, 14 + pre + L + post + conv + div
rect(X(-Ro - wall - 4), y(0), (2 * Ro + 2 * wall + 8) * k, 14 * k, "url(#h)")                                     # injector plate
for r in (-14, -7, 0, 7, 14): rect(X(r) - 2.5, y(0), 5, 14 * k, PAPER, INK, 1)
for s in (-1, 1):
    x0 = X(s * (Ro + wall)); x1 = X(s * Ro)
    rect(min(x0, x1), y(14), wall * k, (yn - 14 + 8) * k, "url(#h)")                                              # tube
    rect(min(X(s * Ro), X(s * Rp)), y(yg0), (Ro - Rp) * k, L * k, "url(#g)")                                      # fuel
    poly([(X(s * Ro), y(yn)), (X(s * Ro * .86), y(yn)), (X(s * (rt + 2)), y(yt - 5)), (X(s * rt), y(yt)), (X(s * re), y(ye)), (X(s * (re + 7)), y(ye)), (X(s * 22), y(yt - 6)), (X(s * Ro), y(yn + 13))], "#3b4245")   # nozzle insert
line(cx, y(-16), cx, y(ye + 20), RED, 1, "14 5 3 5")
poly([(X(-re), y(ye)), (X(-re * 1.6), y(ye + 14)), (X(re * 1.6), y(ye + 14)), (X(re), y(ye))], "#ffd9cc", RED, 1)
# gimbal ring and actuators
yb = 14 + 8
for s in (-1, 1):
    rect(X(s * (Ro + wall + 6)) - (13 if s < 0 else -0), y(yb) - 8, 13, 16, INK)
    line(X(s * (Ro + wall)), y(yb), X(s * (Ro + wall + 6)), y(yb), INK, 6)
hdim(X(-Ro), X(Ro), y(yg1 - 12), "")
text(X(Ro - 3), y(yg1 - 12) - 6, f"ø {g['outer']:g}", 14, INK, "end")
hdim(X(-Rp), X(Rp), y(yg0 + L * .45), f"ø {g['port']:g}")
vdim(X(-Ro - wall - 12), y(yg0), y(yg1), f"fuel {L:g}"); vdim(X(-Ro - wall - 24), y(0), y(ye), f"about {ye:.0f}")
for yy in (yg0, yg1): line(X(-Ro - wall - 14), y(yy), X(-Ro - wall), y(yy), SOFT, .8)
for yy in (0, ye): line(X(-Ro - wall - 26), y(yy), X(-Ro - wall - 4 if yy == 0 else -re - 8), y(yy), SOFT, .8)
rx = 520
lead(X(20), y(7), rx, y(4), 1); lead(X(Ro + wall + 8), y(yb), rx, y(24), 2); lead(X(12), y(yg0 - 9), rx, y(42), 3); lead(X(25), y(yg0 + 45), rx, y(72), 4); lead(X(Ro + 2.5), y(yg0 + 88), rx, y(112), 5); lead(X(6), y(yn - 14), rx, y(yn - 8), 6); lead(X(14), y(yt - 7), rx, y(yt - 3), 7)
text(X(re * 1.6) + 12, y(ye + 11), f"throat ø {noz['throat']:g}, exit ø {2 * re:.1f}", 14)

# 2 Flow diagram
x0 = 610
text(x0, 148, "B  Flow and control", 19, bold=True); text(x0, 170, "Red: propellant. Dashed: signals.", 14, SOFT)
tx, ty, tw, th = 760, 205, 130, 215
a(f'<rect x="{tx}" y="{ty}" width="{tw}" height="{th}" rx="46" fill="#eef0ef" stroke="{INK}" stroke-width="2.500"/>')
a(f'<path d="M{tx + 1.5} {ty + 90}V{ty + th - 46}a45 45 0 0 0 45 45h{tw - 93}a45 45 0 0 0 45-45V{ty + 90}z" fill="#ffd9cc"/>')
line(tx + 2, ty + 90, tx + tw - 2, ty + 90, RED, 1.5)
for i, s in enumerate((f"N2O tank", f"{E['tank']['volume']:g} l, {E['tank']['fill']:g} g", f"{E['tank']['temperature']:g} °C")): text(tx + tw / 2, ty + 128 + i * 21, s, 15, INK, "middle", i == 0)
text(tx + tw / 2, ty + 62, "vapour", 14, SOFT, "middle")
mx = tx + tw / 2
def valve(x, yv, r=14, fill=PAPER): poly([(x - r, yv - r), (x + r, yv + r), (x - r, yv + r), (x + r, yv - r)], fill, INK, 2)
def box(x, yv, w, h, s, sub="", c=INK):
    rect(x, yv, w, h, PAPER, c); text(x + w / 2, yv + h / 2 + (5 if not sub else -2), s, 14, INK, "middle", True)
    if sub: text(x + w / 2, yv + h / 2 + 16, sub, 13, SOFT, "middle")
# relief and vent
line(mx - 25, ty, mx - 25, ty - 16, INK, 2); line(mx - 25, ty - 16, 690, ty - 16, INK, 2); line(690, ty - 16, 690, ty + 2, INK, 2); a(f'<g transform="translate(690 {ty + 15}) rotate(0)">'); valve(0, 0, 12); a("</g>")
text(612, ty + 48, "relief valve,", 14); text(612, ty + 66, "burst disc,", 14); text(612, ty + 84, "remote vent", 14)
line(mx, ty + th, mx, 700, RED, 5)
valve(mx, 470); valve(mx, 550); valve(mx, 550, 14, "#ffd9cc")
text(mx - 24, 466, "shut-off valve", 14, INK, "end", True); text(mx - 24, 484, "closes without power", 13, SOFT, "end")
text(mx - 24, 546, "throttle valve", 14, INK, "end", True); text(mx - 24, 564, f"servo, {E['valve']['lag']:g} s lag", 13, SOFT, "end")
a(f'<path d="M{mx} 588c-16 8 16 14 0 22s16 14 0 22" stroke="{PAPER}" stroke-width="9" fill="none"/><path d="M{mx} 584c-18 9 18 16 0 25s18 16 0 25" stroke="{RED}" stroke-width="5" fill="none"/>')
text(mx - 24, 614, "flexible hose", 14, INK, "end")
rect(mx - 42, 660, 84, 120, "#eef0ef"); text(mx, 716, "chamber", 14, INK, "middle", True); text(mx, 734, "swings", 13, SOFT, "middle")
poly([(mx - 30, 780), (mx - 8, 800), (mx - 16, 822), (mx + 16, 822), (mx + 8, 800), (mx + 30, 780)], "#3b4245")
box(1010, 440, 150, 130, "Flight controller", ""); text(1085, 530, "ArduPilot and", 13, SOFT, "middle"); text(1085, 547, "hybrid.lua", 13, SOFT, "middle")
sig = lambda *p: a(f'<path d="M{"L".join(f"{x} {yy}" for x, yy in p)}" stroke="{INK}" stroke-width="1.500" stroke-dasharray="6 4" fill="none"/>')
sig((1010, 470), (mx + 16, 470)); sig((1010, 550), (mx + 16, 550)); sig((1040, 570), (1040, 690), (mx + 44, 690)); text(mx + 54, 683, "gimbal, 2 servos", 13)
sig((1070, 570), (1070, 760), (mx + 44, 760)); text(mx + 54, 753, "igniter", 13)
sig((tx + tw, 360), (1085, 360), (1085, 440)); text(910, 352, "tank pressure, temperature", 13)
sig((1130, 570), (1130, 800), (mx + 34, 800)); text(mx + 54, 818, "chamber pressure", 13)
line(tx + tw - 2, 270, 1000, 270, INK, 2); valve(945, 270, 11); box(1000, 246, 160, 48, "2 roll jets", f"{E['roll']['torque']:g} N m, vapour")
sig((945, 282), (945, 320), (1140, 320), (1140, 440))

# 3 Vehicle
vx, base, kk = 1430, 855, .47
text(1215, 148, "C  Test vehicle, simulated", 19, bold=True); text(1215, 170, "no propellers, about 5 kg at lift-off", 14, SOFT)
Y = lambda mm: base - mm * kk
line(1225, base, 1640, base, INK, 3)
poly([(vx - 24, Y(330)), (vx - 24, Y(1250)), (vx - 14, Y(1370)), (vx, Y(1420)), (vx + 14, Y(1370)), (vx + 24, Y(1250)), (vx + 24, Y(330))], "#f3f4f3")
for s in (-1, 1): poly([(vx + s * 24, Y(335)), (vx + s * 52, Y(335)), (vx + s * 52, Y(400)), (vx + s * 24, Y(470))], "#ffd9cc"); line(vx + s * 29, Y(340), vx + s * 29, Y(840), SOFT, 2, "6 5")
for s in (-1, 1): line(vx + s * 24, Y(420), vx + s * 202, base, INK, 6); line(vx + s * 24, Y(330), vx + s * 110, Y(190), INK, 3); line(vx + s * 190, base, vx + s * 214, base, INK, 7)
a(f'<g transform="rotate(7 {vx} {Y(330)})">'); rect(vx - 19, Y(335), 38, Y(190) - Y(335), "#cfd4d2"); poly([(vx - 14, Y(190)), (vx - 4, Y(155)), (vx + 4, Y(155)), (vx + 14, Y(190))], "#3b4245"); poly([(vx - 5, Y(153)), (vx - 12, Y(40)), (vx + 12, Y(40)), (vx + 5, Y(153))], "#ffd9cc", RED, 1); a("</g>")
a(f'<path d="M{vx - 24} {Y(110)}a150 150 0 0 0 48 0" stroke="{RED}" stroke-width="2" fill="none"/>'); text(vx + 62, Y(95), f"± {E['gimbal']['angle']:g}°", 16, RED, bold=True)
a(f'<rect x="{vx - 17}" y="{Y(800)}" width="34" height="{Y(480) - Y(800)}" rx="14" fill="#ffd9cc" stroke="{INK}" stroke-width="2"/>')
for h, s in ((1300, "GPS"), (1160, "parachute"), (1000, "flight computer, battery"), (900, "roll jets"), (640, "N2O tank"), (440, "valves"), (380, "gimbal")):
    far = 40 if h < 500 else 0
    line(vx + 6, Y(h), vx + 44 + far, Y(h), SOFT, 1); text(vx + 50 + far, Y(h) + 5, s, 14)
vdim(1262, Y(1420), base, "1.4 m"); line(1255, Y(1420), vx - 4, Y(1420), SOFT, .8)
hdim(vx - 202, vx + 202, base + 26, "legs 0.86 m, dashed: folded", False)

# 4 Parts, figures, title block
yb = 925; line(24, yb, W - 24, yb)
text(56, yb + 34, "Parts in section A", 16, bold=True)
for i, s in enumerate(("Injector plate", "Gimbal ring, two axes", "Pre-chamber with igniter", f"Solid fuel, {g['fuel']}, single port", "Chamber wall with liner", "Post-chamber", "Graphite nozzle")):
    x, yy = 56 + (i // 4) * 270, yb + 62 + (i % 4) * 32; ball(x + 13, yy, i + 1); text(x + 36, yy + 5, s, 15)
line(600, yb, 600, H - 24)
text(630, yb + 34, "Calculated figures, sea level", 16, bold=True)
rows = json.loads((HERE / "figures.json").read_text())
for i, (n, v) in enumerate(rows): x, yy = 630 + (i // 4) * 275, yb + 66 + (i % 4) * 30; text(x, yy, n, 15, SOFT); text(x + 250, yy, v, 15, INK, "end", True)
line(1195, yb, 1195, H - 24)
text(1225, yb + 34, "HopLab", 22, INK, bold=True); text(1225, yb + 58, "Open research into self-landing rockets", 14, SOFT)
for i, s in enumerate(("Drawing generated from engine.json", "Inspired by Colibri, Gruyère Space Program", "Hardware licence CERN-OHL-S 2.0", "github.com/JonathanHuettmann/hoplab")): text(1225, yb + 92 + i * 23, s, 14)
text(1225, yb + 196, "Nitrous oxide can explode. Tests only on a", 14, RED, bold=True); text(1225, yb + 215, "proper stand, with experts and at a distance.", 14, RED, bold=True)
a("</svg>")
(HERE / "concept.svg").write_text("\n".join(o))
(HERE.parents[2] / "site/static/engine.svg").write_text("\n".join(o))  # for the website
