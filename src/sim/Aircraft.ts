import { Quaternion, Vector3 } from 'three';
import type { AircraftData } from '../data/aircraft';
import type { ControlFrame } from '../input/PilotInput';
import { Airbrake, DragChute, Flaps, LandingGear, ThrottleLever } from './systems';
import { KT, DEG } from './units';
import { clamp } from './table';

/**
 * Aircraft state. Step 1 of M2: systems and controls only; the aircraft is
 * parked (no flight model yet).
 */
export class Aircraft {
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  readonly orientation = new Quaternion();
  readonly omega = new Vector3();

  readonly throttle = new ThrottleLever();
  readonly gear: LandingGear;
  readonly flaps: Flaps;
  readonly airbrake: Airbrake;
  readonly chute: DragChute;

  fuel: number;
  /** Pitch trim, stabilator radians (negative = nose up). */
  trim = 0;
  readonly stick = { pitch: 0, roll: 0, yaw: 0 };
  brake = 0;
  weightOnWheels = true;
  ias = 0;

  constructor(readonly data: AircraftData) {
    const s = data.systems;
    this.gear = new LandingGear(s.gearTransitTime);
    this.flaps = new Flaps(s.flapsTransitTime, data.aero.flaps.maxSpeedIas_kt * KT);
    this.airbrake = new Airbrake(s.airbrakeTransitTime, s.airbrakeBlowbackIas_kt * KT);
    this.chute = new DragChute(s.chuteDeployTime, s.chuteSeparationIas_kt * KT);
    this.fuel = data.mass.startFuel;
  }

  applyControls(dt: number, c: ControlFrame): void {
    this.stick.pitch = clamp(c.pitch, -1, 1);
    this.stick.roll = clamp(c.roll, -1, 1);
    this.stick.yaw = clamp(c.yaw, -1, 1);
    this.brake = clamp(c.brake, 0, 1);
    if (c.throttleAxis !== null) this.throttle.setAxis(c.throttleAxis);
    if (c.throttleUp > 0) this.throttle.increase(dt * c.throttleUp, c.throttleUpFresh);
    else if (c.throttleDown > 0) this.throttle.decrease(dt * c.throttleDown, c.throttleDownFresh);
    const [lo, hi] = this.data.controls.trimRange_deg;
    this.trim = clamp(this.trim - c.trim * this.data.controls.trimRate_degps * DEG * dt, lo * DEG, hi * DEG);
    if (c.gear) this.gear.toggle(this.weightOnWheels);
    if (c.flaps) this.flaps.cycle();
    if (c.airbrake) this.airbrake.toggle();
    if (c.chute) this.chute.command();
  }

  step(dt: number, c: ControlFrame): void {
    this.applyControls(dt, c);
    this.gear.step(dt);
    this.flaps.step(dt, this.ias);
    this.airbrake.step(dt, this.gear.state === 'up', this.ias);
    this.chute.step(dt, this.ias);
  }
}
