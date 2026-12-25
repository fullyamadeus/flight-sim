// Simplifies small round parts and writes cockpit.glb. usage: node pack.mjs <dir with mesh.json, rig.json, atlas.webp> <out.glb> [max error m]
import fs from 'fs'; import { MeshoptSimplifier as S } from 'meshoptimizer'; await S.ready;
const [dir, out, err = '0.0015', uvw = '8'] = process.argv.slice(2), UV = +uvw; const M = JSON.parse(fs.readFileSync(dir + '/mesh.json')), nj = JSON.parse(fs.readFileSync(dir + '/rig.json')).joints.length;
const chunks = []; let len = 0; const views = [], accs = [];
const view = (b, target) => { b = Buffer.from(b.buffer ?? b, b.byteOffset ?? 0, b.byteLength); const p = (4 - (len % 4)) % 4; if (p) { chunks.push(Buffer.alloc(p)); len += p; } views.push({ buffer: 0, byteOffset: len, byteLength: b.length, ...(target ? { target } : {}) }); chunks.push(b); len += b.length; return views.length - 1; };
const acc = (a, componentType, type, count, x = {}, t = 34962) => { accs.push({ bufferView: view(a, t), componentType, type, count, ...x }); return accs.length - 1; };
const order = ['panel', 'ext1', 'ext2', 'lamp', 'mirror', 'glass', 'hudglass'], prims = [], stats = {};
for (const k of order) {
  const m = M[k]; if (!m) continue; const n = m.P.length, map = new Map(), idx = new Uint32Array(n), V = [];
  for (let i = 0; i < n; i++) { const key = [m.P[i], m.N[i].map((v) => Math.round(v * 40)), m.U[i], m.J[i]].join(); let j = map.get(key); if (j === undefined) { map.set(key, (j = V.length)); V.push(i); } idx[i] = j; }
  let I = idx; const P = new Float32Array(V.flatMap((i) => m.P[i]));
  if (k === 'panel') {
    // parts on different joints never share a vertex, so they are pushed apart while simplifying to keep them from welding
    const Q = P.slice(); V.forEach((i, j) => { Q[j * 3] += m.J[i] * 4; }); const at = new Float32Array(V.flatMap((i) => [...m.U[i].map((u) => u * UV), ...m.N[i].map((v) => v * 0.0008), m.C[i][0] * 0.001]));
    I = S.simplifyWithAttributes(idx, Q, 3, at, 6, [1, 1, 1, 1, 1, 1], null, 3, +err, ['ErrorAbsolute', ...(process.argv[6] ? ['Permissive'] : [])])[0];
  }
  const re = new Map(), F = []; const J = new Uint32Array(I.length); I.forEach((v, i) => { let j = re.get(v); if (j === undefined) { re.set(v, (j = F.length)); F.push(V[v]); } J[i] = j; });
  const c = F.length, p = new Float32Array(F.flatMap((i) => m.P[i])), lo = [9, 9, 9], hi = [-9, -9, -9]; for (let i = 0; i < c * 3; i++) { lo[i % 3] = Math.min(lo[i % 3], p[i]); hi[i % 3] = Math.max(hi[i % 3], p[i]); }
  const attributes = { POSITION: acc(p, 5126, 'VEC3', c, { min: lo, max: hi }), NORMAL: acc(new Int8Array(F.flatMap((i) => [...m.N[i].map((v) => Math.round(v * 127)), 0])), 5120, 'VEC3', c, { normalized: true }),
    TEXCOORD_0: acc(new Uint16Array(F.flatMap((i) => m.U[i].map((v) => Math.round(Math.min(1, Math.max(0, v)) * 65535)))), 5123, 'VEC2', c, { normalized: true }), COLOR_0: acc(new Uint8Array(F.flatMap((i) => { const v = Math.round(m.C[i][0] * 255); return [v, v, v, 255]; })), 5121, 'VEC4', c, { normalized: true }),
    JOINTS_0: acc(new Uint16Array(F.flatMap((i) => [m.J[i], 0, 0, 0])), 5123, 'VEC4', c), WEIGHTS_0: acc(new Uint8Array(F.flatMap(() => [255, 0, 0, 0])), 5121, 'VEC4', c, { normalized: true }) };
  views[accs[attributes.NORMAL].bufferView].byteStride = 4;
  prims.push({ attributes, indices: acc(c > 65535 ? J : new Uint16Array(J), c > 65535 ? 5125 : 5123, 'SCALAR', J.length, {}, 34963), material: prims.length }); stats[k] = [n / 3, J.length / 3];
}
const t = { index: 0 }, pbr = (o) => ({ metallicFactor: 0, ...o }), MAT = {
  panel: { pbrMetallicRoughness: pbr({ baseColorTexture: t, roughnessFactor: 0.72 }), alphaMode: 'MASK', alphaCutoff: 0.4 }, ext1: { pbrMetallicRoughness: pbr({ roughnessFactor: 0.55 }) }, ext2: { pbrMetallicRoughness: pbr({ roughnessFactor: 0.55 }) },
  lamp: { pbrMetallicRoughness: pbr({ baseColorTexture: t, roughnessFactor: 1 }), extensions: { KHR_materials_unlit: {} }, alphaMode: 'MASK', alphaCutoff: 0.4 }, mirror: { pbrMetallicRoughness: pbr({ baseColorFactor: [0.08, 0.1, 0.11, 1], roughnessFactor: 0.25 }) },
  glass: { pbrMetallicRoughness: pbr({ baseColorFactor: [0.75, 0.82, 0.8, 0.05], roughnessFactor: 0.05 }), alphaMode: 'BLEND' }, hudglass: { pbrMetallicRoughness: pbr({ baseColorFactor: [0.3, 0.45, 0.36, 0.13], roughnessFactor: 0.05 }), alphaMode: 'BLEND' } };
const ibm = new Float32Array(nj * 16); for (let i = 0; i < nj; i++) for (let d = 0; d < 4; d++) ibm[i * 16 + d * 5] = 1;
const ib = acc(ibm, 5126, 'MAT4', nj, {}, 0), im = view(fs.readFileSync(dir + '/atlas.webp'));
const g = { asset: { version: '2.0', generator: 'pack.mjs', copyright: 'S. Salov, E. Laso Leon and contributors, GPL-3.0-or-later' }, extensionsUsed: ['EXT_texture_webp', 'KHR_materials_unlit'], extensionsRequired: ['EXT_texture_webp'], scene: 0, scenes: [{ nodes: [0] }],
  nodes: [{ name: 'mig29a-cockpit', children: [1, 2] }, { name: 'cockpit', mesh: 0, skin: 0 }, { name: 'cockpit-rig', children: Array.from({ length: nj }, (_, i) => i + 3) }, ...Array.from({ length: nj }, (_, i) => ({ name: `c${i}` }))],
  skins: [{ joints: Array.from({ length: nj }, (_, i) => i + 3), skeleton: 2, inverseBindMatrices: ib }], meshes: [{ name: 'cockpit', primitives: prims }], materials: order.filter((k) => M[k]).map((k) => ({ name: k, doubleSided: k !== 'glass', ...MAT[k] })),
  textures: [{ sampler: 0, extensions: { EXT_texture_webp: { source: 0 } } }], samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }], images: [{ bufferView: im, mimeType: 'image/webp' }], accessors: accs, bufferViews: views, buffers: [{ byteLength: 0 }] };
const pad = (4 - (len % 4)) % 4; chunks.push(Buffer.alloc(pad)); len += pad; g.buffers[0].byteLength = len; let js = Buffer.from(JSON.stringify(g)); js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 32)]);
const h = Buffer.alloc(20); h.writeUInt32LE(0x46546c67, 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + js.length + len, 8); h.writeUInt32LE(js.length, 12); h.writeUInt32LE(0x4e4f534a, 16); const h2 = Buffer.alloc(8); h2.writeUInt32LE(len, 0); h2.writeUInt32LE(0x4e4942, 4);
fs.writeFileSync(out, Buffer.concat([h, js, h2, ...chunks])); console.log(stats, 'total', Object.values(stats).reduce((a, b) => a + b[1], 0), 'MB', (fs.statSync(out).size / 1e6).toFixed(2));
