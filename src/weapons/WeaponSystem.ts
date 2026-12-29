import { Quaternion, Vector3 } from 'three';
import { EXTERIOR } from '../data/exterior';
import { GSH301 } from '../data/cannon';
import { RADAR } from '../data/radar';
import type { WeaponData } from '../data/weapon';
import type { ControlFrame } from '../input/PilotInput';
import type { Simulation } from '../sim/Simulation';
import { Cannon } from './Cannon';
import { MissilePath } from './MissilePath';
import { atmosphere } from '../sim/atmosphere';
import { Radar, type Contact, type RadarEvent, type RadarState } from './Radar';

export type WeaponTone = RadarEvent | 'permit';

/** What the HUD and the repeater screen show. Distances in km, closing speed in km/h, angles in degrees. */
export interface RadarPicture {
  state: RadarState;
  /** Seconds of warm-up left. */
  warmUp: number;
  /** Full range scale of the picture, km. */
  scale: number;
  /** Half the width and half the height of the scan zone. */
  zone: { side: number; up: number };
  /** `up`: against the middle of the scan zone. */
  mark: { azimuth: number; up: number; distance: number; closing: number } | null;
  /** With a lock: nearest and farthest shot, km. */
  launchZone: [number, number] | null;
  permitted: boolean;
  /** With a lock, why a launch is not permitted. */
  refused: 'empty' | 'near' | 'far' | null;
  /** The lock is asked for and waits for a mark. */
  waiting: boolean;
  /** WEAPON switch on and powered. */
  armed: boolean;
  missiles: number;
  /** Rounds left in the cannon. */
  rounds: number;
  /** Seconds to impact of the missile in flight. */
  impact: number | null;
}

/** The target, as `Intercept` has it. */
/** A freely fired missile that has come down: where and when, on the clock of the weapons; how far its sound has come, null once it was heard. */
export interface Landing { at: Vector3; time: number; sound: number | null }
interface Target { position: Vector3; velocity: Vector3 }

/**
 * Radar, missiles and trigger of one flight that carries weapons; a flight without them has none of this.
 * Stepped before the simulation, so that it sees the presses of cockpit buttons before the aircraft systems consume them.
 *
 * A missile leaves its rail and its time to impact is counted down. It hits if the launch was permitted and the lock has
 * held without a break until then. What one sees of it on the way is a `MissilePath`, which ends when the time has run down.
 */
export class WeaponSystem {
  readonly radar = new Radar(RADAR);
  readonly cannon = new Cannon(GSH301);
  /** Which missiles are still there, left and right. */
  readonly rails: [boolean, boolean] = [true, true];
  /** Missiles on their way, in the order of launch: seconds to impact, and whether each can still hit. */
  private shots: { left: number; good: boolean; path: MissilePath }[] = [];
  /** All that can be seen in the air, those that have missed included. */
  readonly paths: MissilePath[] = [];
  /** Seconds since the flight began, for smoke and motor. */
  time = 0;
  /** A missile leaves its rail. */
  onLaunch: () => void = () => {};
  /** A missile has hit the target. */
  onHit: () => void = () => {};
  /** The sound of a missile that came down reaches the player from this far away, m. */
  onThud: (distance: number) => void = () => {};
  /** Freely fired missiles that have come down in this flight. */
  readonly landings: Landing[] = [];
  permitted = false;
  private spent = false;

  /** `free`: as in the Sandbox, a missile can be fired without a lock and flies straight ahead. */
  constructor(private readonly sim: Simulation, private readonly weapon: WeaponData, readonly free = false) {}

  /** Systems on and radar warm, as in a flight that begins with the engines running. `transmit`: the radar is already on the air. */
  setReady(transmit: boolean): void {
    Object.assign(this.sim.aircraft.sys.sw.pos, { weapon: 1, acs: 1, radarMode: transmit ? 2 : 1 });
    this.radar.setWarm();
  }

  /** Seconds to impact, of the last missile fired. */
  get impact(): number | null {
    return this.shots.at(-1)?.left ?? null;
  }

  get missiles(): number {
    return Number(this.rails[0]) + Number(this.rails[1]);
  }

  private get powered(): boolean {
    const { sys } = this.sim.aircraft;
    return sys.acBus && sys.sw.on('acs');
  }

  get armed(): boolean {
    return this.powered && this.sim.aircraft.sys.sw.on('weapon');
  }

  /** Returns the tones that begin now. `link`: the guidance link works. */
  step(dt: number, c: Pick<ControlFrame, 'radar' | 'radarLock' | 'fire'> & Partial<Pick<ControlFrame, 'cannon'>>, target: Target | null, link: boolean): WeaponTone[] {
    const { sim, radar, weapon: w } = this, a = sim.aircraft, { sw } = a.sys;
    if (a.crashed) { this.cannon.stop(); return []; }
    this.time += dt;
    if (c.radar) sw.set('radarMode', sw.get('radarMode') === 2 ? 1 : 2);
    if (c.radarLock) sw.tap('radarLock');
    const tones: WeaponTone[] = radar.step(dt, {
      powered: this.powered,
      transmit: sw.get('radarMode') === 2 && !a.weightOnWheels,
      lockPressed: sw.wasPressed('radarLock'),
      own: { position: a.position, velocity: a.velocity, orientation: a.orientation, heading: a.heading() },
      target,
      link,
    });

    const locked = radar.state === 'lock' && radar.contact, [near, far] = w.launch.zone_km;
    const can = !!locked && this.armed && this.missiles > 0 && !a.weightOnWheels;
    const permitted = can && locked.distance >= near * 1000 && locked.distance <= far * 1000;
    if (permitted && !this.permitted) tones.push('permit');
    this.permitted = permitted;

    this.fly(dt, target);
    this.listen(dt);
    this.cannon.step(dt, !!c.cannon, this.armed && !a.weightOnWheels, this.time, a, target && target.position);
    // One press, one missile.
    if (!c.fire) this.spent = false;
    if (c.fire && !this.spent) {
      this.spent = true; // held on, it does not fire by itself when the lock comes
      if (this.free) { if (this.armed && this.missiles > 0 && !a.weightOnWheels) this.launch(0, false); }
      else if (can && this.radar.contact) this.release(locked, target!, permitted);
    }
    return tones;
  }

  private fly(dt: number, target: Target | null): void {
    const { radar, shots, paths, sim } = this;
    for (const s of shots) {
      s.left -= dt;
      if (radar.state !== 'lock') { s.good = false; s.path.release(); }
    }
    for (const p of paths) p.step(dt, target);
    const hit = shots.some((s) => s.left <= 0 && s.good);
    // After a hit there is nothing left for the others to find.
    this.shots = hit ? [] : shots.filter((s) => s.left > 0);
    for (const s of shots) if (hit && s.left > 0) s.path.release();
    for (let i = paths.length - 1; i >= 0; i--) {
      const p = paths[i]!, shot = shots.find((s) => s.path === p);
      if (p.free) {
        const ground = sim.groundHeight(p.position.x, p.position.z), down = p.position.y < ground;
        if (down) this.landings.push({ at: p.position.clone().setY(ground), time: this.time, sound: 0 });
        if (down || p.age > p.free.gone_s) paths.splice(i, 1);
        continue;
      }
      const gone = (hit && !!shot && shot.left <= 0 && shot.good) || p.age > this.weapon.show.gone_s || p.position.y < sim.groundHeight(p.position.x, p.position.z);
      if (gone) paths.splice(i, 1);
    }
    if (!hit) return;
    radar.drop();
    this.permitted = false;
    this.onHit();
  }

  /** The sound of what came down, on its way to the player. */
  private listen(dt: number): void {
    const { position } = this.sim.aircraft;
    for (const l of this.landings) {
      if (l.sound === null) continue;
      l.sound += atmosphere(l.at.y).speedOfSound * dt;
      const d = l.at.distanceTo(position);
      if (l.sound > this.weapon.free.thud_m) l.sound = null;
      else if (l.sound >= d) { l.sound = null; this.onThud(d); }
    }
  }

  private release(at: Contact, target: Target, permitted: boolean): void {
    // The target flies away from the missile, or towards it: its speed along the line of sight.
    const a = this.sim.aircraft, away = target.velocity.dot(new Vector3().copy(target.position).sub(a.position).normalize());
    const left = at.distance / Math.max(100, this.weapon.launch.meanSpeed_mps - away);
    this.shots.push({ left, good: permitted, path: this.launch(left, !permitted) });
  }

  /** One missile leaves its rail, the right one first. */
  private launch(left: number, past: boolean): MissilePath {
    const a = this.sim.aircraft, side = this.rails[1] ? 1 : 0, sign = side ? 1 : -1;
    this.rails[side] = false;
    a.stores = this.stores();
    const [x, y, z] = this.weapon.mount.position, [ox, oy, oz] = EXTERIOR.offset;
    const start = { position: new Vector3(sign * x + ox, y + oy, z + oz).applyQuaternion(a.orientation).add(a.position), orientation: new Quaternion().copy(a.orientation) };
    const path = new MissilePath(this.weapon.show, start, a.velocity, left, sign, past, this.free ? this.weapon.free : null);
    this.paths.push(path);
    this.onLaunch();
    return path;
  }

  /** Mass and drag area under the wings now. The pylons stay. */
  stores(): { mass: number; cdA: number } {
    const n = this.missiles, { mass, mount: m } = this.weapon;
    return { mass: n * mass, cdA: n * m.missileCdA_m2 + 2 * m.pylonCdA_m2 };
  }

  /** For HUD and repeater screen; null with the radar off. */
  picture(): RadarPicture | null {
    const { radar } = this, { contact: c } = radar;
    if (radar.state === 'off') return null;
    const km = c ? c.distance / 1000 : Infinity, { scales_km: scales, scan } = RADAR;
    return {
      state: radar.state,
      warmUp: Math.ceil(RADAR.warmUp_s - radar.warm),
      scale: scales.find((s) => km <= s * 0.95) ?? scales.at(-1)!,
      zone: { side: scan.width_deg / 2, up: scan.height_deg / 2 },
      mark: c && { azimuth: c.azimuth, up: c.elevation - radar.zoneElevation, distance: km, closing: c.closing * 3.6 },
      refused: radar.state !== 'lock' || !c || this.permitted ? null : !this.missiles ? 'empty' : km < this.weapon.launch.zone_km[0] ? 'near' : km > this.weapon.launch.zone_km[1] ? 'far' : null,
      waiting: radar.wanted,
      launchZone: radar.state === 'lock' ? this.weapon.launch.zone_km : null,
      permitted: this.permitted,
      armed: this.armed,
      missiles: this.missiles,
      rounds: this.cannon.rounds,
      impact: this.impact,
    };
  }
}
