import { MAP_HALF, WORLD_SIZE } from './heightfield';

/**
 * Terrain LOD selection, free of rendering so it can be tested headless.
 *
 * The root node covers the whole world. A node splits into four children while
 * the camera is closer than splitFactor × node size (3D distance from the
 * camera to the nearest point of the node's footprint, camera height taken
 * above local ground). Nodes beyond maxDistance are dropped; they are hidden
 * in haze anyway.
 */
export interface QuadNode {
  level: number;
  ix: number;
  iz: number;
  size: number;
  /** World-space centre (metres). */
  cx: number;
  cz: number;
  key: string;
}

export interface LodOptions {
  rootSize: number;
  maxLevel: number;
  splitFactor: number;
  maxDistance: number;
}

/** Level 8 has the spacing of the elevation data. Only the fitting round the airfield is finer. */
export const DATA_LEVEL = 8;
export const DEFAULT_LOD: LodOptions = { rootSize: WORLD_SIZE, maxLevel: 10, splitFactor: 1.15, maxDistance: 90_000 };

/** Grid cells per chunk side; a chunk has CELLS² × 2 triangles plus skirts. */
export const CHUNK_CELLS = 20;
export const TRIS_PER_CHUNK = CHUNK_CELLS * CHUNK_CELLS * 2 + 4 * CHUNK_CELLS * 2;
/** Open sea is flat: a square of this size is drawn with a few triangles and never split further. */
export const SEA_LEVEL = 6;

export function makeNode(level: number, ix: number, iz: number, rootSize: number): QuadNode {
  const size = rootSize / 2 ** level;
  return { level, ix, iz, size, cx: -rootSize / 2 + (ix + 0.5) * size, cz: -rootSize / 2 + (iz + 0.5) * size, key: `${level}/${ix}/${iz}` };
}

export function childrenOf(n: QuadNode, rootSize: number): QuadNode[] {
  const l = n.level + 1;
  const x = n.ix * 2;
  const z = n.iz * 2;
  return [makeNode(l, x, z, rootSize), makeNode(l, x + 1, z, rootSize), makeNode(l, x, z + 1, rootSize), makeNode(l, x + 1, z + 1, rootSize)];
}

export function distanceToNode(n: QuadNode, camX: number, camZ: number, camHeight: number): number {
  const h = n.size / 2;
  const dx = Math.max(0, Math.abs(camX - n.cx) - h);
  const dz = Math.max(0, Math.abs(camZ - n.cz) - h);
  return Math.hypot(dx, dz, Math.max(0, camHeight));
}

/** Does splitting this node show anything new? Not for open sea, nor below the spacing of the data. */
export function worthSplitting(n: QuadNode, sea: boolean, nearAirfield: boolean): boolean {
  if (sea) return n.level < SEA_LEVEL;
  if (Math.max(Math.abs(n.cx), Math.abs(n.cz)) - n.size / 2 >= MAP_HALF) return n.level < 6;
  return n.level < DATA_LEVEL || nearAirfield;
}

/**
 * Select the leaf set to draw.
 * @param canSplit lets the caller refuse a split (e.g. children not built yet).
 */
export function selectNodes(
  camX: number,
  camZ: number,
  camHeight: number,
  opts: LodOptions = DEFAULT_LOD,
  canSplit: (n: QuadNode, children: QuadNode[]) => boolean = () => true,
): QuadNode[] {
  const out: QuadNode[] = [];
  const visit = (n: QuadNode): void => {
    const d = distanceToNode(n, camX, camZ, camHeight);
    if (d > opts.maxDistance) return;
    if (n.level < opts.maxLevel && d < n.size * opts.splitFactor) {
      const kids = childrenOf(n, opts.rootSize);
      if (canSplit(n, kids)) {
        for (const k of kids) visit(k);
        return;
      }
    }
    out.push(n);
  };
  visit(makeNode(0, 0, 0, opts.rootSize));
  return out;
}
