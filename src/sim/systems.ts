import { approach, clamp } from './table';

/**
 * Aircraft systems as small explicit state machines. Each has a `state`
 * string, accepts commands, and advances in `step(dt, ...)`. They know nothing
 * about input devices; the input layer calls their commands.
 */

// ---------------------------------------------------------------------------
// Throttle lever with an afterburner detent.

export type ThrottleState = 'dry' | 'afterburner';

/**
 * Lever position: `dry` in [0, 1] from idle to MIL (maximum dry); in
 * `afterburner` state, `ab` in [0, 1] from minimum to full afterburner.
 * Moving the lever up stops at the MIL detent; a fresh push past it selects
 * afterburner. Coming back, it stops at minimum afterburner, and a fresh pull
 * deselects it.
 */
export class ThrottleLever {
  state: ThrottleState = 'dry';
  dry = 0;
  ab = 0;
  /** Lever travel per second while a key is held. */
  constructor(readonly rate = 0.5) {}

  /** `held`: increase key is down this step; `fresh`: it was pressed this step. */
  increase(dt: number, fresh: boolean): void {
    if (this.state === 'dry') {
      if (this.dry >= 1 && fresh) {
        this.state = 'afterburner';
        this.ab = 0;
        return;
      }
      this.dry = Math.min(1, this.dry + this.rate * dt);
    } else {
      this.ab = Math.min(1, this.ab + this.rate * dt);
    }
  }

  decrease(dt: number, fresh: boolean): void {
    if (this.state === 'afterburner') {
      if (this.ab <= 0 && fresh) {
        this.state = 'dry';
        this.dry = 1;
        return;
      }
      this.ab = Math.max(0, this.ab - this.rate * dt);
    } else {
      this.dry = Math.max(0, this.dry - this.rate * dt);
    }
  }

  /** Absolute axis (joystick throttle) in [0, 1]: the top `abZone` is afterburner. */
  setAxis(a: number, abZone = 0.15): void {
    const x = clamp(a, 0, 1);
    if (x > 1 - abZone) {
      this.state = 'afterburner';
      this.dry = 1;
      this.ab = clamp((x - (1 - abZone)) / abZone, 0, 1);
      if (this.ab > 0.999) this.ab = 1;
    } else {
      this.state = 'dry';
      this.dry = x / (1 - abZone);
      this.ab = 0;
    }
  }

  set(dry: number, afterburner = false, ab = 0): void {
    this.dry = clamp(dry, 0, 1);
    this.state = afterburner ? 'afterburner' : 'dry';
    this.ab = afterburner ? clamp(ab, 0, 1) : 0;
  }
}

// ---------------------------------------------------------------------------
// Landing gear.

export type GearState = 'down' | 'retracting' | 'up' | 'extending';

export class LandingGear {
  state: GearState = 'down';
  /** 1 = down and locked, 0 = up and locked. */
  position = 1;
  /** Extended by the emergency air system: cannot be retracted. */
  emergency = false;
  private emergencyTime = 0;
  constructor(readonly transitTime: number) {}

  /** Toggles the gear lever. Retraction is blocked with weight on wheels. Returns false if refused. */
  toggle(weightOnWheels: boolean): boolean {
    if (this.state === 'down' || this.state === 'extending') {
      if (weightOnWheels || this.emergency) return false;
      this.state = 'retracting';
    } else {
      this.state = 'extending';
    }
    return true;
  }

  /** Lever position: true = up. */
  command(up: boolean): void {
    if (up && !this.emergency && (this.state === 'down' || this.state === 'extending')) this.state = 'retracting';
    else if (!up && (this.state === 'up' || this.state === 'retracting')) this.state = 'extending';
  }

  /** Pneumatic extension over `time` seconds, independent of hydraulics. */
  emergencyExtend(time: number): void {
    this.emergency = true;
    this.emergencyTime = time;
    if (this.state !== 'down') this.state = 'extending';
  }

  setDown(down: boolean): void {
    this.state = down ? 'down' : 'up';
    this.position = down ? 1 : 0;
    this.emergency = false;
  }

  get downLocked(): boolean {
    return this.state === 'down';
  }

  /** `hydraulic`: 0..1 hydraulic power available for normal operation. */
  step(dt: number, hydraulic = 1): void {
    const rate = this.emergency ? dt / this.emergencyTime : (dt * hydraulic) / this.transitTime;
    if (this.state === 'retracting') {
      this.position = Math.max(0, this.position - rate);
      if (this.position === 0) this.state = 'up';
    } else if (this.state === 'extending') {
      this.position = Math.min(1, this.position + rate);
      if (this.position === 1) this.state = 'down';
    }
  }
}

// ---------------------------------------------------------------------------
// Flaps: three selector positions.

export type FlapSelect = 'up' | 'takeoff' | 'landing';
const FLAP_POS: Record<FlapSelect, number> = { up: 0, takeoff: 0.6, landing: 1 };

export class Flaps {
  selected: FlapSelect = 'up';
  /** 0 = retracted, 0.6 = take-off, 1 = landing. */
  position = 0;
  /** True while flaps are held up by the overspeed protection. */
  blownUp = false;
  constructor(readonly transitTime: number, readonly maxIas: number) {}

  /** Cycles up → take-off → landing → up. */
  cycle(): void {
    this.selected = this.selected === 'up' ? 'takeoff' : this.selected === 'takeoff' ? 'landing' : 'up';
  }

  select(s: FlapSelect): void {
    this.selected = s;
  }

  setImmediate(s: FlapSelect): void {
    this.selected = s;
    this.position = FLAP_POS[s];
  }

  get state(): 'up' | 'takeoff' | 'landing' | 'moving' {
    return this.position === FLAP_POS[this.selected] ? this.selected : 'moving';
  }

  step(dt: number, ias: number): void {
    this.blownUp = ias > this.maxIas && this.selected !== 'up';
    const target = this.blownUp ? 0 : FLAP_POS[this.selected];
    this.position = approach(this.position, target, dt / this.transitTime);
  }
}

// ---------------------------------------------------------------------------
// Airbrake: toggled; blown back at high speed; inhibited with the gear down.

export class Airbrake {
  commanded = false;
  position = 0;
  constructor(readonly transitTime: number, readonly blowbackIas: number) {}

  toggle(): void {
    this.commanded = !this.commanded;
  }

  /** Inhibited when the gear is not up (source: DCS manual) or above the blow-back speed. */
  inhibited(gearUp: boolean, ias: number): boolean {
    return !gearUp || ias > this.blowbackIas;
  }

  step(dt: number, gearUp: boolean, ias: number): void {
    const out = this.commanded && !this.inhibited(gearUp, ias);
    this.position = approach(this.position, out ? 1 : 0, dt / this.transitTime);
  }
}

// ---------------------------------------------------------------------------
// Brake chute: stowed → deploying → deployed → gone (jettisoned or torn off).

export type ChuteState = 'stowed' | 'deploying' | 'deployed' | 'jettisoned' | 'failed';

export class DragChute {
  state: ChuteState = 'stowed';
  /** Drag fraction 0..1. */
  inflation = 0;
  constructor(readonly deployTime: number, readonly separationIas: number) {}

  /** First press releases it; a second press jettisons it. */
  command(): void {
    if (this.state === 'stowed') this.state = 'deploying';
    else if (this.state === 'deploying' || this.state === 'deployed') this.state = 'jettisoned';
  }

  step(dt: number, ias: number): void {
    if (this.state === 'deploying') {
      this.inflation = Math.min(1, this.inflation + dt / this.deployTime);
      if (this.inflation >= 1) this.state = 'deployed';
    }
    if ((this.state === 'deploying' || this.state === 'deployed') && ias > this.separationIas) this.state = 'failed';
    if (this.state === 'jettisoned' || this.state === 'failed') this.inflation = 0;
  }

  reset(): void {
    this.state = 'stowed';
    this.inflation = 0;
  }
}
