import type { AircraftData } from '../../data/aircraft';
import { clamp } from '../table';
import { KGFCM2 } from '../units';

/**
 * 28 V DC system with an AC side.
 *
 * DC sources: ground power (through the BAT / GND PWR switch), the battery
 * (same switch) and the DC generator (its own switch, engine above the
 * on-line RPM). The bus takes the highest voltage. AC comes from the AC
 * generator or, from the DC bus, the converter.
 *
 * States: `dead` (no DC), `battery`, `ground`, `generator` — the source
 * holding the bus.
 */
export type DcSource = 'dead' | 'battery' | 'ground' | 'generator';

export interface ElectricalInputs {
  bat: boolean;
  converter: boolean;
  genAC: boolean;
  genDC: boolean;
  groundPower: boolean;
  /** Highest engine RPM fraction. */
  rpm: number;
  /** The starter is being lit / cranking (heavy load). */
  starterLoad: boolean;
}

export class Electrical {
  /** Battery state of charge 0..1. */
  charge = 1;
  dcVolts = 0;
  dc = false;
  ac = false;
  source: DcSource = 'dead';
  genOnline = false;
  dcGenOnline = false;
  acGenOnline = false;

  constructor(private readonly d: AircraftData['electrical']) {}

  batteryVolts(load: boolean, starter: boolean): number {
    const d = this.d;
    // A flat battery collapses: the last 5 % of charge takes the voltage to zero.
    const c = clamp(this.charge, 0, 1);
    const v = (d.batteryEmpty_V + (d.batteryFull_V - d.batteryEmpty_V) * c) * Math.min(1, c / 0.05);
    return Math.max(0, v - (load ? d.batterySag_V : 0) - (starter ? d.starterSag_V : 0));
  }

  step(dt: number, x: ElectricalInputs): void {
    const d = this.d;
    this.genOnline = x.rpm * 100 >= d.generatorOnlineRpm_pct;
    this.dcGenOnline = this.genOnline && x.genDC;
    this.acGenOnline = this.genOnline && x.genAC;
    let v = 0;
    let src: DcSource = 'dead';
    if (x.bat) {
      const vb = this.batteryVolts(true, x.starterLoad);
      if (vb > v) {
        v = vb;
        src = 'battery';
      }
      if (x.groundPower && d.groundPower_V > v) {
        v = d.groundPower_V;
        src = 'ground';
      }
    }
    if (this.dcGenOnline && d.generator_V > v) {
      v = d.generator_V;
      src = 'generator';
    }
    this.dc = v >= d.busMin_V;
    if (!this.dc) {
      v = x.bat ? Math.max(0, v) : 0;
      src = 'dead';
    }
    this.dcVolts = v;
    this.source = src;

    // Battery charge.
    if (x.bat && src === 'battery') this.charge -= (dt / d.batteryCapacity_s) * (x.starterLoad ? d.starterDrainFactor : 1);
    else if (x.bat && (src === 'ground' || src === 'generator')) this.charge += dt / d.batteryRecharge_s;
    this.charge = clamp(this.charge, 0, 1);

    this.ac = this.acGenOnline || (x.converter && this.dc);
  }

  /** Volts available to the starter right now (drops on the battery alone). */
  starterVolts(): number {
    if (!this.dc) return 0;
    if (this.source === 'battery') return this.batteryVolts(true, true);
    return this.dcVolts;
  }
}

/**
 * Two hydraulic systems. ESTIMATED: the main system is pressurised by the
 * left engine's pump, the booster system by the right engine's. Flight
 * controls work from either; gear, flaps, airbrake and nosewheel steering
 * need the main system. With no pump running, pressure bleeds down to the
 * accumulator charge.
 */
export class Hydraulics {
  /** Pressures, Pa: [main, booster]. */
  readonly p = [0, 0];

  constructor(private readonly d: AircraftData['hydraulics']) {
    this.p[0] = this.p[1] = d.accumulator_kgfcm2 * KGFCM2;
  }

  setCold(): void {
    this.p[0] = this.p[1] = this.d.accumulator_kgfcm2 * KGFCM2;
  }

  setReady(): void {
    this.p[0] = this.p[1] = this.d.nominal_kgfcm2 * KGFCM2;
  }

  kgf(i: number): number {
    return this.p[i] / KGFCM2;
  }

  get mainKgf(): number {
    return this.kgf(0);
  }

  get boostKgf(): number {
    return this.kgf(1);
  }

  step(dt: number, rpmMain: number, rpmBoost: number): void {
    const d = this.d;
    const rpms = [rpmMain, rpmBoost];
    for (let i = 0; i < 2; i++) {
      const pump = clamp((rpms[i] * 100 - d.pumpStartRpm_pct) / (d.pumpFullRpm_pct - d.pumpStartRpm_pct), 0, 1);
      const p = this.p[i] / KGFCM2;
      let next: number;
      if (pump > 0) {
        const target = d.accumulator_kgfcm2 + (d.nominal_kgfcm2 - d.accumulator_kgfcm2) * pump;
        next = target > p ? p + (target - p) * Math.min(1, dt / d.riseTau) : Math.max(target, p - d.bleed_kgfcm2ps * 10 * dt);
      } else {
        next = p > d.accumulator_kgfcm2 ? Math.max(d.accumulator_kgfcm2, p - d.bleed_kgfcm2ps * dt) : p;
      }
      this.p[i] = next * KGFCM2;
    }
  }

  private factor(kgf: number): number {
    const d = this.d;
    return clamp((kgf - d.failure_kgfcm2) / (d.normalMin_kgfcm2 - d.failure_kgfcm2), 0, 1);
  }

  /** 0..1: control surface actuator authority (either system). */
  get surfaceFactor(): number {
    return this.factor(Math.max(this.kgf(0), this.kgf(1)));
  }

  /** 0..1: gear, flaps, airbrake and steering (main system). */
  get utilityFactor(): number {
    return this.factor(this.kgf(0));
  }

  low(i: number): boolean {
    return this.kgf(i) < this.d.failure_kgfcm2;
  }

  /** Both systems inside the normal band. */
  get normal(): boolean {
    return this.kgf(0) >= this.d.normalMin_kgfcm2 && this.kgf(1) >= this.d.normalMin_kgfcm2;
  }
}

/** Main and emergency air bottles; wheel brakes and emergency gear. */
export class Pneumatics {
  main: number;
  emergency: number;
  /** Brake pressures, Pa: [left, right]. */
  readonly brake = [0, 0];

  constructor(private readonly d: AircraftData['pneumatics']) {
    this.main = d.main_kgfcm2 * KGFCM2;
    this.emergency = d.emergency_kgfcm2 * KGFCM2;
  }

  reset(): void {
    this.main = this.d.main_kgfcm2 * KGFCM2;
    this.emergency = this.d.emergency_kgfcm2 * KGFCM2;
    this.brake[0] = this.brake[1] = 0;
  }

  step(dt: number, lever: number): void {
    const target = clamp(lever, 0, 1) * this.d.brakeNormal_kgfcm2 * KGFCM2;
    for (let i = 0; i < 2; i++) this.brake[i] += (target - this.brake[i]) * Math.min(1, dt / 0.25); // ESTIMATED lag: "brakes with a slight delay" (DCS)
  }

  /** Uses emergency air for one gear extension; returns false if the bottle is too low. */
  useEmergencyGear(): boolean {
    const use = this.d.emergencyGearUse_kgfcm2 * KGFCM2;
    if (this.emergency < use) return false;
    this.emergency -= use;
    return true;
  }
}
