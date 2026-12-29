import { Quaternion, Vector3 } from 'three';
import { G0 } from '../sim/units';
import type { PoseSnapshot } from '../sim/Simulation';

/** How the flight of a missile looks; `show` in its data file. */
export interface ShowData {
  /** Until the motor lights, and how far the missile has sunk under its pylon by then or soon after. */
  light_s: number; drop_m: number;
  /** How long the motor burns. */
  burn_s: number;
  /** Curve of the way against the time: 1 = even; above it the missile begins slowly and becomes faster. */
  ease: number;
  /** A missile that was fired outside the launch zone goes past the target at this distance. */
  past_m: number;
  /** After a miss it is seen for so long. */
  gone_s: number;
}

/** A missile without a target; `free` in its data file. */
export interface FreeData {
  /** Speed won until the motor has burnt out, and the part of its speed lost in each second after that. */
  gain_mps: number; slow_per_s: number;
  /** Followed for so long, and heard up to this distance when it comes down. */
  gone_s: number; thud_m: number;
}

const ahead = new Vector3(0, 0, -1), a = new Vector3(), b = new Vector3(), q = new Quaternion();

/**
 * The picture of a missile on its way: a smooth path from the rail to the target, which takes exactly the time to impact.
 * It decides nothing and knows no forces: hit or miss is the matter of `WeaponSystem`. After a miss it goes on as it was and falls away.
 */
export class MissilePath {
  readonly position: Vector3;
  readonly orientation: Quaternion;
  readonly velocity: Vector3;
  age = 0;
  /** It no longer follows the path to the target. */
  loose = false;
  private readonly prev: PoseSnapshot;
  private readonly from: Vector3;
  private readonly carry: Vector3;
  private readonly down: Vector3;
  /** Where the nose pointed at the launch. */
  private readonly nose: Vector3;

  /** `side`: -1 left, 1 right. `past`: it will miss, and goes past the target on its own side. `free`: there is no target, it flies straight ahead. */
  constructor(private readonly d: ShowData, start: PoseSnapshot, velocity: Vector3, private readonly duration: number, private readonly side: number, private readonly past: boolean, readonly free: FreeData | null = null) {
    this.position = start.position.clone();
    this.orientation = start.orientation.clone();
    this.velocity = velocity.clone();
    this.prev = { position: this.position.clone(), orientation: this.orientation.clone() };
    this.from = this.position.clone();
    this.carry = velocity.clone();
    this.down = new Vector3(0, -1, 0).applyQuaternion(this.orientation);
    this.nose = ahead.clone().applyQuaternion(this.orientation);
  }

  get burn_s(): number { return this.d.burn_s; }
  get burning(): boolean { return this.age >= this.d.light_s && this.age < this.d.light_s + this.d.burn_s; }

  /** The lock is gone, or the target: from here on it only falls. */
  release(): void { this.loose = true; }

  step(dt: number, target: { position: Vector3; velocity: Vector3 } | null): void {
    const { d, position: p, velocity: v } = this;
    this.prev.position.copy(p); this.prev.orientation.copy(this.orientation);
    this.age += dt;
    if (this.free) {
      if (this.burning) v.addScaledVector(this.nose, (this.free.gain_mps / d.burn_s) * dt);
      else {
        v.y -= G0 * dt;
        if (this.age > d.light_s) v.multiplyScalar(1 - this.free.slow_per_s * dt);
      }
      p.addScaledVector(v, dt);
    } else if (this.loose ||= !target || this.age > this.duration) {
      v.y -= G0 * dt;
      p.addScaledVector(v, dt);
    } else {
      // From the place under the wing, carried on with the speed of the aircraft, over to the place of the target.
      const k = Math.pow(Math.max(0, this.age - d.light_s) / Math.max(0.1, this.duration - d.light_s), d.ease);
      a.copy(this.from).addScaledVector(this.carry, this.age).addScaledVector(this.down, d.drop_m * (1 - Math.exp(-this.age * 2.5)));
      b.copy(target!.position).addScaledVector(target!.velocity, dt);
      if (this.past) {
        const flat = Math.hypot(b.x - this.from.x, b.z - this.from.z) || 1, off = (d.past_m * this.side) / flat;
        const x = -(b.z - this.from.z) * off, z = (b.x - this.from.x) * off;
        b.x += x; b.z += z;
      }
      a.lerp(b, k);
      v.copy(a).sub(p).divideScalar(dt);
      p.copy(a);
    }
    // The nose comes round to the way it goes.
    if (this.age > d.light_s && v.lengthSq() > 1) {
      a.copy(v).normalize(); b.copy(ahead).applyQuaternion(this.orientation);
      q.setFromUnitVectors(b, a).multiply(this.orientation).normalize();
      this.orientation.slerp(q, 1 - Math.exp(-6 * dt)).normalize();
    }
  }

  interpolate(alpha: number, out: PoseSnapshot): PoseSnapshot {
    out.position.lerpVectors(this.prev.position, this.position, alpha);
    out.orientation.slerpQuaternions(this.prev.orientation, this.orientation, alpha);
    return out;
  }
}
