#!/usr/bin/env python3
"""Builds mig29a.glb + mig29a-rig.json from the FlightGear MiG-29 (9-12), GPL-3.0-or-later.
usage: build_mig29.py <MiG-29_9-12 checkout> <out dir> [two-digit number]
Needs: numpy pillow psd-tools opencv-python-headless. Output frame: x right, y up, z aft (nose = -z), metres, model origin."""
import sys, os, json, struct, io, zipfile, math
import xml.etree.ElementTree as ET
import numpy as np
from PIL import Image, ImageChops
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from ac import load, flat
SRC, OUT = sys.argv[1], sys.argv[2]
NUM = sys.argv[3] if len(sys.argv) > 3 else '21'
M = os.path.join(SRC, 'Models') + '/'
DROP = ('MirrorL.Rt', 'MirrorC.Rt', 'MirrorR.Rt')           # mirror rims: 1800 triangles nobody sees
fg = lambda x, y, z: (y, z, x)                               # FlightGear (aft, right, up) -> ours
ac = lambda v: (-v[2], v[1], v[0])                           # AC3D (aft, up, left) -> ours

# ---------------------------------------------------------------- rig
CH = {  # FlightGear property -> channel
 'surface-positions/rudder-pos-norm': 'rudder', 'mig29/systems/CS/Stabilator/left-pos-norm': 'stabL',
 'mig29/systems/CS/Stabilator/right-pos-norm': 'stabR', 'surface-positions/left-aileron-pos-norm': 'aileronL',
 'surface-positions/right-aileron-pos-norm': 'aileronR', 'surface-positions/flap-pos-norm': 'flap',
 'mig29/systems/CS/LERX/pos-norm': 'slat', 'surface-positions/speedbrake-pos-norm': 'airbrake',
 'fdm/jsbsim/fcs/parachute_reef_pos_norm': 'chuteDoor', 'gear/gear[0]/position-norm': 'gearN',
 'gear/gear[1]/position-norm': 'gearL', 'gear/gear[2]/position-norm': 'gearR',
 'fdm/jsbsim/fcs/steer-pos-deg': 'steerDeg', 'gear/gear[0]/compression-norm': 'strutN',
 'gear/gear[0]/rollspeed-ms': 'spinN', 'gear/gear[1]/rollspeed-ms': 'spinL', 'gear/gear[2]/rollspeed-ms': 'spinR',
 'mig29/systems/CS/Inlet/left-pos-norm': 'inletL', 'mig29/systems/CS/Inlet/right-pos-norm': 'inletR',
 'mig29/systems/CS/Canopy/pos-norm': 'canopy', 'engines/engine[0]/nozzle-pos-norm': 'nozzleL',
 'engines/engine[1]/nozzle-pos-norm': 'nozzleR'}
def thin(t, tol=.12):
    if len(t) < 3: return t
    (x0, y0), (x1, y1) = t[0], t[-1]
    d = [abs(y - (y0 + (y1 - y0) * (x - x0) / (x1 - x0))) for x, y in t]
    i = int(np.argmax(d))
    return [t[0], t[-1]] if d[i] < tol else thin(t[:i+1], tol)[:-1] + thin(t[i:], tol)
chains = {}
def F(n, k): return float(n.findtext(k) or 0)
for a in ET.parse(M + 'MiG-29.xml').getroot().findall('animation'):
    ty = a.findtext('type'); p = (a.findtext('property') or '').strip()
    if ty not in ('rotate', 'translate') or p not in CH: continue
    ax = a.find('axis'); c = a.find('center')
    if ax.find('x1-m') is not None:
        A = np.array([F(ax, k) for k in ('x1-m', 'y1-m', 'z1-m')]); B = np.array([F(ax, k) for k in ('x2-m', 'y2-m', 'z2-m')])
        d, cen = B - A, A
    else:
        d = np.array([F(ax, k) for k in 'xyz']); cen = np.array([F(c, k) for k in ('x-m', 'y-m', 'z-m')]) if c is not None else np.zeros(3)
    if abs(cen).max() > 50: continue                          # 0.04 degree jack correction, invisible
    d = d / np.linalg.norm(d)
    op = {'t': 'r' if ty == 'rotate' else 't', 'ch': CH[p], 'axis': [round(v, 6) for v in fg(*d)]}
    if ty == 'rotate': op['c'] = [round(v, 5) for v in fg(*cen)]
    it = a.find('interpolation')
    if it is not None: op['tab'] = [list(x) for x in thin(sorted((float(e.findtext('ind')), float(e.findtext('dep'))) for e in it))]
    else:
        op['k'] = float(a.findtext('factor') or 1); o = a.findtext('offset-deg')
        if op['ch'].startswith('spin'): op['k'] = math.copysign(1, op['k'])
    for n in a.findall('object-name'): chains.setdefault(n.text, []).append(op)
for s in 'LR':  # the source has no main strut compression: add it, before the wheel spin
    up = {'t': 't', 'ch': 'strut' + s, 'axis': [0, 1, 0], 'k': 1}
    for n in ('Main_gr_oleo' + s, 'Main_gr_compass_low_' + s): chains[n].append(up)
    for n in ('Main_tyre_' + s, 'Main_wheel_' + s): chains[n].insert(len(chains[n]) - 1, up)
# Plain units: control surfaces in degrees, struts in metres (see README)
UNIT = {'stabL': 35, 'stabR': 35, 'aileronL': 20, 'aileronR': -20, 'rudder': 25}
for n, ops in chains.items():
    for i, o in enumerate(ops):
        if o['ch'] in UNIT: o['k'] = round(o['k'] / UNIT[o['ch']], 4)
        if o['ch'] == 'strutN': o['k'] = 1 if o['t'] == 't' else round(o['k'] / .3, 4)
l = chains['StabL'][0]                                        # source tilts the right stabilator axis the wrong way: mirror the left
chains['StabR'][0].update(axis=[l['axis'][0], -l['axis'][1], -l['axis'][2]], c=[-l['c'][0], l['c'][1], l['c'][2]], k=l['k'])

# ---------------------------------------------------------------- textures
def psd(i):
    from psd_tools import PSDImage
    z = zipfile.ZipFile(M + f'MiG-29_paintkit_{i}.psd.zip')
    return {l.name: l for l in PSDImage.open(io.BytesIO(z.read(z.namelist()[0])))}
DIRECT = {  # areas that are not outside paint (bays, intakes, nozzles, gun panel): take them from a detailed livery
 1: [(0, 0, 440, 420), (1750, 0, 2048, 108), (0, 630, 60, 850), (0, 1840, 110, 2048), (110, 1840, 620, 2048), (1095, 1808, 2048, 2048), (1900, 1090, 2048, 1250)],
 2: [(1370, 0, 1545, 170), (1375, 170, 1745, 1125), (1790, 805, 2048, 1605), (1740, 1225, 1800, 1880)]}
def detail(i):
    """Panel lines, rivets and stencils: the part shared by all detailed liveries (median drops their own markings)."""
    import cv2
    out = []
    for d in ('Hungary_Falkon', 'Poland_[111]_feric', 'Romania_Sniper_[67]', 'RuAF_Marins', 'RuAF_NAVY', 'RuAF_Pilots_LII', 'RuAF_Strirzy',
              'UaAF_Falcons_[101]', 'UaAF_Falcons_[102]', 'UaAF_Maestro', 'UaAF_Ukraine', 'UaAF_[100]', 'UaAF_[35]', 'UaAF_[57]', 'UaAF_[61]'):
        for f in os.listdir(M + 'Liveries/' + d):
            if f.lower().endswith(f'_{i}.png'):
                a = np.array(Image.open(M + f'Liveries/{d}/{f}').convert('L'))
                if a.shape == (2048, 2048): out.append((a + 6.) / (cv2.medianBlur(a, 41) + 6.))
    return np.clip(np.median(np.stack(out), 0), .35, 1.35)
NOSE = np.array([74., 76., 78.])                             # nose cone
DARK = np.array([84., 89., 94.])                             # dark grey that replaces the original green patches
def ungreen(im, i):
    """Turn the soft green patches dark grey, keeping their edges. Also recolours the nose cone and the wheel hubs."""
    a = np.array(im.convert('RGB')).astype(np.float32)
    k = np.clip((a[..., 1] - (a[..., 0] + a[..., 2]) / 2 - 4) / 14, 0, 1)
    if i == 2: k[1880:] = 0
    if i == 1:                                               # nose cone: blue-grey -> dark grey
        nose = (a[..., 2] - a[..., 0] > 12) & (a.max(-1) < 130); a[nose] = NOSE
    else:                                                    # wheel hubs: green -> black
        g = a[1880:]; hub = g[..., 1] - np.maximum(g[..., 0], g[..., 2]) > 25; g[hub] = g[hub].mean(-1, keepdims=True)
    m = (a[..., 0] + a[..., 2]) / 2 + 3; a[..., 1] = np.where(k > 0, np.minimum(a[..., 1], m), a[..., 1])   # no green fringe
    return Image.fromarray(np.clip(a * (1 - k[..., None]) + DARK * k[..., None], 0, 255).astype(np.uint8))
def paint(i, base):
    """Grey / dark grey scheme x paint-kit shading x panel detail."""
    im = ungreen(base, i).convert('RGBA'); l = psd_layers[i]['Ambient Occlusion']
    full = Image.new('RGBA', im.size); full.paste(l.topil().convert('RGBA'), (l.left, l.top))
    a = np.array(full); a[..., 3] = (a[..., 3] * .75).astype(np.uint8); im = Image.alpha_composite(im, Image.fromarray(a)).convert('RGB')
    px = np.array(im).astype(np.float32); d = detail(i)[..., None]; d = np.where(d < 1, d ** 1.7, d)
    grey = px.mean(2, keepdims=True); px = (grey + (px - grey) * .9) * .93 * d
    res = Image.fromarray(np.clip(px, 0, 255).astype(np.uint8)); liv = Image.open(M + f'Liveries/UaAF_[61]/MiG-29_UaAF61_{i}.png').convert('RGB')
    for box in DIRECT[i]: res.paste(liv.crop(box), box[:2])
    if i == 1:                                               # gun panel: match the dark grey around it
        box = (1994, 2007, 2048, 2048); g = np.array(liv.crop(box).convert('L')).astype(np.float32)
        lift = np.minimum(g / 130, 1.15)[..., None]           # keeps the vents dark
        res.paste(Image.fromarray(np.clip(DARK * lift * 1.1, 0, 255).astype(np.uint8)), box[:2])
    return res
psd_layers = {1: psd(1), 2: psd(2)}
tex1 = paint(1, Image.open(M + 'MiG-29_1.png')); tex2 = paint(2, Image.open(M + 'MiG-29_2.png'))
# Decal + crew atlas, 1024 x 1024: numbers, stars, seat, pilot
atlas = Image.new('RGBA', (1024, 1024)); R = {}
def put(name, im, box): atlas.paste(im.convert('RGBA').resize((box[2], box[3]), Image.LANCZOS), box[:2]); R[name] = [v / 1024 for v in box]
ins = Image.open(M + 'Insignia.png').convert('RGBA')
num = np.array(Image.open(M + 'BortNum1Blue.png').convert('RGBA')).astype(np.float32)   # blue digits, white edge -> the star's red
star = np.array(ins)[140, 154, :3].astype(np.float32); w = num[..., :1] / 255
num[..., :3] = star * (1 - w) + 255 * w
put('BortNum1Blue.png', Image.fromarray(num.astype(np.uint8)), (0, 0, 1024, 256))
put('Insignia.png', ins, (0, 256, 308, 563))
put('K-36DM.png', Image.open(M + 'Submodels/K-36DM/K-36DM.png'), (320, 256, 256, 256))
put('fighter_pilot_proto.png', Image.open(M + 'Submodels/Pilot/fighter_pilot_proto.png'), (320, 512, 512, 512))

# ---------------------------------------------------------------- geometry
joints, jid = [], {}
def joint(name):
    ops = chains.get(name, []); k = json.dumps(ops)
    if k not in jid: jid[k] = len(joints); joints.append({'name': name if ops else 'static', 'ops': ops})
    return jid[k]
joint('')
buf = {k: dict(p=[], n=[], u=[], c=[], j=[], i=[], w={}) for k in ('fuselage', 'wings', 'decals', 'glass')}
TINT = {'Rubber': (.10, .10, .105), 'Soviet Green': (.20, .20, .205), 'Chrome': (.8, .8, .82), 'Burnt metal': (.95, .88, .80)}
def add(path, off=(0, 0, 0), jname=None, keep=None, crease=40):
    mats, root = load(path); mats = [m.split('"')[1] for m in mats]
    for name, par, tex, V, S, rot in flat(root):
        if name in DROP or tex is None: continue
        P = [np.add(ac(v), off) for v in V]; tris = []
        faces = []
        for fl, m, r in S:
            if fl & 15 or len(r) < 3: continue
            q = [P[x[0]] for x in r]; n = np.zeros(3)
            for a, b in zip(q, q[1:] + q[:1]): n += np.cross(a, b)
            L = np.linalg.norm(n)
            if L < 1e-12: continue
            if keep and not keep(np.mean(q, 0)): continue
            faces.append((r, n / L, L, bool(fl & 16), bool(fl & 32), m))
        near = {}
        key = lambda i: tuple(np.round(P[i], 4))
        for f in faces:
            for x in f[0]: near.setdefault(key(x[0]), []).append(f)
        glass = 'Glass' in name and tex == 'MiG-29_1.png' and 'KOLS' not in name
        B = buf['glass' if glass else 'fuselage' if tex == 'MiG-29_1.png' else 'wings' if tex == 'MiG-29_2.png' else 'decals']
        j = joint(jname or name); cc = math.cos(math.radians(crease))
        for r, n, L, smooth, two, m in faces:
            ids = []
            for vi, u, v in r:
                nn = n
                if smooth:
                    nn = sum(g[1] * g[2] for g in near[key(vi)] if g[1] @ n > cc); nn = nn / np.linalg.norm(nn)
                v = 1 - v
                if 'BN' in name: u += 0.0908203125 * int(NUM[0 if name[-1] == '1' and 'L' in name or name[-1] == '1' else 1])
                if tex in R: b = R[tex]; u, v = b[0] + (u % 1) * b[2], b[1] + (v % 1) * b[3]
                t = TINT.get(mats[m], (1, 1, 1)) if tex in ('MiG-29_2.png',) else (1, 1, 1)
                k = (*np.round(P[vi], 5), *np.round(nn, 3), round(u, 5), round(v, 5), t, j)
                if k not in B['w']:
                    B['w'][k] = len(B['p']); B['p'].append(P[vi]); B['n'].append(nn); B['u'].append((u, v)); B['c'].append(t); B['j'].append(j)
                ids.append(B['w'][k])
            for a in range(1, len(ids) - 1): B['i'] += [ids[0], ids[a], ids[a+1]]
add(M + 'MiG-29.ac')
add(M + 'Submodels/K-36DM/K-36DM.ac', (0, -.049, -3.21))
add(M + 'Submodels/Pilot/fighter_pilot_proto.ac', (0, .566, -3.3), keep=lambda c: c[1] > .62)   # legs are below the sill

# ---------------------------------------------------------------- write GLB
bin_, views, accs = bytearray(), [], []
def view(b, target=None):
    while len(bin_) % 4: bin_.append(0)
    views.append({'buffer': 0, 'byteOffset': len(bin_), 'byteLength': len(b), **({'target': target} if target else {})}); bin_.extend(b); return len(views) - 1
def acc(a, ct, ty, target=34962, norm=False, mm=False):
    d = {'bufferView': view(a.tobytes(), target), 'componentType': ct, 'count': len(a), 'type': ty}
    if norm: d['normalized'] = True
    if mm: d['min'] = a.min(0).tolist(); d['max'] = a.max(0).tolist()
    accs.append(d); return len(accs) - 1
def img(im, fmt, **k): b = io.BytesIO(); im.save(b, fmt, **k); return {'bufferView': view(b.getvalue()), 'mimeType': 'image/' + fmt.lower()}
prims, stats = [], {}
for mi, (k, B) in enumerate(buf.items()):
    n = len(B['p']); j = np.zeros((n, 4), np.uint8); j[:, 0] = B['j']; w = np.zeros((n, 4), np.uint8); w[:, 0] = 255
    c = np.ones((n, 4), np.float32); c[:, :3] = B['c']; c = (c * 255).astype(np.uint8)
    prims.append({'attributes': {'POSITION': acc(np.array(B['p'], np.float32), 5126, 'VEC3', mm=True), 'NORMAL': acc(np.array(B['n'], np.float32), 5126, 'VEC3'),
        'TEXCOORD_0': acc(np.array(B['u'], np.float32), 5126, 'VEC2'), 'COLOR_0': acc(c, 5121, 'VEC4', norm=True),
        'JOINTS_0': acc(j, 5121, 'VEC4'), 'WEIGHTS_0': acc(w, 5121, 'VEC4', norm=True)},
        'indices': acc(np.array(B['i'], np.uint32 if n > 65535 else np.uint16), 5125 if n > 65535 else 5123, 'SCALAR', 34963), 'material': mi})
    stats[k] = len(B['i']) // 3
images = [img(tex1, 'JPEG', quality=90, subsampling=0), img(tex2, 'JPEG', quality=90, subsampling=0), img(atlas, 'PNG')]
pbr = lambda t, r, m=0.0: {'baseColorTexture': {'index': t}, 'roughnessFactor': r, 'metallicFactor': m}
ibm = np.tile(np.eye(4, dtype=np.float32).reshape(1, 16), (len(joints), 1))
nj = len(joints)
g = {'asset': {'version': '2.0', 'generator': 'build_mig29.py', 'copyright': 'S. Salov, E. Laso Leon and contributors, GPL-3.0-or-later'},
 'scene': 0, 'scenes': [{'nodes': [0]}],
 'nodes': [{'name': 'mig29a', 'children': [1, 2]}, {'name': 'airframe', 'mesh': 0, 'skin': 0}, {'name': 'rig', 'children': list(range(3, 3 + nj))}] + [{'name': f'j{i}'} for i in range(nj)],
 'skins': [{'joints': list(range(3, 3 + nj)), 'skeleton': 2, 'inverseBindMatrices': acc(ibm, 5126, 'MAT4', None)}],
 'meshes': [{'name': 'airframe', 'primitives': prims}],
 'materials': [{'name': 'fuselage', 'pbrMetallicRoughness': pbr(0, .55), 'doubleSided': True}, {'name': 'wings', 'pbrMetallicRoughness': pbr(1, .55), 'doubleSided': True},
   {'name': 'decals', 'pbrMetallicRoughness': pbr(2, .6), 'alphaMode': 'MASK', 'alphaCutoff': .5, 'doubleSided': True},
   {'name': 'glass', 'pbrMetallicRoughness': {'baseColorFactor': [.55, .62, .6, .28], 'roughnessFactor': .08, 'metallicFactor': 0}, 'alphaMode': 'BLEND', 'doubleSided': False}],
 'textures': [{'source': i, 'sampler': 0} for i in range(3)], 'samplers': [{'magFilter': 9729, 'minFilter': 9987}],
 'images': images, 'accessors': accs, 'bufferViews': views, 'buffers': [{'byteLength': 0}]}
while len(bin_) % 4: bin_.append(0)
g['buffers'][0]['byteLength'] = len(bin_); js = json.dumps(g, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4)
open(OUT + '/mig29a.glb', 'wb').write(struct.pack('<III', 0x46546C67, 2, 28 + len(js) + len(bin_)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(bin_), 0x004E4942) + bytes(bin_))
json.dump({'source': 'FlightGear MiG-29 (9-12), GPL-3.0-or-later', 'joints': joints}, open(OUT + '/mig29a-rig.json', 'w'), separators=(',', ':'))
print(stats, 'total', sum(stats.values()), 'joints', nj, 'glb', os.path.getsize(OUT + '/mig29a.glb'))
