import type { EngineSound, Shot, ShotState, SoundState } from '../audio/mix';
import { shotsBetween } from '../audio/mix';
import type { Aircraft } from './Aircraft';
import type { GearGround } from './GroundModel';
import { approach, clamp } from './table';
import { DEG, KGFCM2 } from './units';

/** Speed of the starter turned without fuel (APU COLD CRANK), fraction of its running speed. ESTIMATED. */
const GTDE_COLD_SPEED = 0.3;
/** Hydraulic flow is smoothed over this time, s. */
const FLOW_TAU = 0.1;

/** Where the listener is. */
export interface Listener {
  interior: boolean;
  camDist: number;
  camFront: number;
}

/** What the sound needs of the simulation: the aircraft and its ground contact. */
interface Source {
  aircraft: Aircraft;
  ground: GearGround;
}

const engine = (): EngineSound => ({ n: 0, lit: false, ab: 0 });

const silent = (): ShotState => ({
  interior: true, camDist: 0, camFront: 0, left: engine(), right: engine(), gtde: 0, groundPower: false, powered: false,
  hydraulic: 0, hydFlow: 0, ias: 0, alpha: 0, g: 1, mach: 0, gear: 1, airbrake: 0, flaps: 0, canopy: 0, chute: 0,
  gearMoving: false, canopyMoving: false, onGround: false, groundSpeed: 0, brake: 0, pilotBreathing: true,
  gearLegs: [1, 1, 1], wheels: [false, false, false], sinkRate: 0, canopyLocked: false, crashed: false,
});

/** Continuous values, interpolated between fixed steps; everything else is taken from the newest step. */
const SMOOTH = ['gtde', 'hydraulic', 'hydFlow', 'ias', 'alpha', 'g', 'mach', 'gear', 'airbrake', 'flaps', 'canopy', 'chute', 'groundSpeed', 'brake'] as const;

/**
 * Derives what the aircraft sounds like from the simulation's actual state in
 * the fixed step. It only reads the aircraft: nothing here acts on the flight.
 */
export class Sound {
  prev = silent();
  curr = silent();
  private stabilator = 0;
  /** No earlier step of this flight to compare with. */
  private fresh = true;
  private readonly out = silent();

  /** A new flight: nothing that differs from the last one may sound. */
  reset(sim: Source): void {
    this.stabilator = sim.aircraft.surface.de;
    this.curr = silent();
    this.read(sim, Infinity, this.curr);
    this.prev = this.curr;
    this.fresh = true;
  }

  /** After each simulation step. Returns the one-off sounds that start now. */
  step(dt: number, sim: Source): Shot[] {
    const last = this.prev;
    this.prev = this.curr;
    this.curr = last === this.curr ? silent() : last; // reuse the older state
    this.read(sim, dt, this.curr);
    const shots = this.fresh ? [] : shotsBetween(this.prev, this.curr);
    this.fresh = false;
    return shots;
  }

  /** State for one rendered frame, `alpha` of the way from the previous step to the newest. */
  frame(alpha: number, at: Listener, pilotBreathing: boolean): SoundState {
    const { prev: a, curr: b, out } = this;
    const mix = (x: number, y: number): number => x + (y - x) * alpha;
    Object.assign(out, b);
    for (const k of SMOOTH) out[k] = mix(a[k], b[k]);
    out.left = { n: mix(a.left.n, b.left.n), lit: b.left.lit, ab: mix(a.left.ab, b.left.ab) };
    out.right = { n: mix(a.right.n, b.right.n), lit: b.right.lit, ab: mix(a.right.ab, b.right.ab) };
    out.interior = at.interior;
    out.camDist = at.camDist;
    out.camFront = at.camFront;
    out.pilotBreathing = pilotBreathing;
    return out;
  }

  /** The one place where the simulation becomes sound. `s` still holds an older state; every field is written. */
  private read(sim: Source, dt: number, s: ShotState): void {
    const { aircraft: ac, ground } = sim;
    const before = this.prev;
    const d = ac.data;
    const sys = ac.sys;
    const crashed = ac.crashed !== null;
    s.crashed = crashed;

    // After a crash the simulation freezes; the engines and the airflow stop.
    this.engine(ac, 0, crashed, s.left);
    this.engine(ac, 1, crashed, s.right);
    s.gtde = crashed ? 0 : this.gtde(ac, before.gtde, dt);
    s.groundPower = sys.ext.groundPower;
    s.powered = sys.avionics;

    s.ias = crashed ? 0 : ac.ias;
    s.mach = crashed ? 0 : ac.mach;
    s.alpha = ac.alpha / DEG;
    s.g = crashed ? 1 : ac.nz;
    s.groundSpeed = crashed ? 0 : Math.hypot(ac.velocity.x, ac.velocity.z);
    s.sinkRate = -ac.velocity.y;

    s.gear = ac.gear.position;
    s.gearLegs = [s.gear, s.gear, s.gear]; // the simulation moves all three legs together
    s.airbrake = ac.airbrake.position;
    s.flaps = ac.flaps.position;
    s.canopy = 1 - sys.canopy.position; // the simulation's canopy position is 0 = open, 1 = closed or gone
    s.chute = ac.chute.inflation;
    s.canopyLocked = sys.canopyLocked;
    const stepped = Number.isFinite(dt) && !crashed;
    s.gearMoving = stepped && s.gear !== before.gear;
    s.canopyMoving = stepped && !sys.canopy.lost && s.canopy !== before.canopy;

    s.wheels = [ground.compression[0] > 0, ground.compression[1] > 0, ground.compression[2] > 0];
    s.onGround = s.wheels[1] || s.wheels[2];
    s.brake = clamp(sys.pneu.brake[0] / (d.pneumatics.brakeNormal_kgfcm2 * KGFCM2), 0, 1);

    // The accumulators hold their charge without a pump running, which is silent: sound starts above it.
    const h = d.hydraulics;
    s.hydraulic = clamp((Math.max(sys.hyd.mainKgf, sys.hyd.boostKgf) - h.accumulator_kgfcm2) / (h.nominal_kgfcm2 - h.accumulator_kgfcm2), 0, 1);
    let flow = 0;
    if (stepped) {
      const moving = s.gearMoving || s.flaps !== before.flaps || s.airbrake !== before.airbrake;
      flow = moving ? 1 : clamp(Math.abs(ac.surface.de - this.stabilator) / (d.controls.surfaceRate_degps * DEG * dt), 0, 1);
    }
    this.stabilator = ac.surface.de;
    s.hydFlow = stepped ? before.hydFlow + (flow - before.hydFlow) * (1 - Math.exp(-dt / FLOW_TAU)) : 0;
  }

  private engine(ac: Aircraft, i: 0 | 1, crashed: boolean, out: EngineSound): void {
    const e = ac.engines[i];
    const abMin = ac.data.engine.abMinFraction;
    out.n = crashed ? 0 : e.rpm;
    out.lit = !crashed && e.lit;
    out.ab = !crashed && e.state === 'afterburner' ? 0.01 + 0.99 * clamp((e.abLevel - abMin) / (1 - abMin), 0, 1) : 0;
  }

  /** The simulation has the starter's state, not its speed: the speed runs up and down in the times of that state. */
  private gtde(ac: Aircraft, last: number, dt: number): number {
    const st = ac.sys.starter;
    const d = ac.data.starter;
    const want = !st.running || st.state === 'rundown' ? 0 : st.state === 'apuColdCrank' ? GTDE_COLD_SPEED : 1;
    return approach(last, want, dt / (want > last ? d.spinUpTime : d.rundownTime));
  }
}
