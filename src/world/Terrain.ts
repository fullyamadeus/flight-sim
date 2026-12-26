import {
  BufferAttribute,
  BufferGeometry,
  Group,
  Mesh,
  MeshLambertMaterial,
  Sphere,
  Vector3,
} from 'three';
import { coverNoise, heightAt, normalAt, terrainHeight } from './heightfield';
import { CHUNK_CELLS, DEFAULT_LOD, LodOptions, QuadNode, selectNodes } from './quadtree';
import { srgb } from './color';
import type { FloatingOrigin } from '../core/FloatingOrigin';

const LOW = srgb(0x4a5434); // grass / fields, olive
const FIELD = srgb(0x6b6a48); // dry fields
const MID = srgb(0x5b5442); // scrub, bare earth
const ROCK = srgb(0x6e6b66); // rock
const SNOW = srgb(0xb8bcc0);

/** How many missing chunks may be built per frame (hitch control). */
const BUILDS_PER_FRAME = 12;
/** Cached chunks kept before least-recently-used eviction. */
const CACHE_LIMIT = 900;

interface Chunk {
  node: QuadNode;
  mesh: Mesh;
  lastUsed: number;
}

/**
 * Quadtree-LOD terrain chunks. Vertex x/z are relative to the chunk centre so
 * the mesh can be placed with the floating origin without precision loss.
 */
export class Terrain {
  readonly group = new Group();
  private readonly material = new MeshLambertMaterial({ vertexColors: true });
  private readonly cache = new Map<string, Chunk>();
  private readonly visible: Chunk[] = [];
  private frame = 0;
  visibleCount = 0;
  builtThisFrame = 0;

  constructor(private readonly lod: LodOptions = DEFAULT_LOD) {
    this.group.name = 'terrain';
    this.group.matrixAutoUpdate = true;
  }

  get cachedCount(): number {
    return this.cache.size;
  }

  update(cameraWorld: Vector3, origin: FloatingOrigin): void {
    this.frame++;
    let budget = BUILDS_PER_FRAME;
    this.builtThisFrame = 0;
    const ready = (n: QuadNode): boolean => {
      if (this.cache.has(n.key)) return true;
      if (budget <= 0) return false;
      budget--;
      this.build(n);
      return true;
    };
    const camHeight = cameraWorld.y - heightAt(cameraWorld.x, cameraWorld.z);
    // Split only once all four children exist, so no holes or overlaps appear.
    const nodes = selectNodes(cameraWorld.x, cameraWorld.z, camHeight, this.lod, (_n, kids) => {
      let ok = true;
      for (const k of kids) ok = ready(k) && ok; // no short-circuit: build all we can
      return ok;
    });

    for (const c of this.visible) c.mesh.visible = false;
    this.visible.length = 0;
    for (const n of nodes) {
      let c = this.cache.get(n.key);
      if (!c) c = this.build(n); // root-level nodes; always allowed
      c.lastUsed = this.frame;
      c.mesh.visible = true;
      c.mesh.position.set(n.cx - origin.origin.x, -origin.origin.y, n.cz - origin.origin.z);
      this.visible.push(c);
    }
    this.visibleCount = this.visible.length;
    this.evict();
  }

  private build(n: QuadNode): Chunk {
    this.builtThisFrame++;
    const geo = buildChunkGeometry(n);
    const mesh = new Mesh(geo, this.material);
    mesh.visible = false;
    mesh.matrixAutoUpdate = true;
    this.group.add(mesh);
    const chunk = { node: n, mesh, lastUsed: this.frame };
    this.cache.set(n.key, chunk);
    return chunk;
  }

  private evict(): void {
    if (this.cache.size <= CACHE_LIMIT) return;
    const old = [...this.cache.values()]
      .filter((c) => c.lastUsed < this.frame && c.node.level > 1)
      .sort((a, b) => a.lastUsed - b.lastUsed);
    for (const c of old.slice(0, this.cache.size - CACHE_LIMIT)) {
      this.group.remove(c.mesh);
      c.mesh.geometry.dispose();
      this.cache.delete(c.node.key);
    }
  }

  dispose(): void {
    for (const c of this.cache.values()) c.mesh.geometry.dispose();
    this.cache.clear();
    this.material.dispose();
  }
}

/** Grid of (CELLS+1)² vertices plus a skirt ring hanging below the edges. */
export function buildChunkGeometry(n: QuadNode): BufferGeometry {
  const N = CHUNK_CELLS;
  const V = N + 1;
  const gridVerts = V * V;
  const skirtVerts = 4 * N; // one per border vertex (perimeter has 4N)
  const total = gridVerts + skirtVerts;
  const pos = new Float32Array(total * 3);
  const nrm = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  const step = n.size / N;
  const x0 = n.cx - n.size / 2;
  const z0 = n.cz - n.size / 2;

  let minY = Infinity;
  let maxY = -Infinity;
  for (let j = 0; j < V; j++) {
    for (let i = 0; i < V; i++) {
      const k = j * V + i;
      const wx = x0 + i * step;
      const wz = z0 + j * step;
      const h = terrainHeight(wx, wz, step);
      minY = Math.min(minY, h);
      maxY = Math.max(maxY, h);
      pos[k * 3] = wx - n.cx;
      pos[k * 3 + 1] = h;
      pos[k * 3 + 2] = wz - n.cz;
      normalAt(wx, wz, Math.max(step, 15), nrm, k * 3);
      shade(h, nrm[k * 3 + 1], coverNoise(wx, wz), col, k * 3);
    }
  }

  // Perimeter vertex indices, walked once around the border.
  const ring: number[] = [];
  for (let i = 0; i < N; i++) ring.push(i); // north edge, west→east
  for (let j = 0; j < N; j++) ring.push(j * V + N); // east edge
  for (let i = N; i > 0; i--) ring.push(N * V + i); // south edge
  for (let j = N; j > 0; j--) ring.push(j * V); // west edge

  const skirtDepth = Math.max(8, step * 0.6);
  for (let r = 0; r < ring.length; r++) {
    const src = ring[r] * 3;
    const dst = (gridVerts + r) * 3;
    pos[dst] = pos[src];
    pos[dst + 1] = pos[src + 1] - skirtDepth;
    pos[dst + 2] = pos[src + 2];
    for (let c = 0; c < 3; c++) {
      nrm[dst + c] = nrm[src + c];
      col[dst + c] = col[src + c];
    }
  }
  minY -= skirtDepth;

  const tris = N * N * 2 + ring.length * 2;
  const idx = new Uint16Array(tris * 3);
  let t = 0;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const a = j * V + i;
      const b = a + 1;
      const c = a + V;
      const d = c + 1;
      // Counter-clockwise seen from above (+y).
      idx[t++] = a; idx[t++] = c; idx[t++] = b;
      idx[t++] = b; idx[t++] = c; idx[t++] = d;
    }
  }
  for (let r = 0; r < ring.length; r++) {
    const a = ring[r];
    const b = ring[(r + 1) % ring.length];
    const sa = gridVerts + r;
    const sb = gridVerts + ((r + 1) % ring.length);
    // Outward-facing quad; the ring is walked clockwise seen from above.
    idx[t++] = a; idx[t++] = b; idx[t++] = sa;
    idx[t++] = b; idx[t++] = sb; idx[t++] = sa;
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('normal', new BufferAttribute(nrm, 3));
  geo.setAttribute('color', new BufferAttribute(col, 3));
  geo.setIndex(new BufferAttribute(idx, 1));
  const half = n.size / 2;
  const cy = (minY + maxY) / 2;
  geo.boundingSphere = new Sphere(new Vector3(0, cy, 0), Math.hypot(half, half, (maxY - minY) / 2));
  return geo;
}

function shade(h: number, ny: number, cover: number, out: Float32Array, o: number): void {
  const slope = 1 - ny; // 0 flat, ~0.3 steep
  let r: number, g: number, b: number;
  // Lowland: patchwork of grass and dry fields.
  const f = cover > 0.55 ? 1 : cover < 0.45 ? 0 : (cover - 0.45) / 0.1;
  r = LOW.r + (FIELD.r - LOW.r) * f;
  g = LOW.g + (FIELD.g - LOW.g) * f;
  b = LOW.b + (FIELD.b - LOW.b) * f;
  // Higher ground turns to scrub, steep ground to rock.
  const m = clamp01((h - 700) / 600);
  r += (MID.r - r) * m; g += (MID.g - g) * m; b += (MID.b - b) * m;
  const k = clamp01((slope - 0.12) / 0.15);
  r += (ROCK.r - r) * k; g += (ROCK.g - g) * k; b += (ROCK.b - b) * k;
  const s = clamp01((h - 1750) / 250) * (1 - k * 0.7);
  r += (SNOW.r - r) * s; g += (SNOW.g - g) * s; b += (SNOW.b - b) * s;
  const v = 0.92 + cover * 0.16; // subtle brightness variation
  out[o] = r * v;
  out[o + 1] = g * v;
  out[o + 2] = b * v;
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}
