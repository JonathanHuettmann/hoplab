# SPDX-License-Identifier: GPL-3.0-or-later
"""Draws the HopLab logo and icon: python3 logo.py <archivo.woff2>, needs fonttools and brotli.

The H is the marking of a landing pad, and the rocket stands on its bar. In the wordmark the symbol is the first letter.
Rules (corporate identity of mainly.design): square corners, one accent colour, never on a red area, no outline, no shadow.
The letters are Archivo (SIL Open Font License), converted to paths."""
import os, sys
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen

RED, INK, WHITE = '#fe3a04', '#201e1d', '#ffffff'
HERE = os.path.dirname(os.path.abspath(__file__))
PUBLIC = os.path.join(HERE, '..', 'web', 'public')

# On a grid of 32: H from 4 to 28 and 5 to 30, the nose reaches 1.5
H = 'M4 5h5.500v15h13V5H28v25h-5.500v-5.500h-13V30H4z'
ROCKET = 'M16 1.500c2.400 2.700 3.200 5.300 3.200 8v5l2.800 5.500h-3.200l-1.300-2.600h-3l-1.300 2.600H10l2.800-5.500v-5c0-2.700.8-5.300 3.200-8z'

def svg(name, box, body, title='HopLab', folder=HERE):
    with open(os.path.join(folder, name), 'w') as f:
        f.write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{box}" role="img" aria-label="{title}">{body}</svg>\n')

def symbol(ink, rocket=RED):
    lift = ' transform="translate(0 -1.2)"' if rocket == ink else ''  # one colour: a gap keeps rocket and bar apart
    return f'<path d="{H}" fill="{ink}"/><path d="{ROCKET}" fill="{rocket}"{lift}/>'

def letters(font_file, cap, x):
    """Outlines of "opLab" with capitals as high as the H, starting at x."""
    font = instantiateVariableFont(TTFont(font_file), {'wght': 760, 'wdth': 96} if len(TTFont(font_file)['fvar'].axes) > 1 else {'wght': 760})
    glyphs, cmap = font.getGlyphSet(), font.getBestCmap()
    b = BoundsPen(glyphs); glyphs[cmap[ord('H')]].draw(b)
    k, out = cap / b.bounds[3], []
    for c in 'opLab':
        g, box, pen = glyphs[cmap[ord(c)]], BoundsPen(glyphs), SVGPathPen(glyphs, ntos=lambda v: f'{v:.2f}'.rstrip('0').rstrip('.'))
        g.draw(TransformPen(pen, (k, 0, 0, -k, x, 30)))
        out.append(pen.getCommands()); x += g.width * k - .25
    return ''.join(out), x

if __name__ == '__main__':
    path, end = letters(sys.argv[1], 25, 29.2)
    box = f'4 0 {end - 4:.1f} 38'
    for name, ink, rocket in (('logo', INK, RED), ('logo-on-dark', WHITE, RED), ('logo-one-colour', INK, INK)):
        for folder in [HERE] + [PUBLIC] * (name == 'logo-on-dark'):  # the header of the program shows this one
            svg(name + '.svg', box, symbol(ink, rocket) + f'<path d="{path}" fill="{ink}"/>', folder=folder)
    svg('symbol.svg', '0 0 32 32', symbol(INK)); svg('symbol-on-dark.svg', '0 0 32 32', symbol(WHITE))
    tile = lambda s: f'<rect width="32" height="32" fill="{INK}"/><g transform="translate({16 - 16 * s:.2f} {16 - 15.75 * s:.2f}) scale({s})">{symbol(WHITE)}</g>'
    svg('icon.svg', '0 0 32 32', tile(.86), folder=PUBLIC)
