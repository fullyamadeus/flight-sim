import { Vector3 } from 'three';
import { Areas } from '../core/polygon';
import { toRunway, type MapData } from '../data/map';
import type { Aircraft, GroundModel } from './Aircraft';
import { DEG, KMH } from './units';
import { clamp } from './table';

export interface Surface {
  height: number;
  paved: boolean;
}

/** Ultimate load factor: 1.5 × the +9 g limit (ESTIMATED: usual 1.5 safety factor, not a cited MiG-29 figure). */
export const ULTIMATE_G = 13.5;

/** What counts as a landing, as opposed to a wheel skipping on the ground (all ESTIMATED). */
export const TOUCHDOWN = {
  /** Ground speed at contact, m/s. */
  minGroundSpeed: 150 * KMH,
  /** Time with every wheel off the ground before contact, s. */
  minAirTime: 1,
  /** Wheel height that ends a landing, so that a later contact is a new one and not a bounce, m. */
  rearmHeight: 15,
} as const;

/** A braked or chocked wheel slower than `speed` stands still: spring and damping of the tyre against the ground (ESTIMATED). */
const HOLD = { speed: 0.05, stiffness: 1.5e6, damping: 6e4, fromFriction: 0.15 } as const;

/** The sea and the lagoons are at exactly this height in the elevation data, and next to no land is. Lakes lie higher and count as land. */
const SEA_LEVEL = 0; // m
const WATER_CRASH = 'Crashed into the water';

const WHEEL_NAMES = ['nose', 'left', 'right'] as const;
const CONTACT_NAMES = ['nose', 'forward fuselage', 'belly', 'nozzles', 'left wingtip', 'right wingtip', 'left stabilator', 'right stabilator'];

/**
 * Landing gear and airframe contact with the ground.
 *
 * Each wheel is a vertical spring-damper strut at its contact point with
 * tyre friction: rolling resistance plus brakes along the wheel, a stiff
 * saturating side force across it, limited to a friction circle. The nose
 * wheel steers with the pedals. Airframe points touching the ground end the
 * flight, except a light nozzle scrape. Any contact with water ends it too.
 */
export class GearGround implements GroundModel {
  /** Wheel loads from the last step, N. */
  readonly load = [0, 0, 0];
  readonly compression = [0, 0, 0];
  private readonly inContact = [false, false, false];
  /** Sink rate at the last landing, m/s: the larger of the two main wheels' first contacts. */
  lastTouchdownSink = 0;
  lastTouchdownIas = 0;
  lastTouchdownAoa = 0;
  /** Landings (see TOUCHDOWN). Bounces and wheel skips are not counted. */
  touchdowns = 0;
  /** Time since the last landing, s. */
  sinceTouchdown = Infinity;
  /** Time with every wheel off the ground, s; 0 while any wheel touches. */
  airTime = 0;
  /** The next qualifying contact is a new landing, not a bounce. */
  private armed = true;
  /** Main wheels that have not touched yet in the current landing. */
  private readonly mainPending = [false, false, false];
  noseSteer = 0; // rad
  tailScrape = false;
  onPaved = true;
  private readonly paved: Areas;
  /** Where each standing wheel holds on to the ground, world x and z; null while it rolls or slides. */
  private readonly hold: ([number, number] | null)[] = [null, null, null];

  private readonly p = new Vector3();
  private readonly r = new Vector3();
  private readonly vc = new Vector3();
  private readonly f = new Vector3();
  private readonly fwd = new Vector3();
  private readonly right = new Vector3();
  private readonly up = new Vector3(0, 1, 0);

  constructor(
    private readonly map: MapData,
    /** Height of the ground, the airfield's level surface included. */
    private readonly terrain: (x: number, z: number) => number,
  ) {
    this.paved = new Areas(map.paved);
  }

  /** Runway-relative coordinates: along the heading from the centre, and to the right. */
  runwayCoords(x: number, z: number): { along: number; across: number } {
    const { along, right } = toRunway(x, z, this.map);
    return { along, across: right };
  }

  onRunway(x: number, z: number, margin = 0): boolean {
    const { along, across } = this.runwayCoords(x, z);
    const rw = this.map.runway;
    return Math.abs(along) <= rw.length / 2 + margin && Math.abs(across) <= rw.width / 2 + margin;
  }

  surface(x: number, z: number, out: Surface = { height: 0, paved: false }): Surface {
    out.height = this.terrain(x, z);
    out.paved = this.paved.contains(x, z);
    return out;
  }

  apply(ac: Aircraft, dt: number, force: Vector3, moment: Vector3): void {
    const g = ac.data.gear;
    const gearDown = ac.gear.downLocked;
    const pts = [g.nose, g.left, g.right];
    const surf: Surface = { height: 0, paved: true };
    let wow = false;
    let lowest = Infinity;
    this.sinceTouchdown += dt;

    // Ground speed for steering authority.
    const gs = Math.hypot(ac.velocity.x, ac.velocity.z);
    const [s0, s1] = g.noseSteerFadeSpeed;
    const steerMax = (g.noseSteerLow_deg + (g.noseSteerHigh_deg - g.noseSteerLow_deg) * clamp((gs - s0) / (s1 - s0), 0, 1)) * DEG;
    // Nosewheel steering is hydraulic (main system).
    this.noseSteer = ac.stick.yaw * steerMax * ac.sys.hyd.utilityFactor;

    // Rates in the three.js body frame for contact-point velocities.
    const w = ac.rates;
    const wb = this.r.set(w.y, -w.z, -w.x).applyQuaternion(ac.orientation); // world-frame angular velocity

    for (let i = 0; i < 3; i++) {
      const [bx, by, bz] = pts[i];
      this.p.set(bx, by, bz).applyQuaternion(ac.orientation);
      const arm = this.f.copy(this.p);
      this.p.add(ac.position);
      surf.height = this.terrain(this.p.x, this.p.z);
      lowest = Math.min(lowest, this.p.y - surf.height);
      const depth = surf.height - this.p.y;
      if (!gearDown || depth <= 0) {
        this.load[i] = 0;
        this.compression[i] = 0;
        this.inContact[i] = false;
        this.hold[i] = null;
        continue;
      }
      if (surf.height <= SEA_LEVEL) {
        ac.crashed = WATER_CRASH;
        return;
      }
      surf.paved = this.paved.contains(this.p.x, this.p.z);
      if (i === 1) this.onPaved = surf.paved;
      // Contact point velocity: v + ω × r.
      this.vc.copy(wb).cross(arm).add(ac.velocity);
      const sink = -this.vc.y;
      // A wheel meeting the ground is not by itself a landing: in a tight taxi
      // turn the inner main wheel lifts and drops back, and wheels skip on the
      // take-off roll.
      if (this.armed && this.airTime >= TOUCHDOWN.minAirTime && gs > TOUCHDOWN.minGroundSpeed) {
        this.armed = false;
        this.touchdowns++;
        this.sinceTouchdown = 0;
        this.lastTouchdownIas = ac.ias;
        this.lastTouchdownAoa = ac.alpha;
        this.lastTouchdownSink = 0;
        this.mainPending[1] = this.mainPending[2] = true;
      }
      if (this.mainPending[i]) {
        this.mainPending[i] = false;
        this.lastTouchdownSink = Math.max(this.lastTouchdownSink, sink);
      }
      if (!this.inContact[i] && i > 0) {
        if (sink > g.maxSinkRate) {
          ac.crashed = `Hard landing: gear collapsed at ${sink.toFixed(1)} m/s sink`;
          return;
        }
      }
      this.inContact[i] = true;
      const k = i === 0 ? g.noseStiffness : g.mainStiffness;
      const c = i === 0 ? g.noseDamping : g.mainDamping;
      let n = k * depth + c * sink;
      if (depth > g.travel) {
        n += 10 * k * (depth - g.travel); // bottomed out
        if (depth > g.travel + 0.15) {
          ac.crashed = 'Hard landing: gear collapsed';
          return;
        }
      }
      n = Math.max(0, n);
      this.load[i] = n;
      this.compression[i] = Math.min(depth, g.travel);
      if (n > 0) wow = true;

      // Wheel axes on the ground plane.
      this.fwd.set(0, 0, -1);
      if (i === 0) this.fwd.applyAxisAngle(this.up, -this.noseSteer);
      this.fwd.applyQuaternion(ac.orientation);
      this.fwd.y = 0;
      if (this.fwd.lengthSq() < 1e-6) continue;
      this.fwd.normalize();
      this.right.crossVectors(this.fwd, this.up);
      const vLong = this.vc.dot(this.fwd);
      const vLat = this.vc.dot(this.right);
      const roll = surf.paved ? g.rollingFriction : g.grassFriction;
      const { grip } = ac.weather;
      const sideGrip = g.lateralFriction * grip.side;
      let mu = roll + g.brakeFriction * grip.brake * ac.brake * (surf.paved ? 1 : 0.6);
      // Chocks (at every wheel) hold the aircraft until the thrust overcomes them.
      if (ac.sys.ext.chocks) mu = Math.max(mu, this.map.groundCrew.chockFriction);
      let fl = -mu * n * clamp(vLong / 0.1, -1, 1);
      let fs = -sideGrip * n * clamp(vLat / 0.25, -1, 1);
      const lim = Math.max(sideGrip, mu) * n;
      const mag = Math.hypot(fl, fs);
      if (mag > lim) {
        fl *= lim / mag;
        fs *= lim / mag;
      }
      if (!ac.weather.still) {
        const held = this.stand(i, n, mu > HOLD.fromFriction, lim, vLong, vLat);
        if (held) [fl, fs] = held;
      }
      const fw = this.vc.set(0, n, 0).addScaledVector(this.fwd, fl).addScaledVector(this.right, fs);
      force.add(fw);
      ac.addWorldForceMoment(fw.clone(), bx, by, bz, moment);
    }
    ac.weightOnWheels = wow;
    ac.heightAboveGround = Math.max(0, lowest);
    if (!gearDown) ac.heightAboveGround = Math.max(0, ac.position.y + g.left[1] - this.terrain(ac.position.x, ac.position.z));
    this.airTime = this.inContact.some(Boolean) ? 0 : this.airTime + dt;
    if (ac.heightAboveGround > TOUCHDOWN.rearmHeight) this.armed = true;

    // Airframe contact points.
    this.tailScrape = false;
    const cp = ac.data.contacts;
    for (let j = 0; j < cp.points.length; j++) {
      const [bx, by, bz] = cp.points[j];
      this.p.set(bx, by, bz).applyQuaternion(ac.orientation);
      const arm = this.f.copy(this.p);
      this.p.add(ac.position);
      const h = this.terrain(this.p.x, this.p.z);
      const depth = h - this.p.y;
      if (depth <= 0) continue;
      if (h <= SEA_LEVEL) {
        ac.crashed = WATER_CRASH;
        return;
      }
      this.vc.copy(wb).cross(arm).add(ac.velocity);
      const sink = -this.vc.y;
      if (j === cp.tailIndex && gearDown && sink < cp.scrapeSinkRate && depth < 0.3) {
        // Nozzles scraping: stiff contact, sliding friction, no crash.
        this.tailScrape = true;
        const n = Math.max(0, 2e6 * depth + 2e5 * sink);
        const fw = this.vc.set(-this.vc.x * 0.5, 0, -this.vc.z * 0.5).setLength(n * 0.5 * Math.min(1, this.vc.length()));
        fw.y = n;
        force.add(fw);
        ac.addWorldForceMoment(fw.clone(), bx, by, bz, moment);
        continue;
      }
      ac.crashed = !gearDown && (j === 1 || j === 2 || j === cp.tailIndex) ? 'Landed with the gear up' : `Crashed: ${CONTACT_NAMES[j] ?? 'airframe'} hit the ground`;
      return;
    }

    if (ac.nz > ULTIMATE_G) ac.crashed = `Structural failure at ${ac.nz.toFixed(1)} g`;
  }

  /**
   * A tyre that stands still holds its place like a stiff spring. The friction above needs some speed to push
   * back, so a parked aircraft would creep downwind. Returns the forces along and across the wheel, or null
   * while it rolls or slides. Asked for in wind only: in still air nothing pushes.
   */
  private stand(i: number, n: number, braked: boolean, limit: number, vLong: number, vLat: number): [number, number] | null {
    if (!braked || n <= 0 || Math.hypot(vLong, vLat) > HOLD.speed) {
      this.hold[i] = null;
      return null;
    }
    const at = (this.hold[i] ??= [this.p.x, this.p.z]);
    const dx = this.p.x - at[0], dz = this.p.z - at[1];
    const fl = -HOLD.stiffness * (dx * this.fwd.x + dz * this.fwd.z) - HOLD.damping * vLong;
    const fs = -HOLD.stiffness * (dx * this.right.x + dz * this.right.z) - HOLD.damping * vLat;
    if (Math.hypot(fl, fs) <= limit) return [fl, fs];
    this.hold[i] = null; // breaks away
    return null;
  }

  get wheelNames(): readonly string[] {
    return WHEEL_NAMES;
  }
}
