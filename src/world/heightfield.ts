/**
 * Placeholder procedural heightfield for the performance test (M1).
 * Replaced by real DEM tiles in M4. Deterministic: same input, same height.
 *
 * Units: metres. Map spans x, z in [-MAP_HALF, MAP_HALF].
 */
export const MAP_SIZE = 300_000;
export const MAP_HALF = MAP_SIZE / 2;

/** Airfield reference point (map centre) and the radius flattened around it. */
export const AIRFIELD_FLAT_RADIUS = 2600;
export const AIRFIELD_BLEND = 1800;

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

/** Raw terrain before airfield flattening. */
function rawHeight(x: number, z: number): number {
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

export const AIRFIELD_ELEVATION = Math.round(rawHeight(0, 0));

export function heightAt(x: number, z: number): number {
  const h = rawHeight(x, z);
  const r = Math.hypot(x, z);
  if (r >= AIRFIELD_FLAT_RADIUS + AIRFIELD_BLEND) return h;
  if (r <= AIRFIELD_FLAT_RADIUS) return AIRFIELD_ELEVATION;
  const u = (r - AIRFIELD_FLAT_RADIUS) / AIRFIELD_BLEND;
  const s = u * u * (3 - 2 * u);
  return AIRFIELD_ELEVATION + (h - AIRFIELD_ELEVATION) * s;
}

/** Normal via central differences with step `eps` (use the mesh spacing). */
export function normalAt(x: number, z: number, eps: number, out: Float32Array, o: number): void {
  const dx = heightAt(x + eps, z) - heightAt(x - eps, z);
  const dz = heightAt(x, z + eps) - heightAt(x, z - eps);
  const nx = -dx;
  const ny = 2 * eps;
  const nz = -dz;
  const inv = 1 / Math.hypot(nx, ny, nz);
  out[o] = nx * inv;
  out[o + 1] = ny * inv;
  out[o + 2] = nz * inv;
}

/** Cheap per-position variation in [0, 1) for land-cover tint. */
export function coverNoise(x: number, z: number): number {
  return valueNoise(x / 1400, z / 1400) * 0.6 + valueNoise(x / 380, z / 380) * 0.4;
}
