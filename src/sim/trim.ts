import { Quaternion, Vector3 } from 'three';
import type { Aircraft } from './Aircraft';
import { computeAero, emptyAero, AeroInput } from './aero';
import { atmosphere } from './atmosphere';
import { G0 } from './units';
import { lerp1 } from './table';

export interface TrimResult {
  ok: boolean;
  alpha: number; // rad
  de: number; // rad
  thrust: number; // N required
  lever: number; // dry lever 0..1, or 1 with afterburner
  afterburner: boolean;
  abLever: number;
}

/**
 * Wings-level, unaccelerated level flight at the aircraft's current position,
 * heading, configuration and mass, at true airspeed `tas`. Sets attitude,
 * velocity, trim, throttle and engines so the aircraft starts trimmed with the
 * stick centred.
 */
export function trimLevel(ac: Aircraft, tas: number): TrimResult {
  const d = ac.data;
  const air = atmosphere(ac.position.y);
  const qbar = 0.5 * air.density * tas * tas;
  const mach = tas / air.speedOfSound;
  const W = ac.mass * G0;
  const out = emptyAero();
  const inp: AeroInput = {
    alpha: 0, beta: 0, alphaDot: 0, mach, qbar, V: tas, p: 0, q: 0, r: 0,
    de: 0, da: 0, dr: 0, flaps: ac.flaps.position, gear: ac.gear.position, airbrake: ac.airbrake.position,
    heightAboveGround: ac.heightAboveGround + 1.2,
  };
  const cmDe = lerp1(d.aero.machTable, d.aero.cmDeltaE, mach);
  const solveDe = (alpha: number): number => {
    inp.alpha = alpha;
    inp.de = 0;
    computeAero(d, inp, out);
    return -out.Cm / cmDe;
  };
  // Level flight with pitch = α: forward balance gives T = −X − Z tan α; substituting into the
  // vertical balance (X + T) sin α − Z cos α = W leaves −Z / cos α = W, i.e. Z = −W cos α.
  const resid = (alpha: number): number => {
    inp.de = solveDe(alpha);
    computeAero(d, inp, out);
    return out.Z + W * Math.cos(alpha);
  };
  let a0 = 0;
  let a1 = 0.1;
  let r0 = resid(a0);
  let r1 = resid(a1);
  for (let i = 0; i < 40 && Math.abs(r1) > 1e-3 * W; i++) {
    const a2 = a1 - (r1 * (a1 - a0)) / (r1 - r0 || 1e-9);
    a0 = a1;
    r0 = r1;
    a1 = Math.max(-0.3, Math.min(0.6, a2));
    r1 = resid(a1);
  }
  const alpha = a1;
  const de = solveDe(alpha);
  inp.de = de;
  computeAero(d, inp, out);
  const thrust = -out.X - out.Z * Math.tan(alpha);

  // Attitude: pitch = alpha (level flight), wings level, current heading.
  const hdg = ac.heading();
  const yaw = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -hdg);
  const pitch = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), alpha);
  ac.orientation.copy(yaw).multiply(pitch);
  ac.velocity.set(Math.sin(hdg), 0, -Math.cos(hdg)).multiplyScalar(tas);
  if (!ac.weather.still) ac.velocity.add(ac.weather.velocity); // the same airspeed; the wind carries the aircraft along
  ac.rates.set(0, 0, 0);
  ac.trim = de;
  ac.surface.de = de;
  ac.surface.da = 0;
  ac.surface.dr = 0;

  // Throttle: bisection on the dry lever, then afterburner if needed.
  const per = thrust / ac.engines.length;
  const e = ac.engines[0];
  const thrustAt = (lever: number, ab: boolean, abLever = 0): number => {
    e.settle(lever, ab, abLever);
    e.computeThrust(mach, ac.position.y);
    return e.thrust;
  };
  let lever = 1;
  let afterburner = false;
  let abLever = 0;
  if (per <= thrustAt(1, false)) {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (thrustAt(mid, false) < per) lo = mid;
      else hi = mid;
    }
    lever = (lo + hi) / 2;
  } else {
    afterburner = true;
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (thrustAt(1, true, mid) < per) lo = mid;
      else hi = mid;
    }
    abLever = (lo + hi) / 2;
  }
  ac.throttle.set(lever, afterburner, abLever);
  for (const en of ac.engines) en.settle(lever, afterburner, abLever);
  // No steady solution if the thrust needed falls between MIL and minimum afterburner.
  const gap = afterburner && thrustAt(1, true, 0) > per * 1.02;
  const ok = Math.abs(r1) < 1e-2 * W && thrustAt(1, true, 1) >= per && de > -0.6 && de < 0.3 && !gap;
  for (const en of ac.engines) {
    en.settle(lever, afterburner, abLever);
    en.computeThrust(mach, ac.position.y);
  }
  ac.updateAirData(0);
  return { ok, alpha, de, thrust, lever, afterburner, abLever };
}
