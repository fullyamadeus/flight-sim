import { BufferAttribute, BufferGeometry, Group, Mesh, Sphere, Vector3, type Material } from 'three';
import { heightAt, isOpenSea, normalAt, padDistance, terrainHeight } from './heightfield';
import { CHUNK_CELLS, DATA_LEVEL, DEFAULT_LOD, selectNodes, worthSplitting, type LodOptions, type QuadNode } from './quadtree';
import type { FloatingOrigin } from '../core/FloatingOrigin';

/** How many missing chunks may be built per frame (hitch control). */
const BUILDS_PER_FRAME = 6;
/** Cached chunks kept before least-recently-used eviction. */
const CACHE_LIMIT = 700;

interface Chunk { node: QuadNode; mesh: Mesh; lastUsed: number }

/**
 * Quadtree-LOD terrain chunks, land and sea in one surface, so that nothing
 * overlaps and nothing flickers in the distance. Vertex x/z are relative to the
 * chunk centre so the mesh can be placed with the floating origin without
 * precision loss.
 */
export class Terrain {
  readonly group = new Group();
  private readonly cache = new Map<string, Chunk>();
  private readonly sea = new Map<string, boolean>();
  private readonly visible: Chunk[] = [];
  private frame = 0;
  visibleCount = 0;
  /** Ground farther away than this is not looked at, m: nothing is seen of it through the haze. */
  reach = Infinity;
  builtThisFrame = 0;

  constructor(private readonly material: Material, private readonly lod: LodOptions = DEFAULT_LOD) {
    this.group.name = 'terrain';
  }

  get cachedCount(): number { return this.cache.size; }

  private isSea(n: QuadNode): boolean {
    let s = this.sea.get(n.key);
    if (s === undefined) this.sea.set(n.key, (s = isOpenSea(n.cx, n.cz, n.size)));
    return s;
  }

  /** `all`: build everything now. Use it once before the first frame and after a jump. */
  update(cameraWorld: Vector3, origin: FloatingOrigin, all = false): void {
    this.frame++;
    let budget = all ? Infinity : BUILDS_PER_FRAME;
    this.builtThisFrame = 0;
    const ready = (n: QuadNode): boolean => {
      const c = this.cache.get(n.key);
      if (c) {
        c.lastUsed = this.frame; // also the squares above those drawn: without them the detail below is lost
        return true;
      }
      if (budget <= 0) return false;
      budget--;
      this.build(n);
      return true;
    };
    const camHeight = cameraWorld.y - heightAt(cameraWorld.x, cameraWorld.z);
    // Split only once all four children exist, so no holes or overlaps appear.
    const lod = this.reach < this.lod.maxDistance ? { ...this.lod, maxDistance: this.reach } : this.lod;
    const nodes = selectNodes(cameraWorld.x, cameraWorld.z, camHeight, lod, (n, kids) => {
      const nearField = n.level >= DATA_LEVEL && padDistance(n.cx, n.cz, n.size + 700) < n.size * 0.75 + 600;
      if (!worthSplitting(n, this.isSea(n), nearField)) return false;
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
    const mesh = new Mesh(buildChunkGeometry(n, this.isSea(n)), this.material);
    mesh.visible = false;
    this.group.add(mesh);
    const chunk = { node: n, mesh, lastUsed: this.frame };
    this.cache.set(n.key, chunk);
    return chunk;
  }

  private evict(): void {
    if (this.cache.size <= CACHE_LIMIT) return;
    const old = [...this.cache.values()].filter((c) => c.lastUsed < this.frame && c.node.level > 1).sort((a, b) => a.lastUsed - b.lastUsed);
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

/** Cells per side of an open-sea chunk. */
const SEA_CELLS = 2;

/** Grid of (cells+1)² vertices plus a skirt ring hanging below the edges. Open sea is flat and has neither detail nor skirt. */
export function buildChunkGeometry(n: QuadNode, sea = false): BufferGeometry {
  const N = sea ? SEA_CELLS : CHUNK_CELLS;
  const V = N + 1;
  const gridVerts = V * V;
  const skirtVerts = sea ? 0 : 4 * N; // one per border vertex (perimeter has 4N)
  const total = gridVerts + skirtVerts;
  const pos = new Float32Array(total * 3);
  const nrm = new Float32Array(total * 3);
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
      const h = sea ? 0 : terrainHeight(wx, wz, step);
      minY = Math.min(minY, h);
      maxY = Math.max(maxY, h);
      pos[k * 3] = wx - n.cx;
      pos[k * 3 + 1] = h;
      pos[k * 3 + 2] = wz - n.cz;
      if (sea) nrm[k * 3 + 1] = 1;
      else normalAt(wx, wz, step, nrm, k * 3);
    }
  }

  // Perimeter vertex indices, walked once around the border.
  const ring: number[] = [];
  if (!sea) {
    for (let i = 0; i < N; i++) ring.push(i); // north edge, west→east
    for (let j = 0; j < N; j++) ring.push(j * V + N); // east edge
    for (let i = N; i > 0; i--) ring.push(N * V + i); // south edge
    for (let j = N; j > 0; j--) ring.push(j * V); // west edge
  }
  const skirtDepth = sea ? 0 : Math.max(8, step * 0.1);
  for (let r = 0; r < ring.length; r++) {
    const src = ring[r]! * 3;
    const dst = (gridVerts + r) * 3;
    for (let c = 0; c < 3; c++) {
      pos[dst + c] = pos[src + c]! - (c === 1 ? skirtDepth : 0);
      nrm[dst + c] = nrm[src + c]!;
    }
  }
  minY -= skirtDepth;

  const idx = new Uint16Array((N * N * 2 + ring.length * 2) * 3);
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
    const a = ring[r]!;
    const b = ring[(r + 1) % ring.length]!;
    const sa = gridVerts + r;
    const sb = gridVerts + ((r + 1) % ring.length);
    // Outward-facing quad; the ring is walked clockwise seen from above.
    idx[t++] = a; idx[t++] = b; idx[t++] = sa;
    idx[t++] = b; idx[t++] = sb; idx[t++] = sa;
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('normal', new BufferAttribute(nrm, 3));
  geo.setIndex(new BufferAttribute(idx, 1));
  const half = n.size / 2;
  const cy = (minY + maxY) / 2;
  geo.boundingSphere = new Sphere(new Vector3(0, cy, 0), Math.hypot(half, half, (maxY - minY) / 2));
  return geo;
}
