import type { AircraftData } from '../data/aircraft';
import { lerp1, clamp } from './table';
import { DEG } from './units';

/**
 * Aerodynamic coefficients and forces. Aircraft axes (aero convention):
 * X forward, Y right, Z down; moments L (roll, right wing down +),
 * M (pitch, nose up +), N (yaw, nose right +). Controls: de stabilator
 * (trailing edge down +, i.e. nose down), da roll (right +), dr rudder
 * (nose right +), all in radians.
 */
export interface AeroInput {
  alpha: number; // rad
  beta: number; // rad
  alphaDot: number; // rad/s
  mach: number;
  qbar: number; // Pa
  V: number; // m/s, true airspeed
  p: number;
  q: number;
  r: number; // rad/s
  de: number;
  da: number;
  dr: number;
  flaps: number; // 0..1 (0.6 take-off, 1 landing)
  gear: number; // 0..1
  airbrake: number; // 0..1
  heightAboveGround: number; // m, wing height for ground effect
}

export interface AeroOutput {
  X: number;
  Y: number;
  Z: number;
  L: number;
  M: number;
  N: number;
  CL: number;
  CD: number;
  Cm: number;
}

export function emptyAero(): AeroOutput {
  return { X: 0, Y: 0, Z: 0, L: 0, M: 0, N: 0, CL: 0, CD: 0, Cm: 0 };
}

/** Flap lift increment: linear to the take-off value at 0.6, then to the landing value at 1. */
function flapFrac(pos: number, to: number, ldg: number): number {
  return pos <= 0.6 ? (to * pos) / 0.6 : to + ((ldg - to) * (pos - 0.6)) / 0.4;
}

export function liftCoefficient(a: AircraftData['aero'], alpha: number, mach: number, flaps: number): number {
  const ad = clamp(alpha / DEG, -20, 90);
  let cl = lerp1(a.alphaTable_deg, a.clTable, ad) * lerp1(a.machTable, a.clMachFactor, mach);
  // Flap lift fades out post-stall.
  const fade = clamp((35 - ad) / 15, 0, 1);
  cl += flapFrac(flaps, a.flaps.takeoffDeltaCl, a.flaps.landingDeltaCl) * fade;
  return cl;
}

export function computeAero(d: AircraftData, i: AeroInput, out: AeroOutput = emptyAero()): AeroOutput {
  const a = d.aero;
  const S = d.geometry.wingArea;
  const b = d.geometry.span;
  const c = d.geometry.meanChord;
  const M = i.mach;
  const V = Math.max(i.V, 1);
  const alpha = i.alpha;

  // Ground effect (wing within about one span of the ground).
  const hb = Math.max(i.heightAboveGround, 0.1) / a.groundEffectSpan;
  const geLift = 1 + 0.1 * Math.exp(-4 * hb);
  const x = 16 * hb;
  const geInduced = hb < 1.5 ? (x * x) / (1 + x * x) : 1;

  // Lift (wind axes).
  const CL = liftCoefficient(a, alpha, M, i.flaps) * geLift;

  // Drag: polar at low AOA, blending to separated flow at high AOA.
  const cd0 =
    lerp1(a.machTable, a.cd0, M) +
    flapFrac(i.flaps, a.flaps.takeoffDeltaCd, a.flaps.landingDeltaCd) +
    a.gearDeltaCd * i.gear +
    a.airbrakeDeltaCd * i.airbrake;
  const cdi = lerp1(a.machTable, a.inducedK, M) * CL * CL * geInduced;
  const s = Math.sin(alpha);
  const cdSep = a.cdHighAlpha * s * s;
  const ad = Math.abs(alpha) / DEG;
  const w = clamp((ad - a.alphaPolarLimit_deg) / 15, 0, 1);
  const CD = cd0 + cdi + w * Math.max(0, cdSep - cdi);

  // Side force.
  const CY = a.cyBeta * i.beta + a.cyDeltaR * i.dr;

  // Pitching moment.
  const qh = (i.q * c) / (2 * V);
  const adh = (i.alphaDot * c) / (2 * V);
  const hiStart = a.cmAlphaHighStart_deg * DEG;
  let Cm =
    a.cm0 +
    lerp1(a.machTable, a.cmAlpha, M) * alpha +
    lerp1(a.machTable, a.cmDeltaE, M) * i.de +
    a.cmQ * qh +
    a.cmAlphaDot * adh +
    a.flaps.deltaCm * i.flaps +
    a.airbrakeDeltaCm * i.airbrake;
  if (alpha > hiStart) Cm += a.cmAlphaHigh * (alpha - hiStart);
  if (alpha < -hiStart) Cm += a.cmAlphaHigh * (alpha + hiStart);

  // Lateral-directional moments.
  const ph = (i.p * b) / (2 * V);
  const rh = (i.r * b) / (2 * V);
  const [f0, f1] = a.highAlphaRollFade_deg;
  const rollEff = 1 - 0.7 * clamp((ad - f0) / (f1 - f0), 0, 1);
  const Cl =
    a.clBeta * i.beta +
    a.clDeltaA * lerp1(a.machTable, a.clDeltaAMach, M) * rollEff * i.da +
    a.clDeltaR * i.dr +
    a.clP * ph +
    a.clR * rh;
  const Cn =
    lerp1(a.machTable, a.cnBeta, M) * i.beta + a.cnDeltaR * i.dr + a.cnDeltaA * i.da + a.cnP * ph + a.cnR * rh;

  // Wind to body axes (small-sideslip form).
  const ca = Math.cos(alpha);
  const sa = s;
  const qS = i.qbar * S;
  out.X = qS * (CL * sa - CD * ca);
  out.Z = qS * (-CL * ca - CD * sa);
  out.Y = qS * CY;
  out.L = qS * b * Cl;
  out.M = qS * c * Cm;
  out.N = qS * b * Cn;
  out.CL = CL;
  out.CD = CD;
  out.Cm = Cm;
  return out;
}
