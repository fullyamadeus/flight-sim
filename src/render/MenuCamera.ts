import { Matrix4, Quaternion, Vector3 } from 'three';
import type { Collider } from '../sim/AirfieldCollision';
import type { PoseSnapshot } from '../sim/Simulation';

const DEG = Math.PI / 180;

/** Limits of the menu camera, m and rad. */
export const MENU_CAMERA = {
  /** Lowest height above the ground. */
  ground: 0.3,
  /** Distance kept from the aircraft's skin, and the least that is ever allowed; the field is right to about 0.2 m. */
  aircraft: 0.8,
  aircraftLeast: 0.5,
  /** Distance kept from the boxes of buildings, vehicles and people. */
  box: 0.6,
  boxLeast: 0.4,
  far: 28,
  pitchMax: 85 * DEG,
  /** The point looked at moves along the fuselage: from the nose cone to the nozzles, body frame. */
  slide: [-9.5, 7] as const,
  fov: 40,
  /** The near plane comes closer only when something is near, so that far away nothing flickers. */
  near: [0.25, 1] as const,
} as const;
/** First view: from the front right, where the sun stands. */
const START = { yaw: 142 * DEG, pitch: 7 * DEG, slide: -0.8, distance: 19 };
const DAMPING = 0.11; // s
/** The camera looks this far to the sides for obstacles, so that it starts to give way before it is there. */
const AHEAD = 40 * DEG;
const AHEAD_STEP = 8 * DEG;
/** It has given way completely this much before the obstacle, which leaves time for the damping. */
const EARLY = 12 * DEG;
/** It gives way outwards and inwards by this much per radian of turn, m. */
const GIVE_OUT = 7;
const GIVE_IN = 28;
const LEAST = 0.3;

interface View {
  /** 0 = from behind, 90° = from the right; pitch: up. */
  yaw: number;
  pitch: number;
  slide: number;
  distance: number;
}

/**
 * The camera of the main menu: turns round the standing aircraft, zooms, and
 * moves the point it looks at along the fuselage. It never enters the ground,
 * the aircraft, a building, a vehicle or a person: along each line of sight
 * there is a nearest distance (the aircraft's skin) and a farthest (the first
 * obstacle), and it stays between them.
 */
export class MenuCamera {
  readonly world = new Vector3();
  readonly orientation = new Quaternion();
  near = 1;
  private goal: View = { ...START };
  private now: View = { ...START };
  private good: View = { ...START };
  private readonly inverse = new Quaternion();
  private readonly target = new Vector3();
  private readonly dir = new Vector3();
  private readonly p = new Vector3();
  private readonly right = new Vector3();
  private readonly up = new Vector3();
  private readonly m = new Matrix4();
  private readonly boxes: { b: Collider; c: number; s: number }[];
  private readonly range = { min: 0, max: 0 };
  private readonly offsets: [number, number, number][] = [];

  /**
   * `clearance`: distance from a point in the body frame to the aircraft's skin.
   * `boxes`: everything else to stay out of, world coordinates.
   */
  constructor(
    private readonly pose: PoseSnapshot,
    private readonly clearance: (body: Vector3) => number,
    boxes: readonly Collider[],
    private readonly groundHeight: (x: number, z: number) => number,
  ) {
    this.boxes = boxes.map((b) => ({ b, c: Math.cos(b.heading * DEG), s: Math.sin(b.heading * DEG) }));
    const n = Math.round(AHEAD / AHEAD_STEP);
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) if ((i || j) && i * i + j * j <= n * n) this.offsets.push([i * AHEAD_STEP, j * AHEAD_STEP, Math.max(0, Math.hypot(i, j) * AHEAD_STEP - EARLY)]);
    this.reset();
  }

  /** The first view again. */
  reset(): void {
    this.goal = { ...START };
    this.now = { ...START };
    this.good = { ...START };
    this.inverse.copy(this.pose.orientation).invert();
    this.update(0);
  }

  /** Left drag. */
  turn(dYaw: number, dPitch: number): void {
    this.goal.yaw += dYaw;
    this.goal.pitch = clamp(this.goal.pitch + dPitch, -MENU_CAMERA.pitchMax, MENU_CAMERA.pitchMax);
  }

  /** Mouse wheel: + away, − closer. */
  zoom(notches: number): void {
    // From where the camera is, not from a wish that an obstacle did not allow.
    this.goal.distance = clamp(this.now.distance * Math.exp(notches * 0.12), LEAST, MENU_CAMERA.far);
  }

  /** Right drag: moves the point looked at so that the aircraft follows the mouse. `dx`, `dy`: parts of the picture's height, y down. */
  drag(dx: number, dy: number): void {
    const axis = this.dir.set(0, 0, 1).applyQuaternion(this.pose.orientation);
    const x = axis.dot(this.right.set(1, 0, 0).applyQuaternion(this.orientation));
    const y = -axis.dot(this.up.set(0, 1, 0).applyQuaternion(this.orientation));
    const metres = 2 * Math.tan((MENU_CAMERA.fov / 2) * DEG) * this.now.distance;
    // From straight ahead or behind the fuselage hardly moves on the screen: keep the pace within reason.
    const along = (dx * x + dy * y) / Math.max(0.3, Math.hypot(x, y));
    this.goal.slide = clamp(this.goal.slide - along * metres, ...MENU_CAMERA.slide);
  }

  /** Once per drawn frame. */
  update(dt: number): void {
    const k = 1 - Math.exp(-dt / DAMPING);
    const { goal, now } = this;
    const rest = Math.abs(goal.yaw - now.yaw) + Math.abs(goal.pitch - now.pitch) + Math.abs(goal.slide - now.slide) + Math.abs(goal.distance - this.settled.distance);
    if (dt > 0 && rest < 1e-5 && Math.abs(this.settled.last - now.distance) < 1e-5) return; // nothing has moved
    this.settled.distance = goal.distance;
    this.settled.last = now.distance;
    now.yaw += (goal.yaw - now.yaw) * k;
    now.pitch += (goal.pitch - now.pitch) * k;
    now.slide += (goal.slide - now.slide) * k;

    // The distance the player wants, giving way before an obstacle is reached; then, without delay, the true limits.
    this.aim(now.slide);
    this.lookAhead(now.yaw, now.pitch);
    const want = this.range.min > this.range.max ? this.range.min : clamp(goal.distance, this.range.min, this.range.max);
    now.distance += (want - now.distance) * (dt > 0 ? k : 1);
    for (let i = 0; i < 4; i++) {
      this.limits(now.yaw, now.pitch);
      now.distance = this.range.min > this.range.max ? this.range.max : clamp(now.distance, this.range.min, this.range.max);
      if (!this.liftOffGround(now)) break;
    }
    if (goal.pitch < now.pitch && this.onGround) goal.pitch = now.pitch;
    this.place(now);
    if (this.allowed(this.world)) Object.assign(this.good, now);
    else {
      Object.assign(now, this.good);
      this.aim(now.slide);
      this.place(now);
    }
    this.m.lookAt(this.world, this.target, this.up.set(0, 1, 0));
    this.orientation.setFromRotationMatrix(this.m);
    const free = Math.min(this.world.y - this.groundHeight(this.world.x, this.world.z), this.skin(this.world), this.toBoxes(this.world));
    this.near = clamp(free / 2, ...MENU_CAMERA.near);
  }

  /** Whether a point keeps the least distances to everything. */
  allowed(p: Vector3): boolean {
    const l = MENU_CAMERA;
    return p.y >= this.groundHeight(p.x, p.z) + l.ground - 1e-6 && this.skin(p) >= l.aircraftLeast && this.toBoxes(p) >= l.boxLeast;
  }

  private onGround = false;
  /** Distances wished for and reached at the last update. */
  private readonly settled = { distance: NaN, last: NaN };

  /** Raises the pitch if the camera would be too low. Returns whether it did. */
  private liftOffGround(v: View): boolean {
    this.place(v);
    const floor = this.groundHeight(this.world.x, this.world.z) + MENU_CAMERA.ground;
    this.onGround = this.world.y < floor + 1e-3;
    if (this.world.y >= floor) return false;
    v.pitch = Math.max(v.pitch, Math.asin(clamp((floor + 1e-4 - this.target.y) / v.distance, -1, 1)));
    return true;
  }

  private aim(slide: number): void {
    this.target.set(0, 0, slide).applyQuaternion(this.pose.orientation).add(this.pose.position);
  }

  private place(v: View): void {
    this.world.copy(this.target).addScaledVector(this.direction(v.yaw, v.pitch), v.distance);
  }

  /** From the point looked at to the camera. Yaw turns with the aircraft's heading. */
  private direction(yaw: number, pitch: number): Vector3 {
    const c = Math.cos(pitch);
    this.dir.set(Math.sin(yaw) * c, 0, Math.cos(yaw) * c).applyQuaternion(this.pose.orientation);
    const flat = Math.hypot(this.dir.x, this.dir.z) || 1;
    return this.dir.set((this.dir.x / flat) * c, Math.sin(pitch), (this.dir.z / flat) * c);
  }

  private skin(world: Vector3): number {
    return this.clearance(this.p.copy(world).sub(this.pose.position).applyQuaternion(this.inverse));
  }

  /** Nearest and farthest distance along one line of sight, into `range`. */
  private limits(yaw: number, pitch: number): void {
    const d = this.direction(yaw, pitch);
    const t = this.target;
    let max: number = MENU_CAMERA.far;
    for (const { b, c, s } of this.boxes) {
      const g = MENU_CAMERA.box;
      // Into the frame of the box, then the usual slab test.
      const ox = (t.x - b.x) * c + (t.z - b.z) * s;
      const oz = -(t.x - b.x) * s + (t.z - b.z) * c;
      const dx = d.x * c + d.z * s;
      const dz = -d.x * s + d.z * c;
      let t0 = 0;
      let t1 = max;
      for (const [o, v, lo, hi] of [[ox, dx, -b.hx - g, b.hx + g], [oz, dz, -b.hz - g, b.hz + g], [t.y, d.y, b.y0 - g, b.y1 + g]]) {
        if (Math.abs(v) < 1e-9) {
          if (o < lo || o > hi) t1 = -1;
          continue;
        }
        const p = (lo - o) / v;
        const q = (hi - o) / v;
        t0 = Math.max(t0, Math.min(p, q));
        t1 = Math.min(t1, Math.max(p, q));
      }
      if (t0 < t1) max = t0;
    }
    // From outside towards the aircraft, until its skin is near.
    let r = max;
    const q = this.right;
    while (r > LEAST) {
      const free = this.skin(q.copy(t).addScaledVector(d, r)) - MENU_CAMERA.aircraft;
      if (free <= 0) break;
      r -= Math.max(free, 0.04);
    }
    this.range.max = max;
    this.range.min = Math.max(LEAST, Math.min(r + 0.04, max));
  }

  /** The limits, softened: what lies to the side already counts, less and less with the angle. */
  private lookAhead(yaw: number, pitch: number): void {
    this.limits(yaw, pitch);
    let { min, max } = this.range;
    const wide = 1 / Math.max(0.2, Math.cos(pitch));
    for (const [a, b, angle] of this.offsets) {
      const p = pitch + b;
      if (Math.abs(p) > MENU_CAMERA.pitchMax) continue;
      this.limits(yaw + a * wide, p);
      min = Math.max(min, this.range.min - GIVE_OUT * angle);
      max = Math.min(max, this.range.max + GIVE_IN * angle);
    }
    this.range.min = min;
    this.range.max = max;
  }

  /** Distance to the nearest box, 0 inside one. */
  private toBoxes(p: Vector3): number {
    let best = Infinity;
    for (const { b, c, s } of this.boxes) {
      const x = Math.max(0, Math.abs((p.x - b.x) * c + (p.z - b.z) * s) - b.hx);
      const z = Math.max(0, Math.abs(-(p.x - b.x) * s + (p.z - b.z) * c) - b.hz);
      const y = Math.max(0, b.y0 - p.y, p.y - b.y1);
      best = Math.min(best, Math.hypot(x, y, z));
    }
    return best;
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
