/** One small seamless picture from which every cloud layer is made, for the graphics card and for the CPU alike. */
import * as THREE from 'three';

export const NOISE_N = 256;
/** Slopes are stored as 0.5 + slope * this; a slope is the change of height per whole tile. */
export const SLOPE = 0.025;

function hash(x: number, y: number, s: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(s, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Gradient noise that repeats after `period` cells, about -1 .. 1. */
function gradient(x: number, y: number, period: number, seed: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const g = (i: number, j: number): number => {
    const a = hash(((ix + i) % period + period) % period, ((iy + j) % period + period) % period, seed) * 2 * Math.PI;
    return Math.cos(a) * (fx - i) + Math.sin(a) * (fy - j);
  };
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  return (g(0, 0) * (1 - u) + g(1, 0) * u) * (1 - v) + (g(0, 1) * (1 - u) + g(1, 1) * u) * v;
}
/** `billow`: round heads with sharp valleys, as clouds have from above; otherwise soft waves. */
function layer(n: number, seed: number, cells: number, octaves: number, billow: number): Float32Array {
  const d = new Float32Array(n * n);
  let lo = Infinity, hi = -Infinity;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    let s = 0, amp = 1;
    for (let o = 0; o < octaves; o++) {
      const p = cells * 2 ** o, g = gradient((i / n) * p, (j / n) * p, p, seed + o);
      s += amp * (billow * (1 - 2.6 * Math.abs(g)) + (1 - billow) * g * 1.4); amp *= 0.5;
    }
    d[j * n + i] = s; lo = Math.min(lo, s); hi = Math.max(hi, s);
  }
  for (let i = 0; i < d.length; i++) d[i] = (d[i]! - lo) / (hi - lo);
  return d;
}

export class CloudNoise {
  /** r: height, g and b: its slope along x and z, a: soft waves of their own. */
  readonly map: THREE.DataTexture;
  private readonly height: Float32Array;

  constructor() {
    const n = NOISE_N, h = (this.height = layer(n, 11, 4, 5, 0.75)), soft = layer(n, 57, 3, 5, 0.15), d = new Uint8Array(n * n * 4);
    const at = (i: number, j: number): number => h[((j + n) % n) * n + ((i + n) % n)]!;
    const slope = (v: number): number => Math.min(255, Math.max(0, Math.round((0.5 + v * SLOPE) * 255)));
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++)
      d.set([Math.round(at(i, j) * 255), slope(((at(i + 1, j) - at(i - 1, j)) * n) / 2), slope(((at(i, j + 1) - at(i, j - 1)) * n) / 2), Math.round(soft[j * n + i]! * 255)], (j * n + i) * 4);
    this.map = new THREE.DataTexture(d, n, n, THREE.RGBAFormat);
    this.map.wrapS = this.map.wrapT = THREE.RepeatWrapping; this.map.magFilter = THREE.LinearFilter; this.map.minFilter = THREE.LinearMipmapLinearFilter;
    this.map.generateMipmaps = true; this.map.anisotropy = 4; this.map.needsUpdate = true;
  }

  /** The height channel at texture coordinates, as the graphics card reads it. */
  at(u: number, v: number): number {
    const n = NOISE_N, x = u * n - 0.5, y = v * n - 0.5, i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
    const g = (a: number, b: number): number => this.height[(((j + b) % n) + n) % n * n + (((i + a) % n) + n) % n]!;
    return (g(0, 0) * (1 - fx) + g(1, 0) * fx) * (1 - fy) + (g(0, 1) * (1 - fx) + g(1, 1) * fx) * fy;
  }
}
