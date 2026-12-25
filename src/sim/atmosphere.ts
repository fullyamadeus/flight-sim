import { G0 } from './units';

/**
 * ISA standard atmosphere (source: ISO 2533:1975 / ICAO Doc 7488), valid to
 * 20 km: troposphere lapse 6.5 K/km to 11 km, isothermal above.
 */
export const ISA = {
  T0: 288.15, // K
  p0: 101325, // Pa
  rho0: 1.225, // kg/m³
  a0: 340.294, // m/s
  L: 0.0065, // K/m
  R: 287.05287, // J/(kg K)
  gamma: 1.4,
  tropopause: 11000, // m
} as const;

export interface AirState {
  temperature: number; // K
  pressure: number; // Pa
  density: number; // kg/m³
  speedOfSound: number; // m/s
}

const EXP = G0 / (ISA.R * ISA.L); // ≈ 5.2559
const T11 = ISA.T0 - ISA.L * ISA.tropopause;
const P11 = ISA.p0 * Math.pow(T11 / ISA.T0, EXP);

export function atmosphere(h: number, out: AirState = { temperature: 0, pressure: 0, density: 0, speedOfSound: 0 }): AirState {
  const alt = Math.max(-500, Math.min(h, 20000));
  let T: number;
  let p: number;
  if (alt <= ISA.tropopause) {
    T = ISA.T0 - ISA.L * alt;
    p = ISA.p0 * Math.pow(T / ISA.T0, EXP);
  } else {
    T = T11;
    p = P11 * Math.exp((-G0 * (alt - ISA.tropopause)) / (ISA.R * T11));
  }
  out.temperature = T;
  out.pressure = p;
  out.density = p / (ISA.R * T);
  out.speedOfSound = Math.sqrt(ISA.gamma * ISA.R * T);
  return out;
}

/** Calibrated airspeed (≈ indicated, no instrument error) from true airspeed. */
export function casFromTas(tas: number, air: AirState): number {
  const M = tas / air.speedOfSound;
  let qc: number; // impact pressure
  if (M < 1) {
    qc = air.pressure * (Math.pow(1 + 0.2 * M * M, 3.5) - 1);
  } else {
    // Rayleigh pitot formula behind the normal shock.
    qc = air.pressure * (166.92158 * Math.pow(M, 7) / Math.pow(7 * M * M - 1, 2.5) - 1);
  }
  const x = qc / ISA.p0 + 1;
  const cas = ISA.a0 * Math.sqrt(5 * (Math.pow(x, 2 / 7) - 1));
  if (cas <= ISA.a0) return cas;
  // Supersonic CAS: solve the Rayleigh formula at sea level by fixed-point iteration.
  let v = cas;
  for (let i = 0; i < 20; i++) {
    const m = v / ISA.a0;
    v = ISA.a0 * Math.pow((x / 166.92158) * Math.pow(7 * m * m - 1, 2.5), 1 / 7);
  }
  return v;
}

/** Inverse of casFromTas (subsonic, sufficient for spawning and tests). */
export function tasFromCas(cas: number, air: AirState): number {
  const qc = ISA.p0 * (Math.pow(1 + 0.2 * (cas / ISA.a0) ** 2, 3.5) - 1);
  const M = Math.sqrt(5 * (Math.pow(qc / air.pressure + 1, 2 / 7) - 1));
  return M * air.speedOfSound;
}
