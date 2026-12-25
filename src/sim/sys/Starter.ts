import type { AircraftData } from '../../data/aircraft';
import type { Engine } from '../Engine';

/**
 * GTDE-117 gas-turbine starter and the ground start automation.
 *
 * GND START with the start automation powered (ENGINE CONTROL on, DC bus):
 *   off → lighting (the GTDE itself starts: heavy battery load, needs fuel
 *   and enough voltage) → crank engine (right first for BOTH) → next engine
 *   → rundown → off.
 *
 * Mode START cranks with fuel and ignition until the engine is lit above the
 * cut-off RPM. ENG COLD CRANK turns the engines without fuel (to blow out a
 * wet engine). APU COLD CRANK turns only the starter.
 *
 * Nothing here refuses the pilot: a wrong order gives a physical result
 * (no light-off, a failed GTDE start, a hung or hot start).
 */
export type StarterState = 'off' | 'lighting' | 'crank' | 'coldCrank' | 'apuColdCrank' | 'rundown';

export interface StarterInputs {
  /** GND START pressed this step. */
  gndStart: boolean;
  /** 0 START, 1 ENG COLD CRANK, 2 APU COLD CRANK. */
  mode: number;
  /** 0 LEFT, 1 BOTH, 2 RIGHT. */
  select: number;
  /** Start automation powered: ENGINE CONTROL switch on and DC bus alive. */
  powered: boolean;
  /** Voltage available to the starter. */
  volts: number;
  /** The fuel booster pump is running. */
  fuel: boolean;
}

export class Starter {
  state: StarterState = 'off';
  timer = 0;
  /** Engine being cranked, −1 if none. */
  current = -1;
  private queue: number[] = [];
  /** Failure events since the last read ('starterFail', 'startFail'). */
  readonly failures: string[] = [];
  /** The last start began (GND START accepted). */
  started = false;

  constructor(
    private readonly d: AircraftData['starter'],
    private readonly elec: AircraftData['electrical'],
    private readonly engines: readonly Engine[],
  ) {}

  reset(): void {
    this.state = 'off';
    this.timer = 0;
    this.current = -1;
    this.queue = [];
    this.failures.length = 0;
    this.started = false;
  }

  /** The starter drives engine i this step. */
  crank(i: number): number {
    return (this.state === 'crank' || this.state === 'coldCrank') && this.current === i ? 1 : 0;
  }

  /** Start fuel and ignition for engine i (START mode only). */
  ignition(i: number): boolean {
    return this.state === 'crank' && this.current === i;
  }

  get running(): boolean {
    return this.state !== 'off';
  }

  /** Heavy electrical load: the GTDE is being lit. */
  get load(): boolean {
    return this.state === 'lighting' || this.state === 'apuColdCrank';
  }

  private isRunning(e: Engine): boolean {
    return e.lit && e.rpm >= e.idle - 0.02;
  }

  step(dt: number, x: StarterInputs): void {
    const d = this.d;
    if (this.state !== 'off' && !x.powered) {
      if (this.state === 'lighting' || this.state === 'crank') this.failures.push('starterFail');
      this.state = 'off';
      this.current = -1;
      return;
    }
    this.timer += dt;
    switch (this.state) {
      case 'off': {
        if (!x.gndStart || !x.powered) break;
        this.started = true;
        if (x.mode === 2) {
          this.state = 'apuColdCrank';
          this.timer = 0;
          break;
        }
        const order = x.select === 0 ? [0] : x.select === 2 ? [1] : [1, 0];
        this.queue = order.filter((i) => !this.isRunning(this.engines[i]));
        if (this.queue.length === 0) break;
        this.coldMode = x.mode === 1;
        if (x.volts < this.elec.starterMin_V) {
          this.failures.push('starterFail');
          break;
        }
        this.state = 'lighting';
        this.timer = 0;
        break;
      }
      case 'lighting':
        if (x.volts < this.elec.starterMin_V - 1) {
          this.failures.push('starterFail');
          this.state = 'off';
          break;
        }
        if (this.timer >= d.spinUpTime) {
          if (!x.fuel) {
            // The GTDE needs fuel to light: no start.
            this.failures.push('starterFail');
            this.state = 'off';
            break;
          }
          this.next();
        }
        break;
      case 'crank': {
        const e = this.engines[this.current];
        if (e.damaged) {
          this.failures.push('startFail');
          this.next();
        } else if (e.lit && e.rpm >= d.cutoffRpm_pct / 100) this.next();
        else if (this.timer >= d.maxCrankTime) {
          this.failures.push('startFail');
          this.next();
        }
        break;
      }
      case 'coldCrank':
        if (this.timer >= d.coldCrankTime) {
          const e = this.engines[this.current];
          if (!e.lit) e.dry();
          this.next();
        }
        break;
      case 'apuColdCrank':
        if (this.timer >= d.apuColdCrankTime) this.state = 'off';
        break;
      case 'rundown':
        if (this.timer >= d.rundownTime) this.state = 'off';
        break;
    }
  }

  private coldMode = false;

  private next(): void {
    const n = this.queue.shift();
    this.timer = 0;
    if (n === undefined) {
      this.current = -1;
      this.state = 'rundown';
      return;
    }
    this.current = n;
    this.state = this.coldMode ? 'coldCrank' : 'crank';
  }
}
