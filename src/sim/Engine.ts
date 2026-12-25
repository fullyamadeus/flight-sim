import type { AircraftData } from '../data/aircraft';
import { lerp2, clamp } from './table';
import { C0 } from './units';

/**
 * One RD-33 as a state machine.
 *
 * The engine is either lit (combustion) or not. Unlit, its RPM follows the
 * starter (when cranked) or runs down to windmilling. Lit below idle, it
 * accelerates through the start; lit at or above idle it spools toward the
 * throttle setting as in M2. The GTDE-117 starter, start automation and
 * fuel system are outside: they feed `EngineDrive` each step.
 *
 * States (derived each step):
 * - off: unlit, not cranked
 * - cranking: unlit, turned by the starter
 * - starting: lit, accelerating to idle
 * - running / abLighting / afterburner: as in M2
 */
export type EngineState = 'off' | 'cranking' | 'starting' | 'running' | 'abLighting' | 'afterburner';

export interface EngineDrive {
  /** Dry lever 0..1 (idle..MIL). */
  lever: number;
  abSelected: boolean;
  abLever: number;
  mach: number;
  altitude: number;
  /** Fuel reaches the engine: tanks not empty, shut-off valve open, lever not at STOP, not cut by the start automation. */
  fuel: boolean;
  /** Start fuel and ignition are available (fuel pump running, engine controls powered). Needed only to light the engine. */
  ignition: boolean;
  /** The starter is driving this engine (0 or 1). */
  crank: number;
  /** The anti-surge system is powered. */
  antiSurge: boolean;
  /** Outside air temperature, K. */
  oat: number;
  /** Indicated airspeed, m/s (windmilling). */
  ias: number;
}

export function idleDrive(): EngineDrive {
  return { lever: 0, abSelected: false, abLever: 0, mach: 0, altitude: 0, fuel: true, ignition: true, crank: 0, antiSurge: true, oat: 288.15, ias: 0 };
}

export class Engine {
  state: EngineState = 'running';
  /** Spool speed as a fraction of maximum (1.0 = 100 % RPM). */
  rpm: number;
  /** Combustion. */
  lit = true;
  /** Exhaust gas temperature, K. */
  egt: number;
  /** Fuel was injected without a light-off (or the start was aborted after it): the next start without a cold crank is hot. */
  wet = false;
  /** Damaged by overtemperature: will not light again. */
  damaged = false;
  /** The start is hanging (below idle, no acceleration). */
  hung = false;
  /** Afterburner thrust fraction 0..1 of the increment above dry thrust. */
  abLevel = 0;
  thrust = 0; // N
  fuelFlow = 0; // kg/s
  private abTimer = 0;
  private lightTimer = 0;
  private overtempTimer = 0;
  /** Extra EGT for this start (hot start), K. */
  private startExcess = 0;
  private hungExcess = 0;
  private readonly s: AircraftData['engineStart'];
  private readonly st: AircraftData['starter'];

  private readonly d: AircraftData['engine'];

  constructor(data: AircraftData) {
    this.d = data.engine;
    this.s = data.engineStart;
    this.st = data.starter;
    const d = this.d;
    this.rpm = d.rpmIdle_pct / 100;
    this.egt = this.egtTarget(this.rpm, false);
  }

  get idle(): number {
    return this.d.rpmIdle_pct / 100;
  }

  get mil(): number {
    return this.d.rpmMil_pct / 100;
  }

  /** EGT in °C, for gauges and tests. */
  get egtC(): number {
    return this.egt - C0;
  }

  /** Steady-state RPM for a dry lever position 0..1. */
  rpmFor(lever: number): number {
    return this.idle + (this.mil - this.idle) * clamp(lever, 0, 1);
  }

  /** Steady EGT at a running RPM, K. */
  egtTarget(rpm: number, ab: boolean): number {
    const s = this.s;
    if (ab) return s.egtAb_degC + C0;
    const x = clamp((rpm - this.idle) / (this.mil - this.idle), 0, 1);
    return s.egtIdle_degC + (s.egtMil_degC - s.egtIdle_degC) * x + C0;
  }

  /** Puts the engine directly in the steady state for this lever (spawning, trim). */
  settle(lever: number, ab: boolean, abLever = 0): void {
    this.rpm = this.rpmFor(ab ? 1 : lever);
    this.lit = true;
    this.wet = false;
    this.hung = false;
    this.damaged = false;
    this.state = ab ? 'afterburner' : 'running';
    this.abLevel = ab ? this.d.abMinFraction + (1 - this.d.abMinFraction) * abLever : 0;
    this.abTimer = 0;
    this.egt = this.egtTarget(this.rpm, ab);
    this.startExcess = this.hungExcess = 0;
  }

  /** Cold and stopped, at outside air temperature `oat` (K). */
  setCold(oat: number): void {
    this.rpm = 0;
    this.lit = false;
    this.wet = false;
    this.hung = false;
    this.damaged = false;
    this.state = 'off';
    this.abLevel = 0;
    this.egt = oat;
    this.thrust = this.fuelFlow = 0;
    this.lightTimer = this.overtempTimer = this.startExcess = this.hungExcess = 0;
  }

  /** Clears the wet condition (fuel blown out by a cold crank). */
  dry(): void {
    this.wet = false;
  }

  step(dt: number, x: EngineDrive): void {
    const d = this.d;
    const s = this.s;
    const idle = this.idle;

    // Combustion.
    if (this.lit && !x.fuel) {
      this.lit = false; // shut down or flamed out
      this.hung = false;
    }
    if (!this.lit) {
      const canLight = !this.damaged && x.crank > 0 && x.ignition && x.fuel && this.rpm >= s.lightOffRpm_pct / 100;
      if (canLight) {
        this.lightTimer += dt;
        if (this.lightTimer >= s.lightOffDelay) {
          this.lit = true;
          this.lightTimer = 0;
          // A wet engine or an open throttle makes a hot start.
          this.startExcess = (this.wet ? s.egtHotStartExcess_degC : 0) + s.egtHotStartExcess_degC * clamp(x.lever, 0, 1);
          this.hungExcess = 0;
          this.wet = false;
        }
      } else {
        // Fuel sprayed without a light-off leaves the engine wet.
        if (this.lightTimer > 0.5) this.wet = true;
        this.lightTimer = 0;
      }
    }

    // RPM.
    let egtWant: number;
    if (this.lit && this.rpm < idle - 0.002) {
      // Start acceleration toward idle.
      let accel = s.startAccel + (x.crank > 0 ? this.st.assistRate : 0);
      this.hung = !x.antiSurge && this.rpm >= s.stallRpm_pct / 100;
      if (this.hung) accel = 0;
      this.rpm = Math.min(idle, this.rpm + accel * dt);
      if (this.hung) this.hungExcess += s.egtHungRise_degCps * dt;
      egtWant = s.egtStart_degC + C0 + this.startExcess + this.hungExcess;
    } else if (this.lit) {
      this.hung = false;
      this.startExcess = Math.max(0, this.startExcess - 40 * dt);
      const target = this.rpmFor(x.abSelected ? 1 : x.lever);
      const err = target - this.rpm;
      const rate = err / d.spoolTimeConstant;
      const lim = err > 0 ? d.spoolUpRate : d.spoolDownRate;
      this.rpm += clamp(rate, -lim, lim) * dt;
      egtWant = this.egtTarget(this.rpm, this.state === 'afterburner') + this.startExcess;
    } else {
      const windmill = x.ias * s.windmillRpmPerMs;
      const crankRpm = this.st.crankRpm_pct / 100;
      if (x.crank > 0 && this.rpm < crankRpm) {
        this.rpm = Math.min(crankRpm, this.rpm + this.st.crankRate * dt);
      } else {
        const target = Math.max(windmill, x.crank > 0 ? crankRpm : 0);
        this.rpm += (target - this.rpm) * Math.min(1, dt / s.rundownTau);
        if (this.rpm < 0.002 && target === 0) this.rpm = 0;
      }
      egtWant = x.oat;
    }
    const tau = this.lit ? s.egtTau : s.egtCoolTau;
    this.egt += (egtWant - this.egt) * Math.min(1, dt / tau);

    // Overtemperature damage.
    if (this.egt > s.egtMaxLimit_degC + C0) {
      this.overtempTimer += dt;
      if (this.overtempTimer >= s.overtempDamageTime) {
        this.damaged = true;
        this.lit = false;
      }
    } else this.overtempTimer = 0;

    // Afterburner and derived state.
    const abReady = this.lit && this.rpm >= this.mil - 0.02 && x.fuel;
    if (!this.lit) {
      this.state = x.crank > 0 ? 'cranking' : 'off';
      this.abLevel = 0;
    } else if (this.rpm < idle - 0.002) {
      this.state = 'starting';
      this.abLevel = 0;
    } else {
      if (this.state === 'off' || this.state === 'cranking' || this.state === 'starting') this.state = 'running';
      switch (this.state) {
        case 'running':
          if (x.abSelected && abReady) {
            this.state = 'abLighting';
            this.abTimer = 0;
          }
          break;
        case 'abLighting':
          if (!x.abSelected || !abReady) this.state = 'running';
          else if ((this.abTimer += dt) >= d.abLightDelay) {
            this.state = 'afterburner';
            this.abLevel = d.abMinFraction;
          }
          break;
        case 'afterburner':
          if (!x.abSelected || !abReady) {
            this.state = 'running';
            this.abLevel = 0;
          }
          break;
      }
      if (this.state === 'afterburner') {
        const want = d.abMinFraction + (1 - d.abMinFraction) * clamp(x.abLever, 0, 1);
        const st = d.abRate * dt;
        this.abLevel = this.abLevel < want ? Math.min(want, this.abLevel + st) : Math.max(want, this.abLevel - st);
      }
    }
    this.computeThrust(x.mach, x.altitude, this.lit);
  }

  computeThrust(mach: number, altitude: number, lit = true): void {
    const d = this.d;
    if (!lit || !this.lit || this.rpm < this.idle * 0.5) {
      this.thrust = 0;
      this.fuelFlow = 0;
      return;
    }
    const x = clamp((this.rpm - this.idle) / (this.mil - this.idle), 0, 1);
    // Below idle (during a start) thrust and flow fall off with RPM.
    const sub = clamp((this.rpm - this.idle * 0.5) / (this.idle * 0.5), 0, 1);
    const dryFrac = (d.thrustAtIdle + (1 - d.thrustAtIdle) * Math.pow(x, d.rpmExponent)) * sub;
    const mil = d.thrustMil * lerp2(d.lapseAltitudes, d.lapseMachs, d.lapseMil, altitude, mach);
    const dry = mil * dryFrac;
    let thrust = dry;
    let flow = dry * d.tsfcMil;
    if (this.state === 'afterburner') {
      const full = d.thrustAb * lerp2(d.lapseAltitudes, d.lapseMachs, d.lapseAb, altitude, mach);
      const extra = Math.max(0, full - mil) * this.abLevel;
      thrust = mil + extra;
      // Incremental TSFC of the afterburner, chosen so that static full AB burns thrustAb × tsfcAb.
      const tsfcInc = (d.thrustAb * d.tsfcAb - d.thrustMil * d.tsfcMil) / (d.thrustAb - d.thrustMil);
      flow = mil * d.tsfcMil + extra * tsfcInc;
    }
    this.thrust = thrust;
    this.fuelFlow = flow;
  }
}
