import { Vector3 } from 'three';
import { RADAR } from '../data/radar';
import type { WeaponData } from '../data/weapon';
import type { ControlFrame } from '../input/PilotInput';
import type { Simulation } from '../sim/Simulation';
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
  /** Seconds to impact of the missile in flight. */
  impact: number | null;
}

/** The target, as `Intercept` has it. */
interface Target { position: Vector3; velocity: Vector3 }

/**
 * Radar, missiles and trigger of one flight that carries weapons; a flight without them has none of this.
 * Stepped before the simulation, so that it sees the presses of cockpit buttons before the aircraft systems consume them.
 *
 * A missile leaves its rail and its time to impact is counted down. It hits if the launch was permitted and the lock has
 * held without a break until then. What it does on the way comes with M6.3d.
 */
export class WeaponSystem {
  readonly radar = new Radar(RADAR);
  /** Which missiles are still there, left and right. */
  readonly rails: [boolean, boolean] = [true, true];
  /** Missiles on their way, in the order of launch: seconds to impact, and whether each can still hit. */
  private shots: { left: number; good: boolean }[] = [];
  /** A missile has hit the target. */
  onHit: () => void = () => {};
  permitted = false;
  private spent = false;

  constructor(private readonly sim: Simulation, private readonly weapon: WeaponData) {}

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
  step(dt: number, c: Pick<ControlFrame, 'radar' | 'radarLock' | 'fire'>, target: Target | null, link: boolean): WeaponTone[] {
    const { sim, radar, weapon: w } = this, a = sim.aircraft, { sw } = a.sys;
    if (a.crashed) return [];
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

    this.fly(dt);
    // One press, one missile.
    if (!c.fire) this.spent = false;
    if (c.fire && !this.spent) {
      this.spent = true; // held on, it does not fire by itself when the lock comes
      if (can && this.radar.contact) this.release(locked, target!, permitted);
    }
    return tones;
  }

  private fly(dt: number): void {
    const { radar, shots } = this;
    for (const s of shots) {
      s.left -= dt;
      s.good &&= radar.state === 'lock';
    }
    const hit = shots.some((s) => s.left <= 0 && s.good);
    // After a hit there is nothing left for the others to find.
    this.shots = hit ? [] : shots.filter((s) => s.left > 0);
    if (!hit) return;
    radar.drop();
    this.permitted = false;
    this.onHit();
  }

  private release(at: Contact, target: Target, permitted: boolean): void {
    const side = this.rails[1] ? 1 : 0;
    this.rails[side] = false;
    this.sim.aircraft.stores = this.stores();
    // The target flies away from the missile, or towards it: its speed along the line of sight.
    const a = this.sim.aircraft, away = target.velocity.dot(new Vector3().copy(target.position).sub(a.position).normalize());
    this.shots.push({ left: at.distance / Math.max(100, this.weapon.launch.meanSpeed_mps - away), good: permitted });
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
      impact: this.impact,
    };
  }
}
