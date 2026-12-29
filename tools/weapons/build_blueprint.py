#!/usr/bin/env python3
"""
Draws the blueprint of a weapon's document from the game's own models.

    python3 tools/weapons/build_blueprint.py r27r <PTSansNarrow-Regular.ttf>

Writes data/weapons/<id>/blueprint.svg: the missile from the side and from the front, turned so that its
fins stand upright and their span is seen in full, and the aircraft from the front with both missiles.
Same method, font and look as tools/mig29a/build_blueprint.py. The dimension lines are drawn on the model
and carry the published figures; the script prints how far the model is from them. Labels are decoration.
"""
import json, sys
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'mig29a'))
import build_blueprint as bp

NAMES = {'r27r': ('Р-27Р', 'Ракета класса «воздух-воздух»')}
W, H = bp.W, bp.H


def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    wid, font = sys.argv[1:]
    data = json.loads((bp.ROOT / f'data/weapons/{wid}.json').read_text())
    glb, size, mount = bp.ROOT / f'data/weapons/{wid}/{wid}.glb', data['size'], np.array(data['mount']['position']['v'])
    title, kind = NAMES[wid]
    ru = lambda v, n=2: f'{v:.{n}f}'.replace('.', ',') + ' м'
    s = bp.Sheet(font)
    num = lambda v: f'{v:.1f}'.rstrip('0').rstrip('.')

    def draw(P, F, view, x0, y0, scale, name):
        n, faces = bp.edges(P, F)
        c = bp.chains(bp.lines(P, F, n, faces, bp.VIEWS[view]))
        d = ''.join('M' + 'L'.join(f'{num(x0 + x * scale)} {num(y0 - y * scale)}' for x, y in p) for p in c)
        s.path(d, 1.15, f' id="{name}"')
        print(name, len(c), 'lines', len(d) // 1024, 'KB')

    # The aircraft with its missiles, seen from the front.
    P, F = bp.load()
    parts = [(P, F)]
    for mesh in (0, 2):
        p, f = bp.load(glb, mesh)
        for side in (1, -1): parts.append((p + mount * [side, 1, 1], f))
    base = np.cumsum([0] + [len(p) for p, _ in parts])
    bp.EPS = .02
    A, lo = np.vstack([p for p, _ in parts]), P.min(0)
    cx, cy, k = 610, 830, 92.0
    draw(A, np.vstack([f + b for (_, f), b in zip(parts, base)]), 'front', cx, cy, k, 'aircraft')
    s.line((60, cy - lo[1] * k), (1160, cy - lo[1] * k), w=.7, extra=' stroke-dasharray="14 5"')

    # The missile, much larger. Finer steps, since it is small.
    bp.PX, bp.EPS, bp.SHORTEST, bp.JOIN, bp.WELD = 900, .004, .012, 900, .0002
    P, F = bp.load(glb, 0)
    c = np.sqrt(.5)
    P = P @ np.array([[c, c, 0], [-c, c, 0], [0, 0, 1]])
    lo, hi = P.min(0), P.max(0)
    tail = P[P[:, 2] > size['length']['v'] / 2 - .7]
    for name, got in (('length', hi[2] - lo[2]), ('finSpan', hi[1] - lo[1]), ('span', np.ptp(tail[:, 1]))):
        print(f"{name}: model {got:.3f} m, published {size[name]['v']} m")
    k, x0, xf, y0 = 335.0, 790, 1720, 262
    draw(P, F, 'side', x0, y0, k, 'side'); draw(P, F, 'front', xf, y0, k, 'front')
    half = size['length']['v'] / 2 * k
    s.across(x0 - half, x0 + half, 492, y0 + 12, y0 + size['span']['v'] / 2 * k + 6, 'Длина ' + ru(size['length']['v']))
    r = size['diameter']['v'] / 2 * k
    s.up(y0 - r, y0 + r, x0 - half - 34, x0 - half + 250, x0 - half + 250, 'Ø ' + ru(size['diameter']['v']))
    fin, wing = size['finSpan']['v'] / 2 * k, size['span']['v'] / 2 * k
    zf = x0 - half + 2.04 * k
    s.up(y0 - fin, y0 + fin, zf + 150, zf + 4, zf + 4, ru(size['finSpan']['v']))
    s.up(y0 - wing, y0 + wing, x0 + half + 44, x0 + half - .15 * k, x0 + half - .15 * k, ru(size['span']['v'], 3))
    s.line((x0 - half - 20, y0), (x0 + half + 20, y0), w=.7, extra=' stroke-dasharray="26 5 4 5"')
    s.line((xf - fin - 14, y0), (xf + fin + 14, y0), w=.7, extra=' stroke-dasharray="26 5 4 5"')
    s.line((xf, y0 - fin - 14), (xf, y0 + fin + 14), w=.7, extra=' stroke-dasharray="26 5 4 5"')
    for t, x, y in (('Вид сбоку', x0, 66), ('Вид спереди', xf, 66), ('Размещение на самолёте', cx, 560)): s.text(t, x, y, 30)

    s.line((40, 24), (W - 24, 24), (W - 24, H - 24), (40, H - 24), (40, 24), w=2.2)
    tx, ty, tw = W - 24 - 700, H - 24 - 210, 700
    s.line((tx, H - 24), (tx, ty), (tx + tw, ty), w=2.2)
    s.line((tx, ty + 84), (tx + tw, ty + 84), w=1.2); s.line((tx, ty + 147), (tx + tw, ty + 147), w=1.2)
    s.line((tx + 350, ty + 84), (tx + 350, H - 24), w=1.2)
    s.text(f'{title}. {kind}', tx + tw / 2, ty + 54, 32)
    s.text('Общий вид', tx + 175, ty + 126, 30); s.text('Размеры в метрах', tx + 525, ty + 126, 28)
    s.text('Лист 1', tx + 175, ty + 189, 28); s.text('Листов 1', tx + 525, ty + 189, 28)

    grid = ''.join(f'M{x} 0V{H}' for x in range(40, W, 47)) + ''.join(f'M0 {y}H{W}' for y in range(24, H, 47))
    out = bp.ROOT / f'data/weapons/{wid}/blueprint.svg'
    out.write_text(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" role="img">'
                   '<!-- Made by tools/weapons/build_blueprint.py from the game\'s models; the aircraft is GPL-3.0-or-later, see CREDITS.md. -->'
                   '<style>.t{fill:#dbe7f2;stroke:none}.b{fill:#dbe7f2}</style>'
                   f'<rect width="{W}" height="{H}" fill="#12305a"/><path d="{grid}" stroke="#1b3d6c" stroke-width="1"/>'
                   '<g fill="none" stroke="#dbe7f2" stroke-linecap="round" stroke-linejoin="round">' + '\n'.join(s.out) + '</g></svg>\n')
    print(out.relative_to(bp.ROOT), out.stat().st_size // 1024, 'KB')


main()
