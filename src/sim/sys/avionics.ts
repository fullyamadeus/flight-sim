import type { AircraftData } from '../../data/aircraft';
import { DEG, KMH } from '../units';
import { approach } from '../table';

/**
 * A heading-and-attitude gyro: powered from the AC bus, erects in
 * `gyroErectTime`; loses erection when power is lost.
 */
export class Gyro {
  powered = false;
  erect = 0; // seconds of erection
  constructor(private readonly erectTime: number) {}

  get ready(): boolean {
    return this.erect >= this.erectTime;
  }

  step(dt: number, powered: boolean): void {
    this.powered = powered;
    this.erect = powered ? this.erect + dt : 0;
  }

  setReady(): void {
    this.powered = true;
    this.erect = this.erectTime;
  }

  setCold(): void {
    this.powered = false;
    this.erect = 0;
  }
}

/**
 * Gyros, heading alignment and the navigation system (A-323 panel).
 *
 * Heading starts with an error; holding MAG HDG SLAVE for `magSlaveTime`
 * with the selected gyro erected removes it. The navigation system needs
 * `navPrepTime` after power-up (FAST PREP light) and OPER mode before the
 * HSI shows valid data.
 */
export class Navigation {
  readonly main: Gyro;
  readonly stby: Gyro;
  /** Heading error of the gyro heading, rad. */
  headingError: number;
  slaveTimer = 0;
  aligned = false;
  navPowered = false;
  prep = 0;
  oper = false;

  constructor(private readonly d: AircraftData['avionics']) {
    this.main = new Gyro(d.gyroErectTime);
    this.stby = new Gyro(d.gyroErectTime);
    this.headingError = d.initialHeadingError_deg * DEG;
  }

  setCold(): void {
    this.main.setCold();
    this.stby.setCold();
    this.headingError = this.d.initialHeadingError_deg * DEG;
    this.slaveTimer = 0;
    this.aligned = false;
    this.navPowered = false;
    this.prep = 0;
    this.oper = false;
  }

  setReady(): void {
    this.main.setReady();
    this.stby.setReady();
    this.headingError = 0;
    this.aligned = true;
    this.navPowered = true;
    this.prep = this.d.navPrepTime;
    this.oper = true;
  }

  selected(useStby: boolean): Gyro {
    return useStby ? this.stby : this.main;
  }

  get fastPrep(): boolean {
    return this.navPowered && this.prep >= this.d.navPrepTime;
  }

  get navReady(): boolean {
    return this.fastPrep && this.oper;
  }

  /** ADI usable. */
  adiValid(useStby: boolean): boolean {
    return this.selected(useStby).ready;
  }

  /** HSI heading usable. */
  hsiValid(useStby: boolean): boolean {
    return this.navReady && this.selected(useStby).ready;
  }

  step(dt: number, ac: boolean, sw: { gyroMain: boolean; gyroStby: boolean; nav: boolean; oper: boolean; useStby: boolean; slave: boolean }): void {
    this.main.step(dt, ac && sw.gyroMain);
    this.stby.step(dt, ac && sw.gyroStby);
    // A gyro that loses power must be aligned again.
    if (!this.selected(sw.useStby).powered && this.aligned) {
      this.aligned = false;
      this.headingError = this.d.initialHeadingError_deg * DEG;
    }
    if (sw.slave && this.selected(sw.useStby).ready) {
      this.slaveTimer += dt;
      if (this.slaveTimer >= this.d.magSlaveTime) {
        this.headingError = 0;
        this.aligned = true;
      }
    } else this.slaveTimer = 0;
    this.navPowered = ac && sw.nav;
    this.prep = this.navPowered ? this.prep + dt : 0;
    this.oper = sw.oper;
  }
}

/**
 * Automatic flight control system (SAU): dampers and the COC (SOS) limiter.
 *
 * Power-up starts a built-in test. The BIT moves the stick itself, so it
 * needs hydraulic pressure, a centred stick and neutral trim; otherwise it
 * fails, and DAMPER restarts it. After a good BIT the dampers and the AOA /
 * g limiter work; the DAMPER button switches the dampers off and on.
 */
export type AfcsState = 'off' | 'bit' | 'ready' | 'failed';

export class Afcs {
  state: AfcsState = 'off';
  timer = 0;
  damperOn = true;
  failReason = '';

  constructor(private readonly d: AircraftData['avionics']) {}

  setReady(): void {
    this.state = 'ready';
    this.damperOn = true;
    this.timer = 0;
  }

  setCold(): void {
    this.state = 'off';
    this.damperOn = true;
    this.timer = 0;
  }

  get damperActive(): boolean {
    return this.state === 'ready' && this.damperOn;
  }

  /** The COC limiter works. */
  get cocActive(): boolean {
    return this.state === 'ready';
  }

  step(dt: number, x: { powered: boolean; hydraulicsNormal: boolean; stick: number; trimNeutral: boolean; damperPressed: boolean }): void {
    if (!x.powered) {
      this.state = 'off';
      return;
    }
    switch (this.state) {
      case 'off':
        this.state = 'bit';
        this.timer = 0;
        this.damperOn = true;
        break;
      case 'bit':
        this.timer += dt;
        if (!x.hydraulicsNormal) this.fail('no hydraulic pressure');
        else if (x.stick > this.d.afcsStickTolerance) this.fail('stick moved during the BIT');
        else if (!x.trimNeutral) this.fail('trim not neutral');
        else if (this.timer >= this.d.afcsBitTime) this.state = 'ready';
        break;
      case 'ready':
        if (x.damperPressed) this.damperOn = !this.damperOn;
        break;
      case 'failed':
        if (x.damperPressed) {
          this.state = 'bit';
          this.timer = 0;
        }
        break;
    }
  }

  /** Stick deflection the BIT applies (for the cockpit stick), −1..1. */
  bitStick(): { pitch: number; roll: number } {
    if (this.state !== 'bit') return { pitch: 0, roll: 0 };
    const t = this.timer;
    return { pitch: 0.25 * Math.sin(t * 2.2) * Math.min(1, t), roll: 0.25 * Math.sin(t * 1.4 + 1) * Math.min(1, t) };
  }

  private fail(reason: string): void {
    this.state = 'failed';
    this.failReason = reason;
  }
}

/**
 * Canopy: handle OPEN / AJAR / CLOSED; an electric actuator moves it when
 * the DC bus is alive. Locked only when the handle is CLOSED and the canopy
 * fully down. Unlocked above `lossIas_kmh`, it separates.
 */
export class Canopy {
  /** 0 = fully open, 1 = closed. */
  position = 0;
  lost = false;

  constructor(private readonly d: AircraftData['canopy']) {}

  setCold(): void {
    this.position = 0;
    this.lost = false;
  }

  setReady(): void {
    this.position = 1;
    this.lost = false;
  }

  locked(handle: number): boolean {
    return !this.lost && handle === 2 && this.position >= 1;
  }

  step(dt: number, handle: number, dc: boolean, ias: number): boolean {
    if (this.lost) return false;
    const target = handle === 0 ? 0 : handle === 1 ? this.d.ajarPosition : 1;
    if (dc) this.position = approach(this.position, target, dt / this.d.travelTime);
    if (!this.locked(handle) && ias > this.d.lossIas_kmh * KMH) {
      this.lost = true;
      this.position = 0;
      return true;
    }
    return false;
  }
}
