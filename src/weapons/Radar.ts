import { Quaternion, Vector3 } from 'three';
import type { RadarData } from '../data/radar';
import { DEG } from '../sim/units';

/**
 * off: no power. warmup. standby: warm, not transmitting. search: looks for the target in the scan zone.
 * locking: the pilot has asked for the lock. lock: the antenna follows the target.
 */
export type RadarState = 'off' | 'warmup' | 'standby' | 'search' | 'locking' | 'lock';
export type RadarEvent = 'contact' | 'lock' | 'lost';

export interface RadarInput {
  powered: boolean;
  transmit: boolean;
  /** The lock button was pressed: lock, or release. */
  lockPressed: boolean;
  own: { position: Vector3; velocity: Vector3; orientation: Quaternion; heading: number };
  target: { position: Vector3; velocity: Vector3 } | null;
  /** The guidance link works: the scan zone is raised or lowered to the height of the target. */
  link: boolean;
}

/** The target as last seen: angles from the nose against the horizon, degrees; m and m/s. */
export interface Contact { azimuth: number; elevation: number; distance: number; closing: number }

const wrap180 = (d: number): number => ((((d + 180) % 360) + 360) % 360) - 180;
const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x));

/** The radar as a state machine for one target. It only reads the flight. */
export class Radar {
  state: RadarState = 'off';
  /** Seconds of warm-up done. */
  warm = 0;
  /** Null: nothing on the screen. While searching it is renewed once per sweep. */
  contact: Contact | null = null;
  /** Middle of the scan zone against the horizon, degrees. */
  zoneElevation = 0;
  /** How far the lock has come, 0 .. 1. */
  progress = 0;
  /** The pilot has asked for the lock before there was a mark: it begins as soon as there is one. */
  wanted = false;
  private sweep = 0;
  private unseen = 0;
  private readonly rel = new Vector3();
  private readonly body = new Vector3();
  private readonly inv = new Quaternion();

  constructor(private readonly d: RadarData) {}

  get transmitting(): boolean {
    return this.state === 'search' || this.state === 'locking' || this.state === 'lock';
  }

  setWarm(): void {
    this.warm = this.d.warmUp_s;
    this.state = 'standby';
  }

  /** The target is destroyed: lets go of it, without the tone of a lost lock. */
  drop(): void {
    if (this.transmitting) this.quiet('search');
  }

  step(dt: number, x: RadarInput): RadarEvent[] {
    const { d } = this;
    if (!x.powered) {
      this.warm = 0;
      this.quiet('off');
      return [];
    }
    this.warm = Math.min(d.warmUp_s, this.warm + dt);
    if (this.warm < d.warmUp_s || !x.transmit) {
      this.quiet(this.warm < d.warmUp_s ? 'warmup' : 'standby');
      return [];
    }
    if (!this.transmitting) this.state = 'search';

    const now = x.target && this.look(x.own, x.target);
    const { gimbal_deg: g, scan: s, range_km: r, lock: l } = d;
    this.zoneElevation = x.link && now ? clamp(now.elevation, -g.down, g.up) : 0;
    const b = this.body, side = Math.atan2(b.x, -b.z) / DEG, up = Math.asin(clamp(b.y, -1, 1)) / DEG;
    const reachable = now !== null && Math.abs(side) <= g.side && up <= g.up && up >= -g.down;
    const inZone = reachable && now.distance <= r.find * 1000 && Math.abs(now.azimuth) <= s.width_deg / 2 && Math.abs(now.elevation - this.zoneElevation) <= s.height_deg / 2;
    const held = reachable && now.distance <= r.hold * 1000;

    if (this.state === 'search') {
      const events: RadarEvent[] = [];
      this.sweep += dt;
      this.unseen = inZone ? 0 : this.unseen + dt;
      if (this.sweep >= s.period_s) {
        this.sweep = 0;
        if (inZone) {
          this.contact = now;
          events.push('contact');
        }
      }
      if (this.unseen > s.memory_s) this.contact = null;
      if (x.lockPressed) this.wanted = !this.wanted;
      if (this.wanted && this.contact && inZone) {
        this.wanted = false;
        this.state = 'locking';
        this.progress = 0;
      }
      return events;
    }

    // Locking, or locked.
    this.unseen = held ? 0 : this.unseen + dt;
    if (x.lockPressed || this.unseen > l.grace_s) {
      const lost = !x.lockPressed, mark = this.contact;
      this.quiet('search');
      if (!lost) this.contact = mark; // released, not lost: it can be locked again at once
      return lost ? ['lost'] : [];
    }
    if (held) this.contact = now;
    if (this.state === 'locking' && held) {
      const [near, far] = l.time_s;
      this.progress += dt / (near + (far - near) * Math.min(1, now.distance / (r.find * 1000)));
      if (this.progress >= 1) {
        this.state = 'lock';
        return ['lock'];
      }
    }
    return [];
  }

  private quiet(state: RadarState): void {
    this.state = state;
    this.contact = null;
    this.wanted = false;
    this.progress = this.sweep = this.unseen = this.zoneElevation = 0;
  }

  /** Where the target is now. Leaves its direction in the body frame in `body`. */
  private look(own: RadarInput['own'], target: NonNullable<RadarInput['target']>): Contact {
    const rel = this.rel.copy(target.position).sub(own.position), distance = Math.max(1, rel.length());
    this.body.copy(rel).divideScalar(distance).applyQuaternion(this.inv.copy(own.orientation).invert());
    const closing = (rel.x * (own.velocity.x - target.velocity.x) + rel.y * (own.velocity.y - target.velocity.y) + rel.z * (own.velocity.z - target.velocity.z)) / distance;
    return { azimuth: wrap180((Math.atan2(rel.x, -rel.z) - own.heading) / DEG), elevation: Math.asin(clamp(rel.y / distance, -1, 1)) / DEG, distance, closing };
  }
}
