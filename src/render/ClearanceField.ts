import { Mesh, SkinnedMesh, Vector3, type Object3D } from 'three';

/** Size of a cell, m, and how far the grid reaches beyond the model, m. */
const CELL = 0.2;
const MARGIN = 2;
/** Points on the surface are at most this far apart, so that no cell of it is missed. */
const SPACING = 0.15;
const FAR = 1e9;

/**
 * Distance to the surface of a model, from a grid in the model's own frame.
 * Built once for the pose the model has then. The menu camera keeps away from
 * the aircraft with it: looking up a distance costs next to nothing.
 */
export class ClearanceField {
  private readonly min = new Vector3(Infinity, Infinity, Infinity);
  private readonly n: [number, number, number];
  private readonly dist: Float32Array;

  /** `root`: posed, with its world matrices up to date; its own frame is the frame of the field. `extra`: more points to keep away from. */
  constructor(root: Object3D, extra: readonly Vector3[] = []) {
    const points = [...surfacePoints(root), ...extra];
    const max = new Vector3(-Infinity, -Infinity, -Infinity);
    for (const p of points) {
      this.min.min(p);
      max.max(p);
    }
    this.min.addScalar(-MARGIN);
    const size = max.addScalar(MARGIN).sub(this.min);
    this.n = [size.x, size.y, size.z].map((s) => Math.ceil(s / CELL) + 1) as [number, number, number];
    const [nx, ny, nz] = this.n;
    const d = new Float32Array(nx * ny * nz).fill(FAR);
    for (const p of points) d[this.index(Math.round((p.x - this.min.x) / CELL), Math.round((p.y - this.min.y) / CELL), Math.round((p.z - this.min.z) / CELL))] = 0;
    // Exact squared distances, one axis after the other.
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) sweep(d, this.index(0, j, k), 1, nx);
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) sweep(d, this.index(i, 0, k), nx, ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) sweep(d, this.index(i, j, 0), nx * ny, nz);
    for (let i = 0; i < d.length; i++) d[i] = Math.sqrt(d[i]) * CELL;
    this.dist = d;
  }

  private index(i: number, j: number, k: number): number {
    return i + this.n[0] * (j + this.n[1] * k);
  }

  /** Metres to the surface, right to about a cell (0.2 m). Outside the grid: never more than the true distance. */
  at(p: Vector3): number {
    let out = 0;
    const cell = (v: number, n: number): number => {
      const c = Math.max(0, Math.min(n - 1, v));
      out += (v - c) ** 2;
      return Math.round(c);
    };
    const i = cell((p.x - this.min.x) / CELL, this.n[0]);
    const j = cell((p.y - this.min.y) / CELL, this.n[1]);
    const k = cell((p.z - this.min.z) / CELL, this.n[2]);
    const inside = this.dist[this.index(i, j, k)];
    const away = Math.sqrt(out) * CELL;
    return Math.max(away, inside - away);
  }
}

/** Points all over the visible triangles, in the frame of `root`. */
export function surfacePoints(root: Object3D): Vector3[] {
  const out: Vector3[] = [];
  const toRoot = root.matrixWorld.clone().invert();
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    for (let q: Object3D | null = o; q && q !== root; q = q.parent) if (!q.visible) return; // flames, chute
    const pos = o.geometry.getAttribute('position');
    const index = o.geometry.index;
    const vertex = (i: number, v: Vector3): Vector3 => {
      const k = index ? index.getX(i) : i;
      v.fromBufferAttribute(pos, k);
      if (o instanceof SkinnedMesh) o.applyBoneTransform(k, v);
      return v.applyMatrix4(o.matrixWorld).applyMatrix4(toRoot);
    };
    const n = index ? index.count : pos.count;
    for (let i = 0; i + 2 < n; i += 3) {
      vertex(i, a);
      vertex(i + 1, b).sub(a);
      vertex(i + 2, c).sub(a);
      const steps = Math.max(1, Math.ceil(Math.max(b.length(), c.length(), b.distanceTo(c)) / SPACING));
      for (let u = 0; u <= steps; u++) for (let v = 0; u + v <= steps; v++) out.push(a.clone().addScaledVector(b, u / steps).addScaledVector(c, v / steps));
    }
  });
  return out;
}

/** Squared distance transform of one line of the grid (Felzenszwalb and Huttenlocher), in cells. */
const f = new Float64Array(512);
const v = new Int32Array(512);
const z = new Float64Array(513);
function sweep(d: Float32Array, start: number, stride: number, n: number): void {
  let k = 0;
  let any = false;
  for (let q = 0; q < n; q++) {
    f[q] = d[start + q * stride];
    any ||= f[q] < FAR;
  }
  if (!any) return;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * (q - v[k]));
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * (q - v[k]));
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    d[start + q * stride] = (q - v[k]) ** 2 + f[v[k]];
  }
}
