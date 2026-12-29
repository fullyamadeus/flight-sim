#!/usr/bin/env python3
"""
Builds the exterior model of a missile and its pylon for the game.

    python3 tools/weapons/build_missile.py r27r

Reads the published size from data/weapons/<id>.json and writes data/weapons/<id>/<id>.glb with
three meshes: 'full', 'lite' (fewer triangles) and 'pylon'. Made for this project from nothing but
that size; the places and outlines of the fins are ESTIMATED from photographs. Needs numpy.
Frame: x right, y up, z aft, metres; origin on the axis at half the length, fins as an X.
"""
import json, math, struct, sys
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
ID = sys.argv[1] if len(sys.argv) > 1 else 'r27r'
data = json.loads((ROOT / f'data/weapons/{ID}.json').read_text())
L, D, SPAN, FIN = (data['size'][k]['v'] for k in ('length', 'diameter', 'span', 'finSpan'))
MOUNT_Y = data['mount']['position']['v'][1]
WING_Y = -0.095                                    # underside of the wing at the pylon, just inside it, aircraft model frame
R = D / 2

# Linear colours (ESTIMATED): light grey body, warm grey radome, darker fins, dark metal at the nozzle.
BODY, RADOME, FINS, METAL, BAND, PYLON = (.50, .52, .52), (.44, .43, .39), (.36, .38, .39), (.05, .05, .05), (.16, .17, .17), (.29, .33, .35)

# Fins: (z of the root's front and back, z of the tip's front and back) from the nose, and half span. ESTIMATED outlines.
FINSETS = [
    ((.86, 1.10), (.99, 1.10), .20),               # small fixed ones behind the radome
    ((1.72, 1.90), (1.60, 2.04), FIN / 2),         # movable fins, wider outside than at the root
    ((3.28, 3.92), (3.72, 3.92), SPAN / 2),        # wings at the tail
]


class Buf:
    def __init__(s): s.p, s.n, s.c, s.i = [], [], [], []

    def quad(s, pts, col, normals=None):
        """Three or four corners, counter-clockwise from outside."""
        pts = [np.array(p, float) for p in pts]
        if normals is None:
            n = np.cross(pts[1] - pts[0], pts[2] - pts[0]); normals = [n / np.linalg.norm(n)] * len(pts)
        b = len(s.p); s.p += pts; s.n += list(normals); s.c += [col] * len(pts)
        for k in range(1, len(pts) - 1): s.i += [b, b + k, b + k + 1]


def body(b, sides, nose):
    """Turned body: a pointed radome, a cylinder with two dark seams, the nozzle."""
    prof = [(R * math.sin(math.pi / 2 * (k / nose)) ** .8, .62 * (k / nose) ** 1.25, RADOME) for k in range(nose + 1)]
    prof[0] = (0, 0, RADOME)
    rings = [(prof[k], prof[k + 1]) for k in range(nose)]
    seams = [(.62, .65), (1.42, 1.44), (2.30, 2.32)] if nose > 4 else [(.62, .65)]
    z = .62
    for a, e in seams:
        if a > z: rings.append(((R, z, BODY), (R, a, BODY)))
        rings.append(((R, a, BAND), (R, e, BAND))); z = e
    rings += [((R, z, BODY), (R, L - .06, BODY)), ((R, L - .06, METAL), (R * .86, L, METAL)), ((R * .86, L, METAL), (R * .5, L - .12, METAL)), ((R * .5, L - .12, METAL), (0, L - .12, METAL))]
    for (r0, z0, c), (r1, z1, _) in rings:
        d = np.array([z1 - z0, -(r1 - r0)]); d /= np.linalg.norm(d)      # outward: radial, along z
        for k in range(sides):
            a0, a1 = (2 * math.pi * (k + o) / sides for o in (0, 1))
            at = lambda r, a, z: (r * math.cos(a), r * math.sin(a), z - L / 2)
            nn = lambda a: np.array([d[0] * math.cos(a), d[0] * math.sin(a), d[1]])
            pts, ns = [at(r0, a0, z0), at(r0, a1, z0), at(r1, a1, z1), at(r1, a0, z1)], [nn(a0), nn(a1), nn(a1), nn(a0)]
            keep = [m for m in range(4) if not ((r0 == 0 and m == 1) or (r1 == 0 and m == 3))]
            b.quad([pts[m] for m in keep], c, [ns[m] for m in keep])


def fins(b, solid):
    for (r0, r1), (t0, t1), half in FINSETS:
        for k in range(4):
            a = math.pi / 4 + k * math.pi / 2
            u, v = np.array([math.cos(a), math.sin(a), 0]), np.array([-math.sin(a), math.cos(a), 0])
            z = lambda q: np.array([0, 0, q - L / 2])
            lo, hi = u * (R * .9), u * half
            A, B, C, E = lo + z(r0), lo + z(r1), hi + z(t1), hi + z(t0)      # front root, back root, back tip, front tip
            if solid:                                                      # a flat hexagon: sharp in front and behind
                w = v * .007; M0, M1 = (A * .6 + B * .4), (E * .6 + C * .4)
                for s in (1, -1):
                    f = [[A, E, M1 + w * s * .5, M0 + w * s], [M0 + w * s, M1 + w * s * .5, C, B]]
                    for q in f: b.quad(q if s < 0 else q[::-1], FINS)
                b.quad([E, C, M1 + w * .5], FINS); b.quad([C, E, M1 - w * .5], FINS)
            else:
                b.quad([A, E, C, B], FINS); b.quad([B, C, E, A], FINS)


def pylon(b):
    """Below the wing down to the missile: a slim body with a sloping front, and the rail. Own frame: that of the missile."""
    top, rail, bot = WING_Y - MOUNT_Y, R + .07, R + .005
    def prism(outline, half, col):
        """outline: (z, y) counter-clockwise seen from the left side (z to the right, y up)."""
        n = len(outline)
        b.quad([(-half, y, z) for z, y in outline], col); b.quad([(half, y, z) for z, y in outline[::-1]], col)
        for k in range(n):
            (z0, y0), (z1, y1) = outline[k], outline[(k + 1) % n]
            b.quad([(-half, y1, z1), (-half, y0, z0), (half, y0, z0), (half, y1, z1)], col)
    prism([(-.55, rail), (1.62, rail), (1.78, top), (.62, top), (-.20, rail + .16)], .055, PYLON)
    prism([(-.80, bot), (1.66, bot), (1.66, rail), (-.62, rail)], .042, PYLON)


bufs = {'full': Buf(), 'lite': Buf(), 'pylon': Buf()}
body(bufs['full'], 20, 7); fins(bufs['full'], True)
body(bufs['lite'], 8, 3); fins(bufs['lite'], False)
pylon(bufs['pylon'])

raw, views, accs, meshes = bytearray(), [], [], []


def acc(a, ct, ty, target, **extra):
    while len(raw) % 4: raw.append(0)
    views.append({'buffer': 0, 'byteOffset': len(raw), 'byteLength': a.nbytes, 'target': target}); raw.extend(a.tobytes())
    accs.append({'bufferView': len(views) - 1, 'componentType': ct, 'count': len(a), 'type': ty, **extra}); return len(accs) - 1


for name, b in bufs.items():
    p = np.array(b.p, np.float32); c = np.ones((len(b.c), 4), np.float32); c[:, :3] = b.c
    meshes.append({'name': name, 'primitives': [{'attributes': {
        'POSITION': acc(p, 5126, 'VEC3', 34962, min=p.min(0).tolist(), max=p.max(0).tolist()), 'NORMAL': acc(np.array(b.n, np.float32), 5126, 'VEC3', 34962),
        'COLOR_0': acc((c * 255).round().astype(np.uint8), 5121, 'VEC4', 34962, normalized=True)}, 'indices': acc(np.array(b.i, np.uint16), 5123, 'SCALAR', 34963), 'material': 0}]})
    print(name, len(b.i) // 3, 'triangles, size', np.round(p.max(0) - p.min(0), 3))
while len(raw) % 4: raw.append(0)
js = json.dumps({'asset': {'version': '2.0', 'generator': 'build_missile.py'}, 'scene': 0, 'scenes': [{'nodes': [0, 1, 2]}], 'nodes': [{'name': n, 'mesh': i} for i, n in enumerate(bufs)],
                 'meshes': meshes, 'materials': [{'name': 'weapon', 'pbrMetallicRoughness': {'roughnessFactor': .55, 'metallicFactor': 0}}],
                 'accessors': accs, 'bufferViews': views, 'buffers': [{'byteLength': len(raw)}]}, separators=(',', ':')).encode()
js += b' ' * (-len(js) % 4)
out = ROOT / f'data/weapons/{ID}/{ID}.glb'
out.parent.mkdir(exist_ok=True)
out.write_bytes(struct.pack('<III', 0x46546C67, 2, 28 + len(js) + len(raw)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(raw), 0x004E4942) + bytes(raw))
print(out.relative_to(ROOT), out.stat().st_size, 'bytes')
