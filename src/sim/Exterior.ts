import { Quaternion, Vector3 } from 'three';
import type { ExteriorData } from '../data/exterior';
import type { RigState } from '../render/exterior/mig29Rig';
import type { Aircraft } from './Aircraft';
import type { GearGround, Surface } from './GroundModel';
import { approach, clamp } from './table';
import { DEG, KMH } from './units';

/** Everything that moves on the outside of the aircraft: the rig's channels, the effects and the canopy. */
export interface ExteriorState extends RigState {
  /** Flame size per engine, 0..1. */
  flameL: number;
  flameR: number;
  /** Brake chute inflation, 0..1. */
  chute: number;
  /** 1 while the canopy is on the aircraft, 0 once it has separated. */
  canopyOn: number;
}

export const exteriorRest = (): ExteriorState => ({
  rudder: 0, stabL: 0, stabR: 0, aileronL: 0, aileronR: 0, flap: 0, slat: 0, airbrake: 0, chuteDoor: 0,
  gearN: 1, gearL: 1, gearR: 1, steerDeg: 0, strutN: 0, strutL: 0, strutR: 0, spinN: 0, spinL: 0, spinR: 0,
  inletL: 0, inletR: 0, canopy: 0, nozzleL: 0, nozzleR: 0, flameL: 0, flameR: 0, chute: 0, canopyOn: 1,
});

const KEYS = Object.keys(exteriorRest()) as (keyof ExteriorState)[];
const STRUT = ['strutN', 'strutL', 'strutR'] as const;
const SPIN = ['spinN', 'spinL', 'spinR'] as const;

/**
 * Derives the visible positions of the moving parts from the simulation in
 * the fixed step, and interpolates them for rendering. It only reads the
 * aircraft: nothing here acts on the flight.
 */
export class Exterior {
  readonly prev = exteriorRest();
  readonly curr = exteriorRest();
  /** Wheel speeds, rad/s, rolling forwards positive: nose, left, right. */
  readonly wheelSpeed = [0, 0, 0];

  private readonly hubs: Vector3[];
  private readonly radii: number[];
  private readonly p = new Vector3();
  private readonly up = new Vector3();
  private readonly right = new Vector3();
  private readonly vb = new Vector3();
  private readonly qi = new Quaternion();
  private readonly surf: Surface = { height: 0, paved: false };

  constructor(private readonly d: ExteriorData) {
    const w = d.wheels;
    const offset = new Vector3(...d.offset);
    this.hubs = [
      new Vector3(...w.noseHub).add(offset),
      new Vector3(-w.mainHub[0], w.mainHub[1], w.mainHub[2]).add(offset),
      new Vector3(...w.mainHub).add(offset),
    ];
    this.radii = [w.noseRadius, w.mainRadius, w.mainRadius];
  }

  /** Puts every part where the aircraft's present state wants it, without travel times. */
  reset(ac: Aircraft, ground: GearGround): void {
    Object.assign(this.curr, exteriorRest());
    this.wheelSpeed.fill(0);
    this.update(ac, ground, Infinity);
    this.snapshot();
  }

  snapshot(): void {
    Object.assign(this.prev, this.curr);
  }

  step(dt: number, ac: Aircraft, ground: GearGround): void {
    this.update(ac, ground, dt);
  }

  interpolate(alpha: number, out: ExteriorState): ExteriorState {
    for (const k of KEYS) out[k] = this.prev[k] + (this.curr[k] - this.prev[k]) * alpha;
    // Kept unwrapped above, so that a wheel never turns backwards for one frame.
    for (const k of SPIN) out[k] %= 360;
    return out;
  }

  /** `dt` = Infinity moves everything to its target at once. */
  private update(ac: Aircraft, ground: GearGround, dt: number): void {
    const s = this.curr;
    const d = this.d;

    // Control surfaces. The simulation has no differential stabilator.
    const { de, da, dr } = ac.surface;
    s.stabL = s.stabR = de / DEG; // trailing edge down +
    s.aileronL = da / DEG; // roll right + : left aileron down, right one up
    s.aileronR = -da / DEG;
    s.rudder = dr / DEG; // nose right + = trailing edge right +
    s.flap = ac.flaps.position;
    s.airbrake = ac.airbrake.position;
    const slatWant = s.flap > 0 ? 1 : clamp((ac.alpha / DEG - d.slat.alphaIn_deg) / (d.slat.alphaOut_deg - d.slat.alphaIn_deg), 0, 1);
    s.slat = approach(s.slat, slatWant, dt / d.slat.travelTime);

    // The simulation's canopy position is 0 = open, 1 = closed.
    s.canopy = 1 - ac.sys.canopy.position;
    s.canopyOn = ac.sys.canopy.lost ? 0 : 1;
    s.chute = ac.chute.inflation;
    s.chuteDoor = ac.chute.state === 'stowed' ? 0 : 1;

    this.engine(0, ac, dt);
    this.engine(1, ac, dt);

    s.gearN = s.gearL = s.gearR = ac.gear.position;
    s.steerDeg = ground.noseSteer / DEG;
    this.wheels(ac, ground, dt);
  }

  private engine(i: 0 | 1, ac: Aircraft, dt: number): void {
    const s = this.curr;
    const e = ac.engines[i];
    const n = this.d.nozzle;
    const abMin = ac.data.engine.abMinFraction;
    const ab = e.state === 'afterburner';
    const abX = clamp((e.abLevel - abMin) / (1 - abMin), 0, 1);

    const dry = clamp((e.rpm - e.idle) / (e.mil - e.idle), 0, 1);
    const want = !e.lit ? n.off : ab ? n.abMin + (n.abMax - n.abMin) * abX : n.idle + (n.mil - n.idle) * dry;
    const nozzle = i === 0 ? 'nozzleL' : 'nozzleR';
    s[nozzle] += (want - s[nozzle]) * (1 - Math.exp(-dt / n.lag));

    const flame = i === 0 ? 'flameL' : 'flameR';
    const power = ab ? this.d.flame.minPower + (1 - this.d.flame.minPower) * abX : 0;
    s[flame] = approach(s[flame], power, dt / this.d.flame.fadeTime);

    // Between lift-off and the opening speed the doors stay where they are.
    const inlet = i === 0 ? 'inletL' : 'inletR';
    const q = this.d.inlet;
    if (!e.lit || ac.ias > q.openIas_kmh * KMH) s[inlet] = approach(s[inlet], 0, (dt * q.shut) / q.travelTime);
    else if (ac.weightOnWheels && e.rpm >= q.closeRpm_pct / 100) s[inlet] = approach(s[inlet], q.shut, (dt * q.shut) / q.travelTime);
  }

  /**
   * Strut compression that puts each tyre on the ground the physics uses, and
   * wheel rotation from the ground speed at that wheel.
   */
  private wheels(ac: Aircraft, ground: GearGround, dt: number): void {
    const s = this.curr;
    const g = ac.data.gear;
    const w = this.d.wheels;
    const contacts = [g.nose, g.left, g.right];
    this.up.set(0, 1, 0).applyQuaternion(ac.orientation);
    this.right.set(1, 0, 0).applyQuaternion(ac.orientation);
    this.vb.copy(ac.velocity).applyQuaternion(this.qi.copy(ac.orientation).invert());

    for (let i = 0; i < 3; i++) {
      const [bx, by, bz] = contacts[i];
      const onGround = ground.compression[i] > 0;
      let strut = onGround ? 0 : approach(s[STRUT[i]], 0, (dt * g.travel) / w.strutExtendTime);
      if (ac.gear.downLocked) {
        this.p.set(bx, by, bz).applyQuaternion(ac.orientation).add(ac.position);
        const height = ground.surface(this.p.x, this.p.z, this.surf).height;
        // Lowest point of the tyre, a disc about the body's right axis.
        const hub = this.p.copy(this.hubs[i]).applyQuaternion(ac.orientation).y + ac.position.y;
        const bottom = hub - this.radii[i] * Math.sqrt(Math.max(0, 1 - this.right.y * this.right.y));
        // Also while extending, so a tyre never dips into the runway just after lift-off.
        if (this.up.y > 0.5) strut = Math.max(strut, Math.min((height - bottom) / this.up.y, g.travel + 0.15)); // the gear has failed beyond that
      }
      s[STRUT[i]] = strut;

      if (onGround) {
        // Velocity of the wheel along its own heading (body axes; yaw rate only).
        const r = ac.rates.z;
        const fwd = -this.vb.z - r * bx;
        const side = this.vb.x - r * bz;
        const steer = i === 0 ? ground.noseSteer : 0;
        this.wheelSpeed[i] = (fwd * Math.cos(steer) + side * Math.sin(steer)) / this.radii[i];
      } else if (ac.gear.position === 0) this.wheelSpeed[i] = 0;
      else this.wheelSpeed[i] *= Math.exp(-dt / w.spinDownTau);
      if (Number.isFinite(dt)) s[SPIN[i]] += (this.wheelSpeed[i] * dt) / DEG;
    }
  }
}
