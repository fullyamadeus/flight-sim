/** Solid objects of the airfield as upright boxes. Pure functions, no rendering, same on every preset. */
export interface Collider {
  kind: string; x: number; z: number;
  /** Half sizes across and along the heading. */
  hx: number; hz: number; heading: number; y0: number; y1: number;
}
export interface Point3 { x: number; y: number; z: number }
export interface Prepared extends Collider { c: number; s: number; r2: number; reach: number }

export class AirfieldCollision {
  private readonly boxes: Prepared[];
  private readonly top: number;
  constructor(colliders: readonly Collider[]) {
    this.boxes = colliders.map((b) => {
      const a = (b.heading * Math.PI) / 180;
      return { ...b, c: Math.cos(a), s: Math.sin(a), r2: b.hx * b.hx + b.hz * b.hz, reach: Math.hypot(b.hx, b.hz) };
    });
    this.top = this.boxes.reduce((m, b) => Math.max(m, b.y1), 0);
  }
  /** The boxes within `r` of a point, seen from above: test many points against these only. */
  near(x: number, z: number, r: number, out: Prepared[] = []): Prepared[] {
    out.length = 0;
    for (const b of this.boxes) {
      const d = r + b.reach, dx = x - b.x, dz = z - b.z;
      if (dx * dx + dz * dz < d * d) out.push(b);
    }
    return out;
  }
  /** First box that contains any of the points (airfield frame), or null. */
  hit(points: readonly Point3[], boxes: readonly Prepared[] = this.boxes): Collider | null {
    for (const p of points) {
      if (p.y > this.top) continue;
      for (const b of boxes) {
        const dx = p.x - b.x, dz = p.z - b.z;
        if (dx * dx + dz * dz > b.r2 || p.y < b.y0 || p.y > b.y1) continue;
        if (Math.abs(dx * b.c + dz * b.s) <= b.hx && Math.abs(dx * b.s - dz * b.c) <= b.hz) return b;
      }
    }
    return null;
  }
}
