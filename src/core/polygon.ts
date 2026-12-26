/** Plane polygons on the ground, x/z in metres. Pure functions. */
export type Point2 = readonly [number, number];
export type Polygon = readonly Point2[];

export function inside(poly: Polygon, x: number, z: number): boolean {
  let r = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) r = !r;
  }
  return r;
}

/** Distance to the polygon, 0 inside it. */
export function distanceTo(poly: Polygon, x: number, z: number): number {
  if (inside(poly, x, z)) return 0;
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, az] = poly[j];
    const dx = poly[i][0] - ax;
    const dz = poly[i][1] - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, (ax + t * dx - x) ** 2 + (az + t * dz - z) ** 2);
  }
  return Math.sqrt(best);
}

const BAND = 10; // m

/**
 * One closed outline, prepared for the fixed step: its edges are sorted into
 * bands of z, so that a test looks at a few edges and not at hundreds.
 */
class Outline {
  private readonly x0: number;
  private readonly x1: number;
  private readonly z0: number;
  /** Per band: x at z = 0 of the edge's line, its slope dx/dz, and its lower and upper z, for every edge that is in it. */
  private readonly bands: Float64Array[];

  constructor(poly: Polygon) {
    const xs = poly.map((p) => p[0]);
    const zs = poly.map((p) => p[1]);
    this.x0 = Math.min(...xs);
    this.x1 = Math.max(...xs);
    this.z0 = Math.min(...zs);
    const lists: number[][] = Array.from({ length: Math.floor((Math.max(...zs) - this.z0) / BAND) + 1 }, () => []);
    poly.forEach(([xi, zi], i) => {
      const [xj, zj] = poly[(i || poly.length) - 1];
      if (zi === zj) return;
      const slope = (xj - xi) / (zj - zi);
      const lo = Math.min(zi, zj);
      const hi = Math.max(zi, zj);
      for (let b = Math.floor((lo - this.z0) / BAND); b <= Math.floor((hi - this.z0) / BAND); b++) lists[b].push(xi - zi * slope, slope, lo, hi);
    });
    this.bands = lists.map((l) => Float64Array.from(l));
  }

  contains(x: number, z: number): boolean {
    if (x < this.x0 || x > this.x1 || z < this.z0) return false;
    const e = this.bands[Math.floor((z - this.z0) / BAND)];
    if (!e) return false;
    let r = false;
    for (let i = 0; i < e.length; i += 4) if (z >= e[i + 2] && z < e[i + 3] && x < e[i] + z * e[i + 1]) r = !r;
    return r;
  }
}

/** Areas that may have holes. */
export class Areas {
  private readonly items: { outer: Outline; holes: Outline[] }[];

  constructor(areas: readonly { outer: Polygon; holes: readonly Polygon[] }[]) {
    this.items = areas.map((a) => ({ outer: new Outline(a.outer), holes: a.holes.map((h) => new Outline(h)) }));
  }

  contains(x: number, z: number): boolean {
    for (const a of this.items) if (a.outer.contains(x, z) && !a.holes.some((h) => h.contains(x, z))) return true;
    return false;
  }
}
