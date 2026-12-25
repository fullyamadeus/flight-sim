import type { AircraftData } from '../data/aircraft';
import { lerp2, clamp } from './table';

/**
 * One RD-33 as a state machine. In M2 engines are always running; the
 * starting sequence (GTDE-117 starter) arrives with the cold start in M3.
 *
 * States: 'running' (dry), 'abLighting' (afterburner selected, waiting for
 * light-off), 'afterburner' (lit).
 */
export type EngineState = 'running' | 'abLighting' | 'afterburner';

export class Engine {
  state: EngineState = 'running';
  /** Spool speed as a fraction of maximum (1.0 = 100 % RPM). */
  rpm: number;
  /** Afterburner thrust fraction 0..1 of the increment above dry thrust. */
  abLevel = 0;
  private abTimer = 0;
  thrust = 0; // N
  fuelFlow = 0; // kg/s

  constructor(private readonly d: AircraftData['engine']) {
    this.rpm = d.rpmIdle_pct / 100;
  }

  get idle(): number {
    return this.d.rpmIdle_pct / 100;
  }

  get mil(): number {
    return this.d.rpmMil_pct / 100;
  }

  /** Steady-state RPM for a dry lever position 0..1. */
  rpmFor(lever: number): number {
    return this.idle + (this.mil - this.idle) * clamp(lever, 0, 1);
  }

  /** Puts the engine directly in the steady state for this lever (spawning, trim). */
  settle(lever: number, ab: boolean, abLever = 0): void {
    this.rpm = this.rpmFor(ab ? 1 : lever);
    this.state = ab ? 'afterburner' : 'running';
    this.abLevel = ab ? this.d.abMinFraction + (1 - this.d.abMinFraction) * abLever : 0;
    this.abTimer = 0;
  }

  /**
   * lever: dry 0..1; abSelected/abLever from the throttle lever.
   * mach/altitude for thrust lapse. hasFuel false flames the engine down to zero thrust.
   */
  step(dt: number, lever: number, abSelected: boolean, abLever: number, mach: number, altitude: number, hasFuel: boolean): void {
    const d = this.d;
    const target = hasFuel ? this.rpmFor(abSelected ? 1 : lever) : 0;
    const err = target - this.rpm;
    const rate = err / d.spoolTimeConstant;
    const lim = err > 0 ? d.spoolUpRate : d.spoolDownRate;
    this.rpm += clamp(rate, -lim, lim) * dt;

    // Afterburner state machine.
    const abReady = this.rpm >= this.mil - 0.02 && hasFuel;
    switch (this.state) {
      case 'running':
        if (abSelected && abReady) {
          this.state = 'abLighting';
          this.abTimer = 0;
        }
        break;
      case 'abLighting':
        if (!abSelected || !abReady) this.state = 'running';
        else if ((this.abTimer += dt) >= d.abLightDelay) {
          this.state = 'afterburner';
          this.abLevel = d.abMinFraction;
        }
        break;
      case 'afterburner':
        if (!abSelected || !abReady) {
          this.state = 'running';
          this.abLevel = 0;
        }
        break;
    }
    if (this.state === 'afterburner') {
      const want = d.abMinFraction + (1 - d.abMinFraction) * clamp(abLever, 0, 1);
      const s = d.abRate * dt;
      this.abLevel = this.abLevel < want ? Math.min(want, this.abLevel + s) : Math.max(want, this.abLevel - s);
    }
    this.computeThrust(mach, altitude, hasFuel);
  }

  computeThrust(mach: number, altitude: number, hasFuel = true): void {
    const d = this.d;
    if (!hasFuel || this.rpm < this.idle * 0.5) {
      this.thrust = 0;
      this.fuelFlow = 0;
      return;
    }
    const x = clamp((this.rpm - this.idle) / (this.mil - this.idle), 0, 1);
    const dryFrac = d.thrustAtIdle + (1 - d.thrustAtIdle) * Math.pow(x, d.rpmExponent);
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
