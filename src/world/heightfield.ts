import { Areas, distanceTo, type Polygon } from '../core/polygon';
import { MAP } from '../data/map';

/**
 * Placeholder procedural heightfield, with the level ground of the airfield in
 * it. Replaced by real DEM tiles in M4.4. Deterministic: same input, same height.
 *
 * Units: metres. Map spans x, z in [-MAP_HALF, MAP_HALF].
 */
export const MAP_SIZE = 300_000;
export const MAP_HALF = MAP_SIZE / 2;

/** Height of the airfield's level ground. */
export const AIRFIELD_ELEVATION = MAP.airfield.elevation;
/** The airfield's level ground: its edge, world coordinates. */
const PAD: Polygon = MAP.airfield.layout.pad.map(([x, z]) => [x + MAP.airfield.position[0], z + MAP.airfield.position[1]]);
const PAD_AREA = new Areas([{ outer: PAD, holes: [] }]);
/** The model's own grass skirt: from the edge of the pad down to 3 m below it. */
const SKIRT = { width: 40, drop: 3 };
/** The terrain is sunk under the pad and this far beyond it, then blends to its natural height. */
const SINK = { depth: 2.5, margin: 100, blend: 500 };
/** No point farther than this from the middle of the pad is affected (the coarsest cells widen the margin). */
const PAD_MIDDLE: readonly [number, number] = [mean(PAD.map((p) => p[0])), mean(PAD.map((p) => p[1]))];
const PAD_RADIUS = Math.max(...PAD.map(([x, z]) => Math.hypot(x - PAD_MIDDLE[0], z - PAD_MIDDLE[1])));

function mean(v: number[]): number {
  return v.reduce((a, b) => a + b, 0) / v.length;
}

/**
 * The placeholder landscape was made around a north-south runway in lowland at
 * the map centre. It has moved and turned with the runway, so that what lies
 * around the airfield is what the circuit and the benchmark were flown over.
 */
const HEADING = (MAP.runway.heading_deg * Math.PI) / 180;
const SIN = Math.sin(HEADING);
const COS = Math.cos(HEADING);
function landscape(x: number, z: number): [number, number] {
  const dx = x - MAP.runway.centre[0];
  const dz = z - MAP.runway.centre[1];
  return [dx * COS + dz * SIN, dz * COS - dx * SIN];
}

function hash2(ix: number, iz: number): number {
  let h = Math.imul(ix | 0, 0x27d4eb2d) ^ Math.imul(iz | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function valueNoise(x: number, z: number): number {
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const fx = x - x0;
  const fz = z - z0;
  const sx = fx * fx * (3 - 2 * fx);
  const sz = fz * fz * (3 - 2 * fz);
  const a = hash2(x0, z0);
  const b = hash2(x0 + 1, z0);
  const c = hash2(x0, z0 + 1);
  const d = hash2(x0 + 1, z0 + 1);
  return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sz; // [0, 1)
}

const OCTAVES = 7;
const BASE_WAVELENGTH = 26_000;

/** Natural terrain, without the airfield. */
function rawHeight(wx: number, wz: number): number {
  const [x, z] = landscape(wx, wz);
  let amp = 1;
  let freq = 1 / BASE_WAVELENGTH;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < OCTAVES; i++) {
    // Offset each octave to break grid alignment.
    sum += amp * valueNoise(x * freq + i * 17.3, z * freq - i * 9.1);
    norm += amp;
    amp *= 0.48;
    freq *= 2.03;
  }
  const n = sum / norm; // ~[0.2, 0.8]
  // Broad lowland with hills and a few higher ridges.
  const t = Math.max(0, n - 0.32) / 0.5;
  return 120 + 1900 * t * t * t + 260 * t;
}

/**
 * Height of the drawn terrain, which passes below the airfield. `step`: vertex
 * spacing of the mesh. Wide cells need a wider margin, or a triangle between a
 * sunk vertex and a natural one could rise through the pad.
 */
export function terrainHeight(x: number, z: number, step = 0): number {
  const h = rawHeight(x, z);
  const margin = Math.max(SINK.margin, 1.5 * step);
  const r = Math.hypot(x - PAD_MIDDLE[0], z - PAD_MIDDLE[1]);
  if (r >= PAD_RADIUS + margin + SINK.blend) return h;
  const u = Math.max(0, Math.min(1, (distanceTo(PAD, x, z) - margin) / SINK.blend));
  // Coarse cells are drawn from far away only, where the depth buffer resolves metres: sink them deeper.
  const low = AIRFIELD_ELEVATION - SINK.depth - 1e-4 * step * step;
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
  const dx = terrainHeight(x + eps, z, eps) - terrainHeight(x - eps, z, eps);
  const dz = terrainHeight(x, z + eps, eps) - terrainHeight(x, z - eps, eps);
  const nx = -dx;
  const ny = 2 * eps;
  const nz = -dz;
  const inv = 1 / Math.hypot(nx, ny, nz);
  out[o] = nx * inv;
  out[o + 1] = ny * inv;
  out[o + 2] = nz * inv;
}

/** Cheap per-position variation in [0, 1) for land-cover tint. */
export function coverNoise(wx: number, wz: number): number {
  const [x, z] = landscape(wx, wz);
  return valueNoise(x / 1400, z / 1400) * 0.6 + valueNoise(x / 380, z / 380) * 0.4;
}
