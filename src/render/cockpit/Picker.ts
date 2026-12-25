import { Ray, SkinnedMesh, Vector3, type Mesh, type Object3D, type PerspectiveCamera, type Material } from 'three';
import type { Spot, Spots } from './spots';

/** A box whose centre is further than this behind the first panel in the way is hidden by it, m (ESTIMATED). */
const DEPTH_MARGIN = 0.04;
/** Structure a ray can hit; glass, lamps and mirrors do not hide a control. */
const SOLID = new Set(['panel', 'ext1', 'ext2']);

/**
 * Distance from the eye to the fixed parts of the cockpit along a ray. The
 * eye never moves, so each triangle gets a bounding cone once, and a ray
 * tests only the triangles whose cone it is in.
 */
export class Occluder {
  private readonly cone: Float32Array; // direction x, y, z and cosine of the half angle
  private readonly tri: Float32Array; // corners relative to the eye
  private readonly n: number;

  constructor(root: Object3D, private readonly eye: Vector3) {
    const tri: number[] = [];
    const cone: number[] = [];
    const v = [new Vector3(), new Vector3(), new Vector3()];
    const d = [new Vector3(), new Vector3(), new Vector3()];
    const axis = new Vector3();
    root.traverse((o) => {
      if (!(o instanceof SkinnedMesh) || !SOLID.has(((o as Mesh).material as Material).name)) return;
      const p = o.geometry.getAttribute('position');
      const joint = o.geometry.getAttribute('skinIndex');
      const ix = o.geometry.index!;
      for (let i = 0; i < ix.count; i += 3) {
        if (joint.getX(ix.getX(i)) !== 0) continue; // joint 0 is the fixed structure
        for (let k = 0; k < 3; k++) {
          v[k].fromBufferAttribute(p, ix.getX(i + k)).sub(eye);
          d[k].copy(v[k]).normalize();
          tri.push(v[k].x, v[k].y, v[k].z);
        }
        axis.copy(d[0]).add(d[1]).add(d[2]).normalize();
        const cos = Math.min(axis.dot(d[0]), axis.dot(d[1]), axis.dot(d[2]));
        // A cone of 90° or more does not bound the triangle: always test it.
        cone.push(axis.x, axis.y, axis.z, cos > 0.05 ? cos - 1e-6 : -2);
      }
    });
    this.tri = new Float32Array(tri);
    this.cone = new Float32Array(cone);
    this.n = cone.length / 4;
  }

  /** Metres to the first fixed surface along the unit vector `dir`, or Infinity. */
  distance(dir: Vector3): number {
    const { x, y, z } = dir;
    const c = this.cone;
    const t = this.tri;
    let best = Infinity;
    for (let i = 0; i < this.n; i++) {
      const q = i * 4;
      if (c[q] * x + c[q + 1] * y + c[q + 2] * z < c[q + 3]) continue;
      // Möller-Trumbore, ray origin at 0.
      const a = i * 9;
      const ax = t[a], ay = t[a + 1], az = t[a + 2];
      const e1x = t[a + 3] - ax, e1y = t[a + 4] - ay, e1z = t[a + 5] - az;
      const e2x = t[a + 6] - ax, e2y = t[a + 7] - ay, e2z = t[a + 8] - az;
      const px = y * e2z - z * e2y, py = z * e2x - x * e2z, pz = x * e2y - y * e2x;
      const det = e1x * px + e1y * py + e1z * pz;
      if (Math.abs(det) < 1e-12) continue;
      const u = -(ax * px + ay * py + az * pz) / det;
      if (u < 0 || u > 1) continue;
      const qx = -(ay * e1z - az * e1y), qy = -(az * e1x - ax * e1z), qz = -(ax * e1y - ay * e1x);
      const w = (x * qx + y * qy + z * qz) / det;
      if (w < 0 || u + w > 1) continue;
      const s = (e2x * qx + e2y * qy + e2z * qz) / det;
      if (s > 0.01 && s < best) best = s;
    }
    return best;
  }

  get origin(): Vector3 {
    return this.eye;
  }
}

/**
 * What the centre dot points at: of the boxes on the ray that no panel hides,
 * the one whose centre is nearest the ray. Controls come before lamps,
 * displays and instruments; anything on the stick comes last, so the stick
 * never blocks a click.
 */
export class Picker {
  private readonly ray = new Ray();
  private readonly c = new Vector3();
  private readonly hit = new Vector3();

  constructor(private readonly spots: Spots, private readonly occluder: Occluder) {}

  /** Along the camera's axis. `stick`: the stick is shown. */
  pick(camera: PerspectiveCamera, stick = true): Spot | null {
    camera.getWorldDirection(this.c);
    return this.along(this.c, stick);
  }

  along(dir: Vector3, stick = true): Spot | null {
    this.ray.set(this.occluder.origin, this.ray.direction.copy(dir).normalize());
    const wall = this.occluder.distance(this.ray.direction) + DEPTH_MARGIN;
    let best: Spot | null = null;
    let rank = Infinity;
    let dist = Infinity;
    for (const s of this.spots.all) {
      const onStick = s.carrier === this.spots.stick;
      if (onStick && !stick) continue;
      const r = onStick ? 4 : s.kind === 'control' || s.kind === 'inert' ? 0 : s.kind === 'lamp' ? 1 : s.kind === 'display' ? 2 : 3;
      if (r > rank) continue;
      const box = this.spots.boxOf(s);
      if (!this.ray.intersectBox(box, this.hit)) continue;
      box.getCenter(this.c);
      if (!onStick && this.hit.copy(this.c).sub(this.ray.origin).dot(this.ray.direction) > wall) continue;
      const d = this.ray.distanceToPoint(this.c);
      if (r === rank && d >= dist) continue;
      best = s;
      rank = r;
      dist = d;
    }
    return best;
  }
}
