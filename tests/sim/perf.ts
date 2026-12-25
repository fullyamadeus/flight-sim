/** Point-performance helpers built on the simulator's own aero and engine code. */
import { Vector3 } from 'three';
import { MIG29A } from '../../src/data/aircraft';
import { Aircraft } from '../../src/sim/Aircraft';
import { computeAero, emptyAero, liftCoefficient } from '../../src/sim/aero';
import { atmosphere, casFromTas } from '../../src/sim/atmosphere';
import { Engine } from '../../src/sim/Engine';
import { trimLevel } from '../../src/sim/trim';
import { DEG, G0, KT } from '../../src/sim/units';

export const D = MIG29A;
export const NORMAL_TOW = 15240; // kg, AW normal take-off weight

export function makeAircraft(alt: number, mass = NORMAL_TOW, opts: { gear?: boolean; flaps?: 'up' | 'takeoff' | 'landing' } = {}): Aircraft {
  const a = new Aircraft(D);
  a.fuel = mass - D.mass.operatingEmpty;
  a.position.set(0, alt, 0);
  a.gear.setDown(opts.gear ?? false);
  a.flaps.setImmediate(opts.flaps ?? 'up');
  a.heightAboveGround = 5000;
  return a;
}

/** Total thrust of both engines at full afterburner (ab) or MIL. */
export function thrustAvail(alt: number, mach: number, ab: boolean): number {
  const e = new Engine(D.engine);
  e.settle(1, ab, 1);
  e.computeThrust(mach, alt);
  return e.thrust * D.engine.count;
}

/** Drag at load factor n in level flight conditions (alpha solved for lift = n W, trimmed). */
export function dragAt(alt: number, tas: number, mass: number, n: number, flaps = 0, gear = 0): { drag: number; alpha: number; ok: boolean } {
  const air = atmosphere(alt);
  const qbar = 0.5 * air.density * tas * tas;
  const mach = tas / air.speedOfSound;
  const W = mass * G0 * n;
  const o = emptyAero();
  const inp = { alpha: 0, beta: 0, alphaDot: 0, mach, qbar, V: tas, p: 0, q: 0, r: 0, de: 0, da: 0, dr: 0, flaps, gear, airbrake: 0, heightAboveGround: 5000 };
  let lo = -0.1;
  let hi = D.controls.aoaLimit_deg * DEG;
  inp.alpha = hi;
  computeAero(D, inp, o);
  if (-o.Z < W) return { drag: Infinity, alpha: hi, ok: false };
  for (let i = 0; i < 50; i++) {
    inp.alpha = (lo + hi) / 2;
    computeAero(D, inp, o);
    if (-o.Z < W) lo = inp.alpha;
    else hi = inp.alpha;
  }
  // Wind-axis drag; the engines must supply drag / cos(alpha) along the body axis.
  const drag = qbar * D.geometry.wingArea * o.CD;
  return { drag: drag / Math.cos(inp.alpha), alpha: inp.alpha, ok: true };
}

export function maxLevelSpeed(alt: number, mass = NORMAL_TOW - 1500): { tas: number; mach: number; cas: number } {
  const air = atmosphere(alt);
  let best = 0;
  for (let tas = 150; tas < 900; tas += 1) {
    const { drag, ok } = dragAt(alt, tas, mass, 1);
    if (ok && thrustAvail(alt, tas / air.speedOfSound, true) >= drag) best = tas;
  }
  return { tas: best, mach: best / air.speedOfSound, cas: casFromTas(best, air) };
}

/** Max rate of climb (specific excess power at 1 g), m/s, full afterburner. */
export function maxClimb(alt: number, mass: number): { rate: number; tas: number } {
  const air = atmosphere(alt);
  let best = { rate: 0, tas: 0 };
  for (let tas = 100; tas < 600; tas += 2) {
    const { drag, ok } = dragAt(alt, tas, mass, 1);
    if (!ok) continue;
    const ps = ((thrustAvail(alt, tas / air.speedOfSound, true) - drag) * tas) / (mass * G0);
    if (ps > best.rate) best = { rate: ps, tas };
  }
  return best;
}

/** Best sustained turn rate (deg/s) at full afterburner, n <= g limit. */
export function sustainedTurn(alt: number, mass: number): { rate: number; tas: number; n: number } {
  const air = atmosphere(alt);
  let best = { rate: 0, tas: 0, n: 0 };
  for (let tas = 120; tas < 400; tas += 2) {
    const T = thrustAvail(alt, tas / air.speedOfSound, true);
    let lo = 1;
    let hi = D.controls.gLimit;
    if (dragAt(alt, tas, mass, hi).drag <= T) lo = hi;
    else
      for (let i = 0; i < 30; i++) {
        const mid = (lo + hi) / 2;
        const r = dragAt(alt, tas, mass, mid);
        if (r.ok && r.drag <= T) lo = mid;
        else hi = mid;
      }
    const rate = (G0 * Math.sqrt(lo * lo - 1)) / tas / DEG;
    if (rate > best.rate) best = { rate, tas, n: lo };
  }
  return best;
}

/** 1 g stall IAS at the AOA limit. */
export function stallIas(alt: number, mass: number, flaps = 0): number {
  const air = atmosphere(alt);
  const cl = liftCoefficient(D.aero, D.controls.aoaLimit_deg * DEG, 0.2, flaps);
  const tas = Math.sqrt((2 * mass * G0) / (air.density * D.geometry.wingArea * cl));
  return casFromTas(tas, air);
}

/** AOA needed for 1 g at an IAS near the ground (ground effect, thrust ignored). */
export function aoaFor(ias: number, mass: number, flaps: number, gear: number, height: number): number {
  const air = atmosphere(100);
  const tas = ias; // near sea level
  const qbar = 0.5 * air.density * tas * tas;
  const o = emptyAero();
  const inp = { alpha: 0, beta: 0, alphaDot: 0, mach: tas / air.speedOfSound, qbar, V: tas, p: 0, q: 0, r: 0, de: 0, da: 0, dr: 0, flaps, gear, airbrake: 0, heightAboveGround: height };
  let lo = 0;
  let hi = 0.6;
  for (let i = 0; i < 50; i++) {
    inp.alpha = (lo + hi) / 2;
    computeAero(D, inp, o);
    if (-o.Z < mass * G0 * Math.cos(inp.alpha)) lo = inp.alpha;
    else hi = inp.alpha;
  }
  return inp.alpha / DEG;
}

export { trimLevel, KT, DEG, G0, Vector3 };
