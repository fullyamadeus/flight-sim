import { Vector3 } from 'three';
import type { CannonData } from '../data/cannon';
import { EXTERIOR } from '../data/exterior';
import type { PoseSnapshot } from '../sim/Simulation';

/** A light of the stream: it leaves the muzzle at `born` and flies straight on with `velocity` until it has burnt out. */
export interface Light { n: number; born: number; from: Vector3; velocity: Vector3 }

/** One burst: its rounds, and how many of them left while the target was in the line of fire. Any such round makes it an attack, not a warning. */
export interface Burst { rounds: number; atTarget: number }

/**
 * The cannon, only as far as a warning burst needs it: it counts its rounds while the key is held, and every few of
 * them leave a light. No sight, no ballistics, no damage, and nothing of it acts on the flight.
 */
export class Cannon {
  rounds: number;
  /** A burst is on. */
  firing = false;
  /** Lights that still burn, the oldest first. */
  readonly lights: Light[] = [];
  /** Every burst of this flight; the last one may still be going on. */
  readonly bursts: Burst[] = [];
  /** When the last round left, on the clock given to `step`. */
  last = -Infinity;
  /** Seconds until the next round may leave. */
  private wait = 0;
  /** The next round begins a new burst. */
  private fresh = true;

  constructor(readonly d: CannonData) {
    this.rounds = d.rounds;
  }

  /** World place of the muzzle on an aircraft that is there. */
  muzzle(pose: PoseSnapshot, out: Vector3): Vector3 {
    const [x, y, z] = this.d.muzzle, [ox, oy, oz] = EXTERIOR.offset;
    return out.set(x + ox, y + oy, z + oz).applyQuaternion(pose.orientation).add(pose.position);
  }

  /** The target is in the line of fire: ahead, near enough, and the straight line from the muzzle passes close to it. */
  inLine(own: PoseSnapshot, target: Vector3): boolean {
    const { reach_m, near_m } = this.d.line, to = target.clone().sub(this.muzzle(own, new Vector3()));
    const ahead = to.dot(new Vector3(0, 0, -1).applyQuaternion(own.orientation));
    return ahead > 0 && ahead <= reach_m && to.lengthSq() - ahead * ahead <= near_m * near_m;
  }

  /** The flight is over: nothing stays in the air. */
  stop(): void {
    this.firing = false;
    this.lights.length = 0;
    this.last = -Infinity;
  }

  /** One fixed step. `held`: the key; `ready`: switched on, powered and off the ground; `now`: clock, s; `own`: the aircraft; `target`: where the target is, if there is one. */
  step(dt: number, held: boolean, ready: boolean, now: number, own: PoseSnapshot & { velocity: Vector3 }, target: Vector3 | null = null): void {
    const { d, lights } = this;
    while (lights.length && now - lights[0]!.born >= d.show.burn_s) lights.shift();
    this.wait = Math.max(this.wait - dt, -dt);
    const before = this.firing;
    this.firing = held && ready && this.rounds > 0;
    if (!before) this.fresh = true;
    if (!this.firing || this.wait > 0) return;
    this.wait += 60 / d.rate_rpm;
    const n = d.rounds - this.rounds--;
    this.last = now;
    if (this.fresh) this.bursts.push({ rounds: 0, atTarget: 0 });
    this.fresh = false;
    const burst = this.bursts.at(-1)!;
    burst.rounds++;
    if (target && this.inLine(own, target)) burst.atTarget++;
    if (n % d.show.every) return;
    const velocity = new Vector3(0, 0, -d.show.speed_mps).applyQuaternion(own.orientation).add(own.velocity);
    lights.push({ n: n / d.show.every, born: now, from: this.muzzle(own, new Vector3()), velocity });
  }
}
