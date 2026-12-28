#!/usr/bin/env python3
"""Builds sr71.glb from the FlightGear Lockheed-SR71 by Emmanuel Baranger (GPL, version 2 text in its folder).
usage: python3 -I tools/sr71/build_sr71.py <Lockheed-SR71 folder> <out dir>
Source: https://svn.code.sf.net/p/flightgear/fgaddon/trunk/Aircraft/Lockheed-SR71
Needs: numpy pillow. Output frame: x right, y up, z aft (nose = -z), metres.

Two meshes, one draw call each: `full` and `lite` (without probe and inner ducts, coarser creases do not matter there).
Left out, because the aircraft is only seen in flight: wheels, struts, brake chute, cockpit interior, pilots.
"""
import io, json, math, os, struct, sys
import numpy as np
from PIL import Image
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'mig29a'))
from ac import load, flat  # noqa: E402

SRC, OUT = sys.argv[1], sys.argv[2]
ac = lambda v: np.array([-v[2], v[1], v[0]])                  # AC3D (aft, up, left) -> ours
SKIN = ['Cone', 'aileronD', 'aileronG', 'cockpit', 'cockpit2', 'derive', 'directionD', 'directionG', 'fuselage', 'moteurs',
        'porteD2', 'porteG2', 'porteparaD', 'porteparaG', 'profondeurD', 'profondeurG']
GLASS = ['vitre0', 'vitres']
DETAIL = ['nez', 'trous']                                     # probe; inside of inlets, nozzles and bays
CREASE = 40
# Tint of parts that the texture does not darken enough: the canopy is opaque dark glass, since nothing is inside.
TINT = {'vitre0': (.16, .18, .20), 'vitres': (.16, .18, .20)}
RUDDER_DEG = -6                                               # held against the dead engine; ESTIMATED


def rudder(p):
    """Turns the all-moving fins about their root: trailing edges to the left, because the dead right engine lets the left one push the nose to the right."""
    a = math.radians(RUDDER_DEG); c = np.array([math.copysign(3.75, p[0]), 0, 12.4])
    q = p - c
    return c + np.array([q[0] * math.cos(a) + q[2] * math.sin(a), q[1], -q[0] * math.sin(a) + q[2] * math.cos(a)])


mats, root = load(os.path.join(SRC, 'Models', 'sr71.ac'))
parts = {n: (V, S) for n, _, _, V, S, _ in flat(root)}
_, ai = load(os.path.join(SRC, 'AI', 'Aircraft', 'Lockheed-SR71', 'Models', 'sr71.ac'))
parts['doors'] = next((V, S) for n, _, _, V, S, _ in flat(ai) if n == 'portesfermees')   # the main model has its outer doors open


def build(names):
    b = dict(p=[], n=[], u=[], c=[], i=[]); seen = {}
    for name in names:
        V, S = parts[name]; P = [ac(v) for v in V]
        if name.startswith('direction'): P = [rudder(p) for p in P]
        key = lambda i: tuple(np.round(P[i], 4)); faces, near = [], {}
        for fl, _, r in S:
            if fl & 15 or len(r) < 3: continue
            q = [P[x[0]] for x in r]; n = np.zeros(3)
            for s, t in zip(q, q[1:] + q[:1]): n += np.cross(s, t)
            L = np.linalg.norm(n)
            if L < 1e-10: continue
            f = (r, n / L, L); faces.append(f)
            for x in r: near.setdefault(key(x[0]), []).append(f)
        cc = math.cos(math.radians(CREASE)); t = TINT.get(name, (1, 1, 1))
        for r, n, _ in faces:
            ids = []
            for vi, u, v in r:
                nn = sum(g[1] * g[2] for g in near[key(vi)] if g[1] @ n > cc); nn = nn / np.linalg.norm(nn)
                k = (*np.round(P[vi], 4), *np.round(nn, 2), round(u, 4), round(v, 4), t)
                if k not in seen:
                    seen[k] = len(b['p']); b['p'].append(P[vi]); b['n'].append(nn); b['u'].append((u, 1 - v)); b['c'].append(t)
                ids.append(seen[k])
            for a in range(1, len(ids) - 1): b['i'] += [ids[0], ids[a], ids[a + 1]]
    for x in (-4.205, 4.205): disc(b, x)
    return b


def disc(b, x, n=20):
    """The turbine at the bottom of each nozzle as one flat picture instead of 1,440 triangles; without it one sees through the nacelle."""
    c = len(b['p'])
    for i in range(n + 1):                                    # the texture has the turbine's face at (.3105, .9375), radius .06
        r = 0 if i == n else 1; a = 2 * math.pi * i / n; u, v = r * math.cos(a), r * math.sin(a)
        b['p'].append(np.array([x + .84 * u, -.372 + .84 * v, 11.9])); b['n'].append(np.array([0, 0, 1.])); b['u'].append((.3105 + .058 * u, .9375 + .058 * v)); b['c'].append((.5, .5, .5))
    for i in range(n): b['i'] += [c + n, c + i, c + (i + 1) % n]


buf = {'full': build(SKIN + ['doors'] + GLASS + DETAIL), 'lite': build(SKIN + ['doors'] + GLASS)}
tex = Image.open(os.path.join(SRC, 'Models', 'texture.png')).convert('RGB')

bin_, views, accs = bytearray(), [], []
def view(b, target=None):
    while len(bin_) % 4: bin_.append(0)
    views.append({'buffer': 0, 'byteOffset': len(bin_), 'byteLength': len(b), **({'target': target} if target else {})}); bin_.extend(b); return len(views) - 1
def acc(a, ct, ty, target=34962, norm=False, mm=False):
    d = {'bufferView': view(a.tobytes(), target), 'componentType': ct, 'count': len(a), 'type': ty}
    if norm: d['normalized'] = True
    if mm: d['min'] = a.min(0).tolist(); d['max'] = a.max(0).tolist()
    accs.append(d); return len(accs) - 1
meshes = []
for name, b in buf.items():
    c = np.ones((len(b['c']), 4), np.float32); c[:, :3] = b['c']
    meshes.append({'name': name, 'primitives': [{'attributes': {
        'POSITION': acc(np.array(b['p'], np.float32), 5126, 'VEC3', mm=True), 'NORMAL': acc(np.array(b['n'], np.float32), 5126, 'VEC3'),
        'TEXCOORD_0': acc(np.array(b['u'], np.float32), 5126, 'VEC2'), 'COLOR_0': acc((c * 255).astype(np.uint8), 5121, 'VEC4', norm=True)},
        'indices': acc(np.array(b['i'], np.uint16), 5123, 'SCALAR', 34963), 'material': 0}]})
out = io.BytesIO(); tex.save(out, 'JPEG', quality=88, subsampling=0)
g = {'asset': {'version': '2.0', 'generator': 'build_sr71.py', 'copyright': 'Emmanuel Baranger, GPL-2.0'},
     'scene': 0, 'scenes': [{'nodes': [0, 1]}], 'nodes': [{'name': n, 'mesh': i} for i, n in enumerate(buf)], 'meshes': meshes,
     'materials': [{'name': 'skin', 'doubleSided': True, 'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}, 'roughnessFactor': .5, 'metallicFactor': 0}}],
     'textures': [{'source': 0, 'sampler': 0}], 'samplers': [{'magFilter': 9729, 'minFilter': 9987}],
     'images': [{'bufferView': view(out.getvalue()), 'mimeType': 'image/jpeg'}], 'accessors': accs, 'bufferViews': views, 'buffers': [{'byteLength': 0}]}
while len(bin_) % 4: bin_.append(0)
g['buffers'][0]['byteLength'] = len(bin_); js = json.dumps(g, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4)
path = os.path.join(OUT, 'sr71.glb')
open(path, 'wb').write(struct.pack('<III', 0x46546C67, 2, 28 + len(js) + len(bin_)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(bin_), 0x004E4942) + bytes(bin_))
for k, b in buf.items():
    p = np.array(b['p']); print(k, len(b['i']) // 3, 'triangles, size', np.round(p.max(0) - p.min(0), 2), 'from', np.round(p.min(0), 2))
print(os.path.getsize(path), 'bytes')
