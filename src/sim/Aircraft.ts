import { Quaternion, Vector3 } from 'three';
import type { AircraftData } from '../data/aircraft';
import type { ControlFrame } from '../input/PilotInput';
import { Airbrake, DragChute, Flaps, LandingGear, ThrottleLever } from './systems';
import { Engine } from './Engine';
import { AircraftSystems } from './sys/AircraftSystems';
import { AeroOutput, computeAero, emptyAero, AeroInput } from './aero';
import { AirState, atmosphere, casFromTas } from './atmosphere';
import { KT, DEG, G0 } from './units';
import { approach, clamp, lerp1 } from './table';
import { AirMass } from './AirMass';
import { AIR } from '../data/weather';

/** Ground interaction, supplied by the simulation (step 3: gear, brakes, crash detection). */
export interface GroundModel {
  /** Adds ground forces (world frame, N) and moments (aero body frame, N m) for this step. */
  apply(ac: Aircraft, dt: number, force: Vector3, moment: Vector3): void;
}

const NORMAL_MASS = 15240; // kg, the mass the inertia data refers to (AW normal take-off weight)

/**
 * The MiG-29A as a 6-DOF rigid body.
 *
 * World frame: x east, y up, z south (metres). Body frame (three.js):
 * x right, y up, z aft. Aerodynamics use aero axes (X fwd, Y right, Z down);
 * conversions: aero (X, Y, Z) = (−z, x, −y) of the body frame.
 */
export class Aircraft {
  readonly position = new Vector3();
  /** World-frame velocity, m/s. */
  readonly velocity = new Vector3();
  /** Body to world rotation. */
  readonly orientation = new Quaternion();
  /** Angular velocity in aero axes: x = p (roll), y = q (pitch), z = r (yaw), rad/s. */
  readonly rates = new Vector3();

  readonly throttle = new ThrottleLever();
  readonly engines: Engine[];
  readonly gear: LandingGear;
  readonly flaps: Flaps;
  readonly airbrake: Airbrake;
  readonly chute: DragChute;
  /** Electrical, hydraulic, start, avionics and warning systems, and the cockpit switches. */
  readonly sys: AircraftSystems;

  /** The air around it: wind, gusts, wet ground. Still in clear weather. */
  weather = new AirMass();
  /** Parked or taxiing with the wind from the side or behind: what is left of the airflow over nose and wings, 0 .. 1. */
  private flowShare = 1;

  fuel: number;
  /** What hangs under the wings: kg, and drag area in m². It acts at the CG. */
  stores = { mass: 0, cdA: 0 };
  /** Pitch trim, stabilator radians (negative = trailing edge up = nose up). */
  trim = 0;
  readonly stick = { pitch: 0, roll: 0, yaw: 0 };
  brake = 0;
  /** Surface positions, rad: stabilator (TE down +), roll (right +), rudder (nose right +). */
  readonly surface = { de: 0, da: 0, dr: 0 };

  // Air data (updated every step).
  readonly air: AirState = atmosphere(0);
  alpha = 0;
  beta = 0;
  alphaDot = 0;
  tas = 0;
  ias = 0;
  mach = 0;
  qbar = 0;
  /** Normal load factor along body up, g. */
  nz = 1;
  /** Height of the wheels' contact points above the ground (set by the ground model), m. */
  heightAboveGround = 1000;
  weightOnWheels = false;
  limiterActive = false;

  /** Set when the flight ends (crash). */
  crashed: string | null = null;
  /** True while frozen in place (not used by the flight model itself). */
  held = false;

  readonly aero: AeroOutput = emptyAero();
  private readonly aeroIn: AeroInput = {
    alpha: 0, beta: 0, alphaDot: 0, mach: 0, qbar: 0, V: 0, p: 0, q: 0, r: 0,
    de: 0, da: 0, dr: 0, flaps: 0, gear: 1, airbrake: 0, heightAboveGround: 100,
  };
  private readonly fWorld = new Vector3();
  private readonly mBody = new Vector3();
  private readonly tmp = new Vector3();
  private readonly tmp2 = new Vector3();
  private readonly qInv = new Quaternion();
  private readonly dq = new Quaternion();
  private prevAlpha = 0;
  /** Specific force from the last step, world frame (for nz). */
  readonly specificForce = new Vector3();

  constructor(readonly data: AircraftData) {
    const s = data.systems;
    this.engines = Array.from({ length: data.engine.count }, () => new Engine(data));
    this.gear = new LandingGear(s.gearTransitTime);
    this.flaps = new Flaps(s.flapsTransitTime, data.aero.flaps.maxSpeedIas_kt * KT);
    this.airbrake = new Airbrake(s.airbrakeTransitTime, s.airbrakeBlowbackIas_kt * KT);
    this.chute = new DragChute(s.chuteDeployTime, s.chuteSeparationIas_kt * KT);
    this.fuel = data.mass.startFuel;
    this.sys = new AircraftSystems(this);
  }

  get mass(): number {
    return this.data.mass.operatingEmpty + this.fuel + this.stores.mass;
  }

  /** Inertia (roll, pitch, yaw), kg m², scaled with mass. */
  inertia(out = new Vector3()): Vector3 {
    const [ix, iy, iz] = this.data.mass.inertia;
    const k = this.mass / NORMAL_MASS;
    return out.set(ix * k, iy * k, iz * k);
  }

  /** Body direction (three.js body frame) to world. */
  bodyToWorld(v: Vector3, out = new Vector3()): Vector3 {
    return out.copy(v).applyQuaternion(this.orientation);
  }

  // -------------------------------------------------------------------------
  // Controls.

  applyControls(dt: number, c: ControlFrame): void {
    this.stick.pitch = clamp(c.pitch, -1, 1);
    this.stick.roll = clamp(c.roll, -1, 1);
    this.stick.yaw = clamp(c.yaw, -1, 1);
    this.brake = clamp(c.brake, 0, 1);
    const sw = this.sys.sw;
    if (c.idleLatch) sw.step('throttleStop', 1);
    // At STOP the idle latch holds the lever until it is lifted.
    if (this.sys.throttleLatched) {
      if (c.throttleAxis !== null) this.throttle.setAxis(c.throttleAxis);
      if (c.throttleUp > 0) this.throttle.increase(dt * c.throttleUp, c.throttleUpFresh);
      else if (c.throttleDown > 0) this.throttle.decrease(dt * c.throttleDown, c.throttleDownFresh);
    }
    const ctl = this.data.controls;
    const [lo, hi] = ctl.trimRange_deg;
    // Trim runs slower at high dynamic pressure, in step with the stick gearing.
    const rate = ctl.trimRate_degps * DEG * Math.max(0.15, this.pitchGearing());
    this.trim = clamp(this.trim - c.trim * rate * dt, lo * DEG, hi * DEG);
    if (c.gear) sw.step('gearLever', 1);
    if (c.flaps) {
      this.flaps.cycle();
      const s = this.flaps.selected;
      sw.onMove(s === 'up' ? 'flapsUp' : s === 'takeoff' ? 'flapsTo' : 'flapsLdg', s === 'up');
    }
    if (c.airbrake) sw.step('airbrake', 1);
    if (c.chute) sw.tap('chute');
    if (c.canopy) sw.set('canopy', sw.get('canopy') === 2 ? 0 : 2);
    if (c.lights) sw.set('landLights', (sw.get('landLights') + 1) % 3);
    if (c.navLights) sw.set('navLights', sw.on('navLights') ? 0 : 1);
  }

  /** Stick-to-stabilator gearing 0..1 (stands in for the ARU): falls with q, compensated for Mach. */
  pitchGearing(): number {
    const ctl = this.data.controls;
    const a = this.data.aero;
    const g = 1 / (1 + this.qbar / ctl.pitchGearingQ);
    const machComp = (lerp1(a.machTable, a.cmAlpha, this.mach) / a.cmAlpha[0]) * (a.cmDeltaE[0] / lerp1(a.machTable, a.cmDeltaE, this.mach));
    return clamp(Math.max(ctl.pitchGearingMin, g) * machComp, 0, 1);
  }

  /**
   * Flight control laws: stick through the gearing, pitch/yaw/roll dampers,
   * and an AOA / g limiter that pushes the stick forward near the limits.
   * Returns surface commands (before actuator rate limits).
   */
  private controlLaws(): { de: number; da: number; dr: number } {
    const ctl = this.data.controls;
    const up = ctl.stabilatorUp_deg * DEG;
    const down = ctl.stabilatorDown_deg * DEG;
    const p = this.rates.x;
    const q = this.rates.y;
    const r = this.rates.z;
    const gp = this.pitchGearing();

    // Limiter: predicted AOA and load factor ~0.15 s ahead.
    let s = this.stick.pitch;
    const aPred = (this.alpha + this.alphaDot * 0.25) / DEG;
    const aLim = ctl.aoaLimit_deg;
    const nPred = this.nz + (q * this.tas * 0.15 * 0.6) / G0; // rough: pitch rate feeds load factor
    this.limiterActive = false;
    const afcs = this.sys.afcs;
    if (!this.weightOnWheels && afcs.cocActive) {
      if (aPred > aLim) {
        s = Math.min(s, 1) - 0.12 * (aPred - aLim);
        this.limiterActive = true;
      }
      if (nPred > ctl.gLimit) {
        s = Math.min(s, s - 0.25 * (nPred - ctl.gLimit));
        this.limiterActive = true;
      }
      if (nPred < ctl.gLimitNeg) {
        s = Math.max(s, s + 0.25 * (ctl.gLimitNeg - nPred));
        this.limiterActive = true;
      }
    }
    s = clamp(s, -1.5, 1);
    const stickDe = -(s > 0 ? s * up : s * down) * gp;
    const dampers = afcs.damperActive;
    const damp = this.tas > 30 && dampers ? ctl.pitchDamper * q * Math.min(1, gp * 2.5) : 0;
    const de = clamp(this.trim + stickDe + damp, -up, down);

    const qbar = this.qbar;
    const gr = 1 / (1 + qbar / ctl.rollGearingQ);
    const daMax = ctl.aileronMax_deg * DEG;
    const da = clamp(this.stick.roll * daMax * gr - (this.tas > 30 && dampers ? ctl.rollDamper * p : 0), -daMax, daMax);

    const gy = 1 / (1 + qbar / ctl.yawGearingQ);
    const drMax = ctl.rudderMax_deg * DEG;
    // Yaw damper on body yaw rate, washed out by the steady-turn rate so it does not fight turns.
    const turn = this.tas > 30 ? (G0 * Math.sin(this.bank()) * Math.cos(this.pitch())) / this.tas : 0;
    const yd = this.tas > 30 && !this.weightOnWheels && dampers ? ctl.yawDamper * (r - turn) * gy : 0;
    const dr = clamp(this.stick.yaw * drMax * gy - yd, -drMax, drMax);
    return { de, da, dr };
  }

  /** Bank angle, rad, right wing down positive. */
  bank(): number {
    // Body right axis in world; bank from its vertical component.
    const rightY = this.tmp2.set(1, 0, 0).applyQuaternion(this.orientation).y;
    const upY = this.tmp2.set(0, 1, 0).applyQuaternion(this.orientation).y;
    return Math.atan2(-rightY, upY);
  }

  /** Pitch attitude, rad, nose up positive. */
  pitch(): number {
    const fwd = this.tmp.set(0, 0, -1).applyQuaternion(this.orientation);
    return Math.asin(clamp(fwd.y, -1, 1));
  }

  /** Heading, rad, 0 = north, clockwise. */
  heading(): number {
    const fwd = this.tmp.set(0, 0, -1).applyQuaternion(this.orientation);
    return Math.atan2(fwd.x, -fwd.z);
  }

  // -------------------------------------------------------------------------
  // Air data.

  /** Velocity through the air, world frame. Without wind the same as over the ground. */
  airVelocity(out: Vector3): Vector3 {
    out.copy(this.velocity);
    return this.weather.still ? out : out.sub(this.weather.velocity);
  }

  updateAirData(dt: number): void {
    atmosphere(this.position.y, this.air);
    // Air-relative velocity in body axes.
    this.qInv.copy(this.orientation).invert();
    const vb = this.airVelocity(this.tmp).applyQuaternion(this.qInv);
    const u = -vb.z;
    const v = vb.x;
    const w = -vb.y;
    const V = vb.length();
    this.tas = V;
    this.mach = V / this.air.speedOfSound;
    this.qbar = 0.5 * this.air.density * V * V;
    this.ias = casFromTas(V, this.air);
    if (V > 3) {
      this.alpha = Math.atan2(w, u);
      this.beta = Math.asin(clamp(v / V, -1, 1));
    } else {
      this.alpha = 0;
      this.beta = 0;
    }
    if (!this.weather.still) this.groundWind(u, V);
    const ad = dt > 0 ? (this.alpha - this.prevAlpha) / dt : 0;
    this.alphaDot += (clamp(ad, -3, 3) - this.alphaDot) * Math.min(1, dt / 0.05);
    this.prevAlpha = this.alpha;
  }

  /**
   * On the ground the wind may come from the side or behind, where neither the coefficients nor the pitot tube
   * are meant to work: beyond the angles in the data both fade out, and the angles stay small.
   */
  private groundWind(u: number, V: number): void {
    this.flowShare = 1;
    if (!this.weightOnWheels || V < 1e-3) return;
    const [full, none] = AIR.groundAngle_deg;
    const x = clamp((Math.cos(none * DEG) - u / V) / (Math.cos(none * DEG) - Math.cos(full * DEG)), 0, 1);
    this.flowShare = x * x * (3 - 2 * x);
    this.ias *= this.flowShare;
    if (this.flowShare < 1) {
      this.alpha = clamp(this.alpha, -full * DEG, full * DEG) * this.flowShare;
      this.beta = clamp(this.beta, -full * DEG, full * DEG);
    }
  }

  // -------------------------------------------------------------------------
  // Step.

  step(dt: number, c: ControlFrame, ground: GroundModel | null): void {
    if (this.crashed) return;
    this.applyControls(dt, c);
    this.updateAirData(dt);

    // Systems: power, engines, hydraulics, gear and flaps, avionics, warnings.
    this.sys.step(dt);
    if (this.held) return;

    // Flight controls with actuator rate limits.
    const cmd = this.controlLaws();
    // Surfaces move only with hydraulic pressure.
    const rl = this.data.controls.surfaceRate_degps * DEG * dt * this.sys.hyd.surfaceFactor;
    this.surface.de = approach(this.surface.de, cmd.de, rl);
    this.surface.da = approach(this.surface.da, cmd.da, rl);
    this.surface.dr = approach(this.surface.dr, cmd.dr, rl);

    // Aerodynamics.
    const ai = this.aeroIn;
    ai.alpha = this.alpha;
    ai.beta = this.beta;
    ai.alphaDot = this.alphaDot;
    ai.mach = this.mach;
    ai.qbar = this.qbar;
    ai.V = this.tas;
    ai.p = this.rates.x;
    ai.q = this.rates.y;
    ai.r = this.rates.z;
    ai.de = this.surface.de;
    ai.da = this.surface.da;
    ai.dr = this.surface.dr;
    ai.flaps = this.flaps.position;
    ai.gear = this.gear.position;
    ai.airbrake = this.airbrake.position;
    ai.heightAboveGround = this.heightAboveGround + 1.2; // wing above the wheels
    const A = computeAero(this.data, ai, this.aero);
    if (this.flowShare < 1) for (const k of ['X', 'Y', 'Z', 'L', 'M', 'N'] as const) A[k] *= this.flowShare;

    // Body-frame force (three.js axes) from aero axes, plus thrust along the nose.
    const fb = this.tmp.set(A.Y, -A.Z, -(A.X + this.thrust));
    const fw = this.fWorld.copy(fb).applyQuaternion(this.orientation);
    const m = this.mB(A);

    // Brake chute: drag along the air velocity, applied behind the tail.
    if (this.chute.inflation > 0 && this.tas > 1) {
      const drag = this.qbar * this.data.aero.chuteCdA * this.chute.inflation;
      const dir = this.airVelocity(this.tmp2).normalize();
      fw.addScaledVector(dir, -drag);
      // Moment of that force about the CG (attachment 8.5 m aft, 0.3 m up).
      this.addWorldForceMoment(this.tmp2.copy(dir).multiplyScalar(-drag), 0, 0.3, 8.5, m);
    }

    // A lost canopy adds drag.
    if (this.sys.canopy.lost && this.tas > 1) {
      fw.addScaledVector(this.airVelocity(this.tmp2).normalize(), -this.qbar * this.data.geometry.wingArea * this.data.canopy.lostDeltaCd);
    }

    if (this.stores.cdA > 0 && this.tas > 1) fw.addScaledVector(this.airVelocity(this.tmp2).normalize(), -this.qbar * this.stores.cdA);

    if (ground) ground.apply(this, dt, fw, m);

    // Specific force (everything except gravity) for the load factor.
    const mass = this.mass;
    this.specificForce.copy(fw).divideScalar(mass);
    const upW = this.tmp2.set(0, 1, 0).applyQuaternion(this.orientation);
    this.nz = this.specificForce.dot(upW) / G0;

    // Translation (semi-implicit Euler).
    fw.y -= mass * G0;
    this.velocity.addScaledVector(fw, dt / mass);
    this.position.addScaledVector(this.velocity, dt);

    // Rotation: Euler's equations in aero axes, diagonal inertia.
    const I = this.inertia(this.tmp);
    const w = this.rates;
    const ix = I.x;
    const iy = I.y;
    const iz = I.z;
    const pd = (m.x - (iz - iy) * w.y * w.z) / ix;
    const qd = (m.y - (ix - iz) * w.z * w.x) / iy;
    const rd = (m.z - (iy - ix) * w.x * w.y) / iz;
    w.x += pd * dt;
    w.y += qd * dt;
    w.z += rd * dt;
    // Quaternion update with the body rate in three.js axes: (q, −r, −p).
    const bx = w.y;
    const by = -w.z;
    const bz = -w.x;
    const ang = Math.hypot(bx, by, bz) * dt;
    if (ang > 1e-12) {
      const s = Math.sin(ang / 2) / (ang / dt);
      this.dq.set(bx * s, by * s, bz * s, Math.cos(ang / 2));
      this.orientation.multiply(this.dq).normalize();
    }
  }

  /** Aero moments in aero axes into the reusable moment vector. */
  private mB(A: AeroOutput): Vector3 {
    return this.mBody.set(A.L, A.M, A.N);
  }

  /**
   * Adds the moment of a world-frame force applied at body point (x, y, z)
   * (three.js body frame) to `m` (aero axes).
   */
  addWorldForceMoment(fWorld: Vector3, x: number, y: number, z: number, m: Vector3): void {
    this.qInv.copy(this.orientation).invert();
    const f = fWorld.applyQuaternion(this.qInv); // body frame (three)
    // r × f in three body axes, then to aero axes: (L, M, N) = (−mz, mx, −my).
    const mx = y * f.z - z * f.y;
    const my = z * f.x - x * f.z;
    const mz = x * f.y - y * f.x;
    m.x += -mz;
    m.y += mx;
    m.z += -my;
  }

  /** Total current thrust, N. */
  get thrust(): number {
    return this.engines.reduce((s, e) => s + e.thrust, 0);
  }
}
