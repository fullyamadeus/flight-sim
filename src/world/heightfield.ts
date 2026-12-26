import { Areas, distanceTo, type Polygon } from '../core/polygon';
import { MAP } from '../data/map';

/**
 * Height of the ground, metres above sea level: real elevation data, with the
 * level ground of the airfield fitted in. The same on every preset.
 *
 * The detailed map spans x, z in [-MAP_HALF, MAP_HALF]; a coarse surround
 * reaches WORLD_HALF. Until `setHeights` is called the world is flat sea.
 */
export const MAP_SIZE = 300_000;
export const MAP_HALF = MAP_SIZE / 2;
export const WORLD_SIZE = 600_000;
export const WORLD_HALF = WORLD_SIZE / 2;

/** Grid points per side, the detailed map and the surround. */
export const INNER_N = 2561;
export const OUTER_N = 513;
/** Spacing of the detailed grid, 117.2 m: the vertex spacing of quadtree level 8. */
export const GRID_STEP = MAP_SIZE / (INNER_N - 1);
const OUTER_STEP = WORLD_SIZE / (OUTER_N - 1);
/** Quarter metres to metres. */
const UNIT = 0.25;
/** The detailed map fades into the surround over this width inside its edge. */
const SEAM = 6000;

let inner: Int16Array | null = null;
let outer: Int16Array | null = null;

export function setHeights(innerGrid: Int16Array, outerGrid: Int16Array): void {
  if (innerGrid.length !== INNER_N * INNER_N || outerGrid.length !== OUTER_N * OUTER_N) throw new Error('height grid has the wrong size');
  inner = innerGrid;
  outer = outerGrid;
}

function sample(g: Int16Array, n: number, half: number, step: number, x: number, z: number): number {
  const u = Math.max(0, Math.min(n - 1.000001, (x + half) / step));
  const v = Math.max(0, Math.min(n - 1.000001, (z + half) / step));
  const i = Math.floor(u);
  const j = Math.floor(v);
  const fx = u - i;
  const fz = v - j;
  const k = j * n + i;
  const a = g[k]! + (g[k + 1]! - g[k]!) * fx;
  const b = g[k + n]! + (g[k + n + 1]! - g[k + n]!) * fx;
  return (a + (b - a) * fz) * UNIT;
}

/** Elevation data alone, without the airfield. */
export function naturalHeight(x: number, z: number): number {
  if (!inner || !outer) return 0;
  const edge = MAP_HALF - Math.max(Math.abs(x), Math.abs(z));
  if (edge >= SEAM) return sample(inner, INNER_N, MAP_HALF, GRID_STEP, x, z);
  const o = sample(outer, OUTER_N, WORLD_HALF, OUTER_STEP, x, z);
  if (edge <= 0) return o;
  const i = sample(inner, INNER_N, MAP_HALF, GRID_STEP, x, z);
  return o + ((i - o) * edge) / SEAM;
}

/** Height of the airfield's level ground. */
export const AIRFIELD_ELEVATION = MAP.airfield.elevation;
/** The airfield's level ground: its edge, world coordinates. */
const PAD: Polygon = MAP.airfield.layout.pad.map(([x, z]) => [x + MAP.airfield.position[0], z + MAP.airfield.position[1]]);
const PAD_AREA = new Areas([{ outer: PAD, holes: [] }]);
/** The model's own grass skirt: from the edge of the pad down to 3 m below it. */
const SKIRT = { width: 40, drop: 3 };
/** The terrain is sunk under the pad and `margin` beyond it. Then it rises to higher ground over `up`, or falls to lower ground over `down`. */
const SINK = { depth: 2.5, margin: 45, up: 400, down: 130 };
const PAD_MIDDLE: readonly [number, number] = [mean(PAD.map((p) => p[0])), mean(PAD.map((p) => p[1]))];
const PAD_RADIUS = Math.max(...PAD.map(([x, z]) => Math.hypot(x - PAD_MIDDLE[0], z - PAD_MIDDLE[1])));

function mean(v: number[]): number {
  return v.reduce((a, b) => a + b, 0) / v.length;
}

/** Distance to the airfield's level ground, 0 on it; Infinity more than `limit` away from its circle. */
export function padDistance(x: number, z: number, limit: number): number {
  return Math.hypot(x - PAD_MIDDLE[0], z - PAD_MIDDLE[1]) > PAD_RADIUS + limit ? Infinity : distanceTo(PAD, x, z);
}

/**
 * Height of the drawn terrain, which passes below the airfield. `step`: vertex
 * spacing of the mesh. Wide cells need a wider margin, or a triangle between a
 * sunk vertex and a natural one could rise through the pad.
 */
export function terrainHeight(x: number, z: number, step = 0): number {
  const h = naturalHeight(x, z);
  const margin = Math.max(SINK.margin, 1.5 * step);
  const d = padDistance(x, z, margin + SINK.up);
  if (d >= margin + SINK.up) return h;
  // Coarse cells are drawn from far away only, where the depth buffer resolves metres: sink them deeper.
  const low = AIRFIELD_ELEVATION - SINK.depth - 1e-4 * step * step;
  const u = Math.max(0, Math.min(1, (d - margin) / (h > low ? SINK.up : SINK.down)));
  return low + (h - low) * u * u * (3 - 2 * u);
}

/** Height of the ground: the airfield's level surface and its skirt, terrain elsewhere. The same on every preset. */
export function heightAt(x: number, z: number): number {
  const dx = x - PAD_MIDDLE[0];
  const dz = z - PAD_MIDDLE[1];
  const reach = PAD_RADIUS + SKIRT.width;
  if (dx * dx + dz * dz > reach * reach) return terrainHeight(x, z);
  if (PAD_AREA.contains(x, z)) return AIRFIELD_ELEVATION; // the common case on the ground: no terrain needed
  const h = terrainHeight(x, z);
  const d = distanceTo(PAD, x, z);
  return d < SKIRT.width ? Math.max(h, AIRFIELD_ELEVATION - (SKIRT.drop * d) / SKIRT.width) : h;
}

/** Normal of the drawn terrain via central differences with step `eps` (use the mesh spacing). */
export function normalAt(x: number, z: number, eps: number, out: Float32Array, o: number): void {
  const nx = terrainHeight(x - eps, z, eps) - terrainHeight(x + eps, z, eps);
  const nz = terrainHeight(x, z - eps, eps) - terrainHeight(x, z + eps, eps);
  const inv = 1 / Math.hypot(nx, 2 * eps, nz);
  out[o] = nx * inv;
  out[o + 1] = 2 * eps * inv;
  out[o + 2] = nz * inv;
}

/** Is a square open sea throughout, its edges included? Such a square is flat and needs no detail. */
export function isOpenSea(cx: number, cz: number, size: number): boolean {
  if (!inner || !outer) return true;
  const h = size / 2;
  if (padDistance(cx, cz, h * 1.5 + 1000) < h * 1.5 + 1000) return false;
  const all = (g: Int16Array, n: number, half: number, step: number): boolean => {
    const c = (v: number): number => Math.max(0, Math.min(n - 1, v));
    const i0 = c(Math.floor((cx - h + half) / step)), i1 = c(Math.ceil((cx + h + half) / step));
    const j0 = c(Math.floor((cz - h + half) / step)), j1 = c(Math.ceil((cz + h + half) / step));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (g[j * n + i] !== 0) return false;
    return true;
  };
  const far = Math.max(Math.abs(cx), Math.abs(cz)) + h;
  const near = Math.max(Math.abs(cx), Math.abs(cz)) - h;
  if (far > MAP_HALF - SEAM && !all(outer, OUTER_N, WORLD_HALF, OUTER_STEP)) return false;
  return near >= MAP_HALF || all(inner, INNER_N, MAP_HALF, GRID_STEP);
}
