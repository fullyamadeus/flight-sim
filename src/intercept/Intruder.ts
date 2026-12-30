import { Euler, Quaternion, Vector3 } from 'three';
import { Random } from '../core/random';
import { INTERCEPT } from '../data/intercept';
import type { PoseSnapshot } from '../sim/Simulation';
import { DEG, G0, KT } from '../sim/units';

const { target: T, hit: H } = INTERCEPT;
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** The way in before the route of the data begins. */
export interface Approach { time_s: number; course_deg: number }

/**
 * The damaged SR-71. It follows a route from the data at constant height and speed, unarmed and without evasion;
 * a seed varies the route. No aerodynamics: it banks and turns like an aircraft, and that is all one sees of it.
 * After a hit it leaves the route, rolls to the right and falls until it meets the ground or the sea.
 */
export class Intruder {
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  readonly orientation = new Quaternion();
  readonly speed = T.speed_kt * KT; // m/s
  /** Waypoints, world x and z, m. */
  readonly route: readonly (readonly [number, number])[];
  /** Direction of flight, rad, clockwise from north. */
  heading: number;
  /** Seconds it has flown. */
  time = 0;
  /** When it was hit, and when it reached the surface, on its own clock; null: not yet. */
  struck: number | null = null;
  down: number | null = null;
  private bank = 0;
  /** Angle of the flight path, rad, up positive. */
  private climb = 0;
  private next = 1;
  private readonly prev: PoseSnapshot = { position: new Vector3(), orientation: new Quaternion() };
  private readonly euler = new Euler(0, 0, 0, 'YXZ');

  /** `approach`: a way in before the route begins, flown on this course for so long. */
  constructor(seed: number, approach: Approach | null = null) {
    const r = new Random(seed ^ 0x5371); // not the numbers that make the gusts
    this.route = T.route_km.map(([x, z], i) => [(x + r.between(-1, 1) * T.routeSpread_km[i]![0]) * 1000, (z + r.between(-1, 1) * T.routeSpread_km[i]![1]) * 1000]);
    const [a, b] = this.route as [[number, number], [number, number]];
    this.position.set(a[0], T.altitude_m + r.between(-1, 1) * T.altitudeSpread_m, a[1]);
    this.heading = Math.atan2(b[0] - a[0], -(b[1] - a[1]));
    if (approach) { this.heading = wrap(approach.course_deg * DEG); this.next = 0; }
    this.velocity.set(Math.sin(this.heading), 0, -Math.cos(this.heading)).multiplyScalar(this.speed);
    if (approach) this.position.addScaledVector(this.velocity, -approach.time_s);
    this.pose();
    this.snapshot();
  }

  /** A missile has hit it. */
  hit(): void {
    this.struck ??= this.time;
  }

  private snapshot(): void {
    this.prev.position.copy(this.position);
    this.prev.orientation.copy(this.orientation);
  }

  private pose(): void {
    // The right engine is dead: the left wing, with the running one, hangs a little.
    this.orientation.setFromEuler(this.euler.set(0.05 + this.climb, -this.heading, -(this.bank - T.trimBank_deg * DEG)));
  }

  /** `ground`: height of the surface under a point; only a falling target asks for it. */
  step(dt: number, ground: (x: number, z: number) => number = () => 0): void {
    this.snapshot();
    this.time += dt;
    if (this.down !== null) return;
    if (this.struck !== null) { this.fall(dt, this.time - this.struck, ground); return; }
    const radius = this.speed ** 2 / (G0 * Math.tan(T.bank_deg * DEG));
    let want = 0;
    while (this.next < this.route.length) {
      const [x, z] = this.route[this.next]!, dx = x - this.position.x, dz = z - this.position.z;
      const turn = wrap(Math.atan2(dx, -dz) - this.heading), after = this.route[this.next + 1];
      // Turns early, so that it rolls out on the next leg instead of flying over the point.
      const corner = after ? wrap(Math.atan2(after[0] - x, -(after[1] - z)) - this.heading) : 0;
      if (Math.hypot(dx, dz) < radius * Math.tan(Math.min(1.2, Math.abs(corner) / 2)) + 500) { this.next++; continue; }
      want = Math.max(-1, Math.min(1, turn / (6 * DEG))) * T.bank_deg * DEG;
      break;
    }
    this.bank += Math.max(-4 * DEG * dt, Math.min(4 * DEG * dt, want - this.bank));
    this.heading = wrap(this.heading + ((G0 * Math.tan(this.bank)) / this.speed) * dt);
    this.velocity.set(Math.sin(this.heading), 0, -Math.cos(this.heading)).multiplyScalar(this.speed);
    this.pose();
    this.position.addScaledVector(this.velocity, dt);
  }

  /** A point mass that loses its lift, `t` seconds after the hit. */
  private fall(dt: number, t: number, ground: (x: number, z: number) => number): void {
    const v = this.velocity.length(), lift = Math.max(0, 1 - t / H.liftGone_s);
    this.bank += H.roll_dps * DEG * (1 - Math.exp(-t / H.rollBuild_s)) * dt;
    // Falling steeply, the direction means little; the cosine is kept away from zero.
    const flat = Math.max(0.05, Math.cos(this.climb));
    this.heading = wrap(this.heading + ((G0 * lift * Math.sin(this.bank)) / (v * flat)) * dt);
    this.climb = Math.max(-1.5, this.climb + ((G0 * (lift * Math.cos(this.bank) - Math.cos(this.climb))) / v) * dt);
    const next = v - (G0 * Math.sin(this.climb) + G0 * (v / H.terminal_mps) ** 2 - G0 * (this.speed / H.terminal_mps) ** 2 * lift) * dt;
    this.velocity.set(Math.sin(this.heading) * Math.cos(this.climb), Math.sin(this.climb), -Math.cos(this.heading) * Math.cos(this.climb)).multiplyScalar(next);
    this.pose();
    this.position.addScaledVector(this.velocity, dt);
    const floor = ground(this.position.x, this.position.z);
    if (this.position.y > floor) return;
    this.position.y = floor;
    this.velocity.set(0, 0, 0);
    this.down = this.time;
  }

  interpolate(alpha: number, out: PoseSnapshot): PoseSnapshot {
    out.position.lerpVectors(this.prev.position, this.position, alpha);
    out.orientation.slerpQuaternions(this.prev.orientation, this.orientation, alpha);
    return out;
  }
}
