#!/usr/bin/env python3
"""
Draws the blueprint of the technical file from the game's own exterior model.

    python3 tools/mig29a/build_blueprint.py <PT_Sans-Narrow-Web-Regular.ttf>

Writes data/aircraft/mig29a-file/blueprint.svg: side, top and front view in true
parallel projection, all at one scale, gear down, canopy closed (the rest pose of the
model). It draws silhouettes, open borders and sharp edges, and leaves out every part
of a line that lies behind something. Needs numpy and fontTools. The font (SIL OFL,
fonts.google.com/specimen/PT+Sans+Narrow) is only used for its letter shapes, which are
written as curves, so the picture needs no font.

The dimension lines are drawn on the model and carry the published figures from
data/aircraft/mig29a-file.json and mig29a.json. The script prints how far the model is
from them; the drawing is never stretched.
"""
import json, struct, sys
from pathlib import Path
import numpy as np
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[2]
GLB = ROOT / 'data/aircraft/mig29a-exterior/mig29a.glb'
OUT = ROOT / 'data/aircraft/mig29a-file/blueprint.svg'
W, H = 1920, 1080
SCALE = 47.0            # drawing units per metre
CREASE = np.cos(np.radians(38))
PX = 120                # depth buffer, pixels per metre
EPS = 0.035             # m a line may lie behind the surface beside it and still count as on it
SHORTEST = 0.05         # m; shorter leftovers are not drawn


JOIN = 125              # ends this close (1/125 m) are one point
WELD = 0.002            # m


def load(glb=GLB, mesh=0):
    """Welded vertices and triangles, without decals."""
    b = glb.read_bytes()
    n = struct.unpack('<I', b[12:16])[0]
    j = json.loads(b[20:20 + n])
    data = b[28 + n:]

    def acc(i):
        a = j['accessors'][i]; v = j['bufferViews'][a['bufferView']]
        dt = {5126: 'f4', 5123: 'u2', 5125: 'u4', 5121: 'u1'}[a['componentType']]
        k = {'VEC3': 3, 'SCALAR': 1, 'VEC2': 2, 'VEC4': 4}[a['type']]
        assert 'byteStride' not in v
        return np.frombuffer(data, dt, a['count'] * k, v.get('byteOffset', 0) + a.get('byteOffset', 0)).reshape(-1, k)
    P, F = [], []
    base = 0
    for p in j['meshes'][mesh]['primitives']:
        if j['materials'][p['material']]['name'] == 'decals':
            continue
        v = acc(p['attributes']['POSITION']).astype(float)
        P.append(v); F.append(acc(p['indices']).reshape(-1, 3).astype(int) + base); base += len(v)
    P, F = np.vstack(P), np.vstack(F)
    _, first, inv = np.unique(np.round(P / WELD).astype(int), axis=0, return_index=True, return_inverse=True)
    F = inv.ravel()[F]
    F = F[(F[:, 0] != F[:, 1]) & (F[:, 1] != F[:, 2]) & (F[:, 0] != F[:, 2])]
    return P[first], np.unique(F, axis=0)


# page right, page up, towards the viewer
VIEWS = {
    'side': np.array([[0, 0, 1], [0, 1, 0], [-1, 0, 0]], float),   # from the left, nose to the left
    'top': np.array([[0, 0, 1], [1, 0, 0], [0, 1, 0]], float),
    'front': np.array([[-1, 0, 0], [0, 1, 0], [0, 0, -1]], float),
}


def depth_buffer(q, F, lo, size):
    z = np.full(size[::-1], -1e9)
    p = np.column_stack([(q[:, :2] - lo) * PX, q[:, 2]])
    for a, b, c in p[F]:
        x0, x1 = int(max(0, np.floor(min(a[0], b[0], c[0])))), int(min(size[0] - 1, np.ceil(max(a[0], b[0], c[0]))))
        y0, y1 = int(max(0, np.floor(min(a[1], b[1], c[1])))), int(min(size[1] - 1, np.ceil(max(a[1], b[1], c[1]))))
        den = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
        if abs(den) < 1e-9:
            continue
        X, Y = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        u = ((X - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (Y - a[1])) / den
        v = ((b[0] - a[0]) * (Y - a[1]) - (X - a[0]) * (b[1] - a[1])) / den
        m = (u >= -1e-6) & (v >= -1e-6) & (u + v <= 1 + 1e-6)
        d = a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2])
        part = z[y0:y1 + 1, x0:x1 + 1]
        part[m] = np.maximum(part[m], d[m])
    return z


def edges(P, F):
    n = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])
    n /= np.linalg.norm(n, axis=1)[:, None] + 1e-15
    faces = {}
    for i, f in enumerate(F):
        for a, b in ((f[0], f[1]), (f[1], f[2]), (f[2], f[0])):
            faces.setdefault((min(a, b), max(a, b)), []).append((i, a < b))
    return n, faces


def lines(P, F, n, faces, M):
    """Visible pieces of the lines worth drawing, as pairs of page points in metres."""
    q = P @ M.T
    lo = q[:, :2].min(0) - 0.1
    size = tuple(np.ceil((q[:, :2].max(0) + 0.1 - lo) * PX).astype(int) + 1)
    z = depth_buffer(q, F, lo, size)
    # The farthest depth of the pixels around: a line on an outline is not hidden by its own surface.
    far = np.pad(z, 1, constant_values=-1e9)
    far = np.min([far[1 + i:1 + i + z.shape[0], 1 + k:1 + k + z.shape[1]] for i in (-1, 0, 1) for k in (-1, 0, 1)], axis=0)
    facing = n @ M[2]
    facing[np.abs(facing) < 1e-6] = -1e-6       # seen exactly edge-on counts as facing away
    out = []
    for (a, b), fs in faces.items():
        if len(fs) == 2:
            (i, si), (k, sk) = fs
            flip = 1 if si != sk else -1            # winding is not the same everywhere
            fi, fk = facing[i], facing[k] * flip
            if not (fi * fk < 0 and max(abs(fi), abs(fk)) > 0.02) and n[i] @ n[k] * flip > CREASE:
                continue
        pa, pb = q[a], q[b]
        L = np.hypot(*(pb - pa)[:2])
        if L < SHORTEST * 0.08:
            continue
        steps = max(2, int(L * PX / 2) + 1)
        t = np.linspace(0, 1, steps)
        s = pa + (pb - pa) * t[:, None]
        g = np.round((s[:, :2] - lo) * PX).astype(int)
        see = s[:, 2] >= far[g[:, 1], g[:, 0]] - EPS
        start = None
        for m in range(steps + 1):
            if m < steps and see[m]:
                start = m if start is None else start
            elif start is not None:
                if m - 1 > start:
                    out.append((s[start][:2], s[m - 1][:2]))
                start = None
    return out


def chains(segments):
    """Joins the pieces end to end; drops doubles and what is too short to matter."""
    key = lambda p: (round(p[0] * JOIN), round(p[1] * JOIN))
    seen, ends = set(), {}
    for a, b in segments:
        k, m = key(a), key(b)
        if k == m or (k, m) in seen or (m, k) in seen:
            continue
        seen.add((k, m)); ends.setdefault(k, []).append(m); ends.setdefault(m, []).append(k)
    left = {frozenset(s) for s in seen}
    out = []

    def walk(start):
        c = [start]
        while True:
            here = c[-1]
            nxt = [m for m in ends[here] if frozenset((here, m)) in left]
            if not nxt:
                return c
            if len(c) > 1:                                       # straight on where lines meet
                d = np.subtract(here, c[-2]); d = d / np.linalg.norm(d)
                nxt.sort(key=lambda m: -(np.subtract(m, here) @ d) / np.linalg.norm(np.subtract(m, here)))
            left.discard(frozenset((here, nxt[0]))); c.append(nxt[0])
    for k in sorted(ends, key=lambda k: len(ends[k]) != 1):
        while any(frozenset((k, m)) in left for m in ends[k]):
            out.append(np.array(walk(k)) / JOIN)
    return [simplify(c, .75 / JOIN) for c in out if np.hypot(*np.diff(c, axis=0).T).sum() >= SHORTEST]


def simplify(c, tol=0.006):
    """Douglas-Peucker."""
    if len(c) < 3:
        return c
    a, b = c[0], c[-1]
    d = b - a; L = np.hypot(*d)
    r = c - a
    dist = np.abs(r[:, 0] * d[1] - r[:, 1] * d[0]) / L if L > 1e-9 else np.hypot(*r.T)
    i = int(dist.argmax())
    return np.array([a, b]) if dist[i] < tol else np.vstack([simplify(c[:i + 1], tol)[:-1], simplify(c[i:], tol)])


class Sheet:
    def __init__(self, font):
        self.font = TTFont(font); self.glyphs = self.font.getGlyphSet(); self.cmap = self.font.getBestCmap()
        self.upm = self.font['head'].unitsPerEm
        self.out = []

    def path(self, d, w, extra=''):
        self.out.append(f'<path d="{d}" stroke-width="{w}"{extra}/>')

    def line(self, *p, w=1.1, extra=''):
        self.path('M' + 'L'.join(f'{x:.1f} {y:.1f}' for x, y in p), w, extra)

    def text(self, s, x, y, size, anchor='middle', turn=False):
        """Slanted technical lettering as curves; the words stay readable for machines in the label."""
        k = size / self.upm
        adv = [self.glyphs[self.cmap[ord(c)]].width * k + size * 0.05 for c in s]
        w = sum(adv)
        at = {'middle': -w / 2, 'start': 0, 'end': -w}[anchor]
        pen = SVGPathPen(self.glyphs, ntos=lambda v: f'{v:.1f}'.rstrip('0').rstrip('.'))
        for c, a in zip(s, adv):
            m = (k, 0, 0.2 * k, -k, at, 0)
            t = (0, -1, 1, 0) if turn else (1, 0, 0, 1)
            m = (m[0] * t[0] + m[1] * t[2], m[0] * t[1] + m[1] * t[3], m[2] * t[0] + m[3] * t[2], m[2] * t[1] + m[3] * t[3],
                 m[4] * t[0] + x, m[4] * t[1] + y)
            self.glyphs[self.cmap[ord(c)]].draw(TransformPen(pen, m)); at += a
        self.out.append(f'<path class="t" aria-label="{s}" d="{pen.getCommands()}"/>')

    def arrow(self, x, y, dx, dy):
        n = (-dy, dx)
        self.out.append(f'<path class="t" d="M{x:.1f} {y:.1f}L{x + dx * 13 + n[0] * 3:.1f} {y + dy * 13 + n[1] * 3:.1f}L{x + dx * 13 - n[0] * 3:.1f} {y + dy * 13 - n[1] * 3:.1f}Z"/>')

    def across(self, x0, x1, y, from0, from1, label):
        for x, f in ((x0, from0), (x1, from1)):
            self.line((x, f), (x, y + (8 if y > f else -8)), w=0.8)
        self.line((x0, y), (x1, y), w=0.8); self.arrow(x0, y, 1, 0); self.arrow(x1, y, -1, 0)
        self.text(label, (x0 + x1) / 2, y - 8, 26)

    def up(self, y0, y1, x, from0, from1, label):
        for y, f in ((y0, from0), (y1, from1)):
            self.line((f, y), (x + (8 if x > f else -8), y), w=0.8)
        self.line((x, y0), (x, y1), w=0.8); self.arrow(x, y0, 0, 1); self.arrow(x, y1, 0, -1)
        self.text(label, x - 8, (y0 + y1) / 2, 26, turn=True)


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    P, F = load()
    lo, hi = P.min(0), P.max(0)
    flight = json.loads((ROOT / 'data/aircraft/mig29a.json').read_text())
    sheet = json.loads((ROOT / 'data/aircraft/mig29a-file.json').read_text())
    published = {'length': flight['geometry']['length']['v'], 'span': flight['geometry']['span']['v'], 'height': sheet['blueprint']['height']['v']}
    for k, v in (('length', hi[2] - lo[2]), ('span', hi[0] - lo[0]), ('height', hi[1] - lo[1])):
        print(f'{k}: model {v:.2f} m, published {published[k]:.2f} m, {100 * (v / published[k] - 1):+.1f} %')
    ru = lambda v: f'{v:.2f}'.replace('.', ',') + ' м'

    n, faces = edges(P, F)
    s = Sheet(sys.argv[1])
    # Where the model's origin of each view stands on the page.
    at = {'side': (505, 262), 'top': (505, 738), 'front': (1465, 262)}
    for name, M in VIEWS.items():
        c = chains(lines(P, F, n, faces, M))
        x0, y0 = at[name]
        num = lambda v: f'{v:.1f}'.rstrip('0').rstrip('.')
        d = ''.join('M' + 'L'.join(f'{num(x0 + x * SCALE)} {num(y0 - y * SCALE)}' for x, y in p) for p in c)
        s.path(d, 1.15, f' id="{name}"')
        print(name, len(c), 'lines', len(d) // 1024, 'KB')
    ground = 262 - lo[1] * SCALE
    X = lambda v, z: at[v][0] + z * SCALE
    # Dimension lines on the model, figures as published.
    s.across(X('side', lo[2]), X('side', hi[2]), 432, 270, 280, 'Длина ' + ru(published['length']))
    s.across(X('front', lo[0]), X('front', hi[0]), 432, 275, 275, 'Размах крыла ' + ru(published['span']))
    s.up(262 - hi[1] * SCALE, ground, 1140, X('front', -1.9), X('front', -1.9), 'Высота ' + ru(published['height']))
    for v, x in (('side', X('side', lo[2]) - 34), ('front', X('front', lo[0]) + 0)):
        s.line((x, ground), (X(v, hi[2] if v == 'side' else hi[0]) + 10, ground), w=0.7, extra=' stroke-dasharray="14 5"')
    for v, x, y, t in (('side', 505, 98, 'Вид сбоку'), ('front', 1465, 98, 'Вид спереди'), ('top', 170, 500, 'Вид сверху')):
        s.text(t, x, y, 30)
    # Centre lines.
    s.line((X('top', lo[2]) - 26, 738), (X('top', hi[2]) + 26, 738), w=0.7, extra=' stroke-dasharray="26 5 4 5"')
    s.line((1465, 118), (1465, ground + 12), w=0.7, extra=' stroke-dasharray="26 5 4 5"')
    # Scale bar, 0 to 10 m.
    bx, by = 1200, 720
    for i in range(10):
        s.out.append(f'<path d="M{bx + i * SCALE:.1f} {by}h{SCALE}v10h-{SCALE}z" stroke-width="1"{" class=" + chr(34) + "b" + chr(34) if i % 2 == 0 else ""}/>')
    for i in (0, 5, 10):
        s.text(f'{i} м' if i == 10 else str(i), bx + i * SCALE, by - 10, 22)
    # Title block and frame.
    s.line((40, 24), (W - 24, 24), (W - 24, H - 24), (40, H - 24), (40, 24), w=2.2)
    tx, ty, tw = W - 24 - 700, H - 24 - 210, 700
    s.line((tx, H - 24), (tx, ty), (tx + tw, ty), w=2.2)
    s.line((tx, ty + 84), (tx + tw, ty + 84), w=1.2); s.line((tx, ty + 147), (tx + tw, ty + 147), w=1.2)
    s.line((tx + 350, ty + 147), (tx + 350, H - 24), w=1.2)
    s.text('МиГ-29 (изделие 9-12)', tx + tw / 2, ty + 56, 44)
    s.text('Общий вид', tx + 190, ty + 126, 32); s.text('Размеры в метрах', tx + 510, ty + 126, 28)
    s.line((tx + 350, ty + 84), (tx + 350, ty + 147), w=1.2)
    s.text('Лист 1', tx + 175, ty + 189, 28); s.text('Листов 1', tx + 525, ty + 189, 28)

    grid = ''.join(f'M{x} 0V{H}' for x in range(40, W, 47)) + ''.join(f'M0 {y}H{W}' for y in range(24, H, 47))
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" role="img">'
           '<!-- Made by tools/mig29a/build_blueprint.py from the exterior model (GPL-3.0-or-later, see CREDITS.md). -->'
           '<style>.t{fill:#dbe7f2;stroke:none}.b{fill:#dbe7f2}</style>'
           f'<rect width="{W}" height="{H}" fill="#12305a"/><path d="{grid}" stroke="#1b3d6c" stroke-width="1"/>'
           '<g fill="none" stroke="#dbe7f2" stroke-linecap="round" stroke-linejoin="round">' + '\n'.join(s.out) + '</g></svg>\n')
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(svg)
    print(OUT.relative_to(ROOT), len(svg.encode()) // 1024, 'KB')


if __name__ == '__main__':
    main()
