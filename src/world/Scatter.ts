/**
 * Trees and houses round the camera, where the land cover has forest and towns, and churches in the larger towns.
 * The ground is divided into cells; only cells that come into range are worked out, a few per frame. Not solid.
 */
import * as THREE from 'three';
import type { ScatterQuality } from '../Graphics';
import type { CoverGrid } from './TerrainMaterial';
import { heightAt, MAP_HALF, MAP_SIZE, naturalHeight, padDistance } from './heightfield';
import { toRunway } from '../data/map';
import { LIT_WINDOWS, lampUniforms } from '../render/airfield/fieldLights';

export interface Place { name: string; x: number; z: number; population: number }
/** Land cover for the CPU at half the resolution: forest and built-up area, shore distance. */
export class CoverLookup {
  private readonly n: number;
  private readonly d: Uint8Array;
  constructor(g: CoverGrid) {
    const n = (this.n = g.size / 2);
    this.d = new Uint8Array(n * n * 3);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const a = (j * 2 * g.size + i * 2) * 4, b = a + g.size * 4, o = (j * n + i) * 3;
      for (let c = 0; c < 3; c++) this.d[o + c] = (g.data[a + c]! + g.data[a + 4 + c]! + g.data[b + c]! + g.data[b + 4 + c]!) >> 2;
    }
  }
  /** channel 0: shore distance byte, 1: forest, 2: built-up, 0 .. 255. */
  at(channel: 0 | 1 | 2, x: number, z: number): number {
    const i = Math.floor(((x + MAP_HALF) / MAP_SIZE) * this.n), j = Math.floor(((z + MAP_HALF) / MAP_SIZE) * this.n);
    return i < 0 || j < 0 || i >= this.n || j >= this.n ? 0 : this.d[(j * this.n + i) * 3 + channel]!;
  }
}

export const hash = (a: number, b: number, c: number): number => {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** The group's own origin moves in steps of this size; then all cells are written again. */
const BASE = 16_384;
const UP = new THREE.Vector3(0, 1, 0);
/** Width and height in metres of the four tree pictures: pine, spruce, birch, oak. */
const TREE = [[15, 15], [12, 17], [13, 13.5], [15, 14]] as const;

/** Free of buildings and trees: the airfield and the approaches to its runway. */
export function keepClear(x: number, z: number): boolean {
  if (padDistance(x, z, 60) < 45) return true;
  const { along, right } = toRunway(x, z);
  return Math.abs(right) < 150 && Math.abs(along) < 4500;
}

type Put = (cx: number, cz: number, k: number, m: THREE.Matrix4, colour: THREE.Color) => boolean;
const FLOATS = 19; // a 4 x 4 matrix and a colour

/** One kind of thing in one instanced mesh, at most `per` in each cell. Each cell keeps its own list; the mesh holds them end to end. */
class Layer {
  private readonly cells = new Map<string, { ix: number; iz: number; list: Float32Array }>();
  readonly mesh: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  private readonly tmp: Float32Array;
  constructor(geo: THREE.BufferGeometry, mat: THREE.Material, readonly cell: number, readonly radius: number, readonly per: number, share: number, shadows: boolean, private readonly put: Put) {
    this.tmp = new Float32Array(per * FLOATS);
    /** `share`: part of all places that can be filled at most, on average. */
    const most = Math.ceil((Math.PI * (radius + cell) ** 2 / cell ** 2) * per * share);
    this.mesh = new THREE.InstancedMesh(geo, mat, most);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(most * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false; this.mesh.receiveShadow = shadows; this.mesh.count = 0;
  }
  clear(): void { this.cells.clear(); this.mesh.count = 0; }
  /** Fills at most `limit` new cells, the nearest first. Returns their number. */
  update(x: number, z: number, bx: number, bz: number, limit: number): number {
    const c = this.cell, r = this.radius, need: [number, number, number][] = [];
    const reach = (ix: number, iz: number): number => Math.hypot((ix + 0.5) * c - x, (iz + 0.5) * c - z);
    let changed = false;
    for (const [k, t] of this.cells) if (reach(t.ix, t.iz) > r + c * 1.2) { this.cells.delete(k); changed ||= t.list.length > 0; }
    for (let iz = Math.floor((z - r) / c); iz <= Math.floor((z + r) / c); iz++) for (let ix = Math.floor((x - r) / c); ix <= Math.floor((x + r) / c); ix++) {
      const d = reach(ix, iz);
      if (d < r + c * 0.7 && !this.cells.has(`${ix}/${iz}`)) need.push([d, ix, iz]);
    }
    need.sort((p, q) => p[0] - q[0]);
    const n = Math.min(limit, need.length);
    for (let i = 0; i < n; i++) {
      const [, ix, iz] = need[i]!, list = this.fill(ix, iz, bx, bz);
      this.cells.set(`${ix}/${iz}`, { ix, iz, list }); changed ||= list.length > 0;
    }
    if (changed) this.pack();
    return n;
  }
  private fill(ix: number, iz: number, bx: number, bz: number): Float32Array {
    const col = new THREE.Color(), e = this.m.elements;
    let n = 0;
    for (let k = 0; k < this.per; k++) {
      if (!this.put(ix, iz, k, this.m, col.setRGB(1, 1, 1))) continue;
      e[12]! -= bx; e[14]! -= bz;
      this.tmp.set(e, n * FLOATS); this.tmp.set([col.r, col.g, col.b], n * FLOATS + 16); n++;
    }
    return this.tmp.slice(0, n * FLOATS);
  }
  private pack(): void {
    const a = this.mesh.instanceMatrix, c = this.mesh.instanceColor!, most = a.count;
    let n = 0;
    for (const { list } of this.cells.values()) for (let o = 0; o < list.length && n < most; o += FLOATS, n++) {
      a.array.set(list.subarray(o, o + 16), n * 16); c.array.set(list.subarray(o + 16, o + FLOATS), n * 3);
    }
    this.mesh.count = n;
    a.clearUpdateRanges(); c.clearUpdateRanges(); a.addUpdateRange(0, n * 16); c.addUpdateRange(0, n * 3);
    a.needsUpdate = c.needsUpdate = true;
  }
}

export class Scatter {
  readonly group = new THREE.Group();
  private readonly layers: Layer[] = [];
  private readonly base = new THREE.Vector2(NaN, 0);
  private readonly last = new THREE.Vector2(NaN, 0);
  private readonly fade = { value: new THREE.Vector3() };
  private readonly owned: { dispose(): void }[] = [];
  private pending = true;

  constructor(cover: CoverLookup, places: readonly Place[], models: Map<string, THREE.BufferGeometry>, trees: THREE.Texture, trim: THREE.Texture, q: ScatterQuality, shadows: boolean) {
    this.group.name = 'scatter';
    const wall = new THREE.MeshLambertMaterial({ map: trim, vertexColors: true });
    wall.onBeforeCompile = (s) => {
      s.uniforms['uLamps'] = lampUniforms.uLamps;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCell;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvCell=vec3(position.y/2.95,fract(instanceMatrix[3].xz*.0137)*64.);');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uLamps;varying vec3 vCell;${LIT_WINDOWS}`)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif(uLamps>0.)totalEmissiveRadiance+=uLamps*litWindow(vMapUv,floor(vCell),diffuseColor.rgb);');
    };
    wall.customProgramCacheKey = () => 'scatter-walls';
    const leaf = new THREE.MeshLambertMaterial({ map: trees, alphaTest: 0.42, side: THREE.DoubleSide });
    leaf.onBeforeCompile = (s) => {
      s.uniforms['uFade'] = this.fade;
      // trees grow in at the edge of their circle, and are lit from above on both sides
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform vec3 uFade;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nfloat tk=instanceColor.r;vMapUv=vec2((floor(tk*4.)+.008+uv.x*.984)/4.,uv.y);')
        .replace('#include <color_vertex>', '#include <color_vertex>\nvColor.rgb=vec3(instanceColor.g);')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nfloat fd=distance(instanceMatrix[3].xz,uFade.xy);transformed*=1.-smoothstep(uFade.z*.8,uFade.z,fd);');
      s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal=normalize(vNormal);');
    };
    leaf.customProgramCacheKey = () => 'scatter-trees';
    this.owned.push(wall, leaf);
    const p = new THREE.Vector3(), r = new THREE.Quaternion(), s = new THREE.Vector3();
    const at = (x: number, y: number, z: number, a: number, sx: number, sy: number, m: THREE.Matrix4): void => { m.compose(p.set(x, y, z), r.setFromAxisAngle(UP, a), s.set(sx, sy, sx)); };
    const add = (l: Layer): void => { this.layers.push(l); this.group.add(l.mesh); this.owned.push(l.mesh); };

    if (q.treeRadius_m > 0) {
      const g = card(); this.owned.push(g);
      add(new Layer(g, leaf, q.treeCell_m, q.treeRadius_m, q.treesPerCell, 0.75, shadows, (cx, cz, k, m, col) => {
        const x = (cx + hash(cx, cz, k * 5)) * q.treeCell_m, z = (cz + hash(cx, cz, k * 5 + 1)) * q.treeCell_m;
        const fo = cover.at(1, x, z), lone = hash(cx, cz, k * 5 + 2);
        if ((fo < 95 || lone > fo / 200) && lone > (cover.at(2, x, z) > 40 ? 0.10 : 0.012)) return false;
        if (cover.at(0, x, z) < 138 || keepClear(x, z)) return false;
        if (Math.abs(naturalHeight(x + 40, z) - naturalHeight(x - 40, z)) + Math.abs(naturalHeight(x, z + 40) - naturalHeight(x, z - 40)) > 28) return false; // cliffs
        const pine = hash(Math.floor(x / 900), Math.floor(z / 900), 9) < 0.55, t = hash(cx, cz, k * 5 + 3), kind = pine ? (t < 0.75 ? 0 : 1) : t < 0.4 ? 2 : 3;
        const size = 0.75 + 0.5 * hash(cx, cz, k * 5 + 4), [w, h] = TREE[kind]!;
        at(x, heightAt(x, z) - 0.6, z, t * 40, w * size, h * size, m);
        col.setRGB((kind + 0.5) / 4, 0.8 + 0.35 * lone, 1);
        return true;
      }));
    }
    const house = (name: string, share: [number, number], density: [number, number], per: number, cell: number, radius: number): void => {
      const g = models.get(name);
      if (!g) throw new Error(`buildings.glb has no ${name}`);
      add(new Layer(g, wall, cell, radius, per, 0.5, shadows, (cx, cz, k, m, col) => {
        const h = (n: number): number => hash(cx * 7 + name.length, cz, k * 6 + n);
        // along streets of 64 m, in two rows, facing the street
        const street = 64, x0 = (cx + h(0)) * cell, z0 = (cz + h(1)) * cell, row = h(2) < 0.5 ? -1 : 1;
        const x = Math.round(x0 / 22) * 22, z = Math.round(z0 / street) * street + row * 15, u = cover.at(2, x, z);
        if (u < density[0] || h(3) > share[0] + (share[1] - share[0]) * Math.min(1, (u - density[0]) / (density[1] - density[0]))) return false;
        if (cover.at(0, x, z) < 140 || keepClear(x, z)) return false;
        const big = 0.9 + 0.25 * h(4), v = 0.82 + 0.3 * h(5);
        at(x, heightAt(x, z) - 0.4, z, row > 0 ? 0 : Math.PI, big, big, m); col.setRGB(v, v * (0.95 + 0.06 * h(4)), v * 0.95);
        return true;
      }));
    };
    if (q.houseRadius_m > 0) {
      const c = 384, n = q.housesPerCell;
      house('house', [0.6, 1], [30, 95], n, c, q.houseRadius_m);
      house('brick', [0.3, 1], [60, 140], Math.ceil(n * 0.6), c, q.houseRadius_m);
      house('barn', [0.25, 0], [22, 80], Math.ceil(n * 0.15), c, q.houseRadius_m);
      house('block', [0, 0.5], [115, 230], Math.ceil(n * 0.25), c, q.houseRadius_m * 1.3);
    }
    const g = models.get('church');
    if (g && places.length) {
      const im = new THREE.InstancedMesh(g, wall, places.length), m = new THREE.Matrix4();
      places.forEach((t, i) => { at(t.x, naturalHeight(t.x, t.z) - 0.5, t.z, 0, 1, 1, m); im.setMatrixAt(i, m); });
      im.name = 'churches'; im.frustumCulled = false; this.churches = im; this.group.add(im); this.owned.push(im);
    }
  }
  private readonly churches: THREE.InstancedMesh | null = null;

  /** Once per frame. `all`: fill every cell now, before the first frame and after a jump. */
  update(camera: THREE.Vector3, origin: THREE.Vector3, all = false): void {
    const bx = Math.round(camera.x / BASE) * BASE, bz = Math.round(camera.z / BASE) * BASE;
    if (Number.isNaN(this.base.x) || (Math.abs(camera.x - this.base.x) > BASE * 0.75 || Math.abs(camera.z - this.base.y) > BASE * 0.75)) {
      this.base.set(bx, bz); this.last.x = NaN; all = true;
      for (const l of this.layers) l.clear();
    }
    this.group.position.set(this.base.x - origin.x, -origin.y, this.base.y - origin.z);
    if (this.churches) this.churches.position.set(-this.base.x, 0, -this.base.y);
    const tree = this.layers[0];
    if (tree) this.fade.value.set(camera.x - this.base.x, camera.z - this.base.y, tree.radius);
    // Nothing is visible of a house or tree from high up.
    this.group.visible = camera.y < 6000;
    if (!this.group.visible) { this.pending = true; return; }
    if (!all && !this.pending && Math.hypot(camera.x - this.last.x, camera.z - this.last.y) < 60) return;
    this.last.set(camera.x, camera.z);
    let left = all ? Infinity : 10;
    for (const l of this.layers) left -= l.update(camera.x, camera.z, this.base.x, this.base.y, left);
    this.pending = left <= 0;
  }
  dispose(): void { this.group.removeFromParent(); for (const o of this.owned) o.dispose(); }
}

/** Two crossed cards, 1 x 1. */
function card(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0, 0, 0, -0.5, 0, 0, 0.5, 0, 1, 0.5, 0, 1, -0.5], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: 8 }, () => [0.25, 0.94, 0.2]).flat(), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0.998, 1, 0.998, 1, 0.002, 0, 0.002, 0, 0.998, 1, 0.998, 1, 0.002, 0, 0.002], 2));
  g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  return g;
}
