// What the MiG-29A sounds like in a given state. Pure functions, no Web Audio: this is the part to unit-test.
// All tuning numbers in this file are ESTIMATED (set by ear and spectrum, not from a source).

export interface EngineSound {
  /** Compressor speed, 0..1 of maximum (idle is about 0.70). Also valid while cranking and running down. */
  n: number;
  /** Combustion present. */
  lit: boolean;
  /** Afterburner, 0 = off, 0..1 from minimum to full. */
  ab: number;
}
export interface SoundState {
  /** Camera in the cockpit. */
  interior: boolean;
  /** Outside camera: distance to the aircraft in m, and where it stands: 1 = ahead of the nose, -1 = behind the tail. */
  camDist: number; camFront: number;
  left: EngineSound; right: EngineSound;
  /** GTDE-117 speed 0..1. */
  gtde: number;
  groundPower: boolean;
  /** Avionics bus powered. */
  powered: boolean;
  /** Hydraulic pressure 0..1 of nominal; hydFlow 0..1 while flaps, slats, airbrake or big stabilator movements draw fluid. */
  hydraulic: number; hydFlow: number;
  /** Indicated airspeed m/s, angle of attack deg, load factor g, Mach. */
  ias: number; alpha: number; g: number; mach: number;
  /** Actual positions 0..1. */
  gear: number; airbrake: number; flaps: number; canopy: number; chute: number;
  gearMoving: boolean; canopyMoving: boolean;
  /** A main wheel is on the ground; ground speed m/s; brake 0..1. */
  onGround: boolean; groundSpeed: number; brake: number;
  pilotBreathing: boolean;
}
export type LoopId =
  | 'whineL' | 'whineR' | 'intakeL' | 'intakeR' | 'roarL' | 'roarR' | 'milL' | 'milR' | 'abL' | 'abR' | 'crackle' | 'far'
  | 'cabinL' | 'cabinR' | 'cabinWhineL' | 'cabinWhineR' | 'cabinAb' | 'gtde' | 'groundPower'
  | 'windOut' | 'windIn' | 'windOpen' | 'dragNoise' | 'buffet' | 'roll' | 'squeal'
  | 'gearTransit' | 'canopyMotor' | 'hydraulics' | 'avionics' | 'breathing';
export type Group = 'engines' | 'cockpit' | 'warnings' | 'voice';
/** side 'out' passes through the canopy filter when the camera is inside; 'in' is heard in the cockpit only. */
export interface LoopDef { file: string; side: 'in' | 'out'; group: Group; pan: number }
export const LOOPS: Record<LoopId, LoopDef> = {
  whineL: { file: 'eng-whine', side: 'out', group: 'engines', pan: -0.2 }, whineR: { file: 'eng-whine', side: 'out', group: 'engines', pan: 0.2 },
  intakeL: { file: 'eng-intake', side: 'out', group: 'engines', pan: -0.25 }, intakeR: { file: 'eng-intake', side: 'out', group: 'engines', pan: 0.25 },
  roarL: { file: 'eng-roar', side: 'out', group: 'engines', pan: -0.25 }, roarR: { file: 'eng-roar', side: 'out', group: 'engines', pan: 0.25 },
  milL: { file: 'eng-mil', side: 'out', group: 'engines', pan: -0.2 }, milR: { file: 'eng-mil', side: 'out', group: 'engines', pan: 0.2 },
  abL: { file: 'eng-ab', side: 'out', group: 'engines', pan: -0.2 }, abR: { file: 'eng-ab', side: 'out', group: 'engines', pan: 0.2 },
  crackle: { file: 'ab-crackle', side: 'out', group: 'engines', pan: 0 }, far: { file: 'eng-far', side: 'out', group: 'engines', pan: 0 },
  cabinL: { file: 'cabin-l', side: 'in', group: 'engines', pan: -0.35 }, cabinR: { file: 'cabin-r', side: 'in', group: 'engines', pan: 0.35 },
  cabinWhineL: { file: 'eng-whine', side: 'in', group: 'engines', pan: -0.4 }, cabinWhineR: { file: 'eng-whine', side: 'in', group: 'engines', pan: 0.4 },
  cabinAb: { file: 'eng-ab', side: 'in', group: 'engines', pan: 0 },
  gtde: { file: 'gtde', side: 'out', group: 'engines', pan: 0 }, groundPower: { file: 'ground-power', side: 'out', group: 'engines', pan: -0.5 },
  windOut: { file: 'wind', side: 'out', group: 'engines', pan: 0 }, windIn: { file: 'wind', side: 'in', group: 'cockpit', pan: 0 },
  windOpen: { file: 'wind', side: 'in', group: 'cockpit', pan: 0.1 }, dragNoise: { file: 'buffet', side: 'in', group: 'cockpit', pan: 0 },
  buffet: { file: 'buffet', side: 'in', group: 'cockpit', pan: 0 }, roll: { file: 'ground-roll', side: 'in', group: 'cockpit', pan: 0 },
  squeal: { file: 'brake-squeal', side: 'out', group: 'cockpit', pan: 0 },
  gearTransit: { file: 'gear-transit', side: 'in', group: 'cockpit', pan: 0 }, canopyMotor: { file: 'canopy-motor', side: 'in', group: 'cockpit', pan: 0 },
  hydraulics: { file: 'hydraulics', side: 'in', group: 'cockpit', pan: -0.1 }, avionics: { file: 'avionics', side: 'in', group: 'cockpit', pan: 0.15 },
  breathing: { file: 'breathing', side: 'in', group: 'cockpit', pan: 0 },
};
/** gain linear, rate = playback speed, cut = low-pass frequency in Hz. */
export interface LoopMix { gain: number; rate: number; cut: number }
export interface Mix { loops: Record<LoopId, LoopMix>; outGain: number; outCut: number }

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

export function mixFor(s: SoundState): Mix {
  const loops = {} as Record<LoopId, LoopMix>;
  const set = (id: LoopId, gain: number, rate = 1, cut = 20000) => { loops[id] = { gain: Math.max(0, gain), rate, cut }; };
  const inside = s.interior ? 1 : 0, q = (s.ias / 300) ** 2;
  // Inside, the outside world is heard from both ends at once.
  const front = s.interior ? 0.5 : (1 + clamp(s.camFront, -1, 1)) / 2, rear = 1 - front;
  let abAll = 0, power = 0;
  for (const side of ['L', 'R'] as const) {
    const e = side === 'L' ? s.left : s.right, n = clamp(e.n, 0, 1.05), lit = e.lit ? 1 : 0;
    const det = side === 'L' ? 1 : 1.004;                              // two engines are never exactly alike
    const p = clamp((n - 0.7) / 0.3) * lit, idle = smooth(0.2, 0.7, n) * lit;
    const ab = e.ab > 0 && lit ? 0.45 + 0.55 * clamp(e.ab) : 0;
    abAll += ab / 2; power += p / 2;
    set(`whine${side}`, 0.34 * smooth(0, 0.35, n) * (1 - 0.45 * p) * (0.35 + 0.65 * front), Math.max(0.06, 0.5 * n * det));
    set(`intake${side}`, 0.30 * smooth(0.15, 0.75, n) * (0.55 + 0.45 * p) * (0.15 + 0.85 * front), (0.45 + 0.55 * n) * det);
    set(`roar${side}`, (0.20 * idle + 0.55 * p ** 1.4) * (0.45 + 0.55 * rear), (0.72 + 0.28 * n) * det);
    set(`mil${side}`, 0.62 * p ** 2 * (0.25 + 0.75 * rear), (0.85 + 0.15 * n) * det);
    set(`ab${side}`, 0.85 * ab * (0.4 + 0.6 * rear), (0.9 + 0.12 * ab) * det);
    set(`cabin${side}`, inside * (0.15 * idle + 0.50 * p), (0.55 + 0.45 * n) * det, 900 + 2600 * p);
    set(`cabinWhine${side}`, inside * 0.15 * smooth(0, 0.35, n) * (1 - 0.5 * p), Math.max(0.06, 0.5 * n * det), 2600);
  }
  set('crackle', 0.75 * abAll * (0.2 + 0.8 * rear), 1);
  set('far', s.interior ? 0 : 0.7 * (0.2 + 0.8 * power) * clamp(power + abAll) * smooth(80, 500, s.camDist));
  set('cabinAb', inside * 0.55 * abAll, 0.8, 260);
  set('gtde', 0.55 * smooth(0.05, 0.6, s.gtde), 0.25 + 0.85 * s.gtde);
  set('groundPower', s.groundPower ? 0.30 : 0, 1);

  set('windOut', 0.8 * clamp(q, 0, 1.2), 0.8 + s.ias / 600);
  // Loudest close to Mach 1, where shocks sit on the canopy frame.
  set('windIn', inside * (0.75 * clamp(q, 0, 1.1) + 0.05 * smooth(20, 90, s.ias)) * (1 + 0.35 * Math.exp(-(((s.mach - 1) / 0.06) ** 2))), 0.8 + s.ias / 700, 500 + 11 * s.ias);
  set('windOpen', inside * clamp(s.canopy * 4) * 0.8 * clamp(s.ias / 45) ** 1.5, 0.7 + s.ias / 200, 1500);
  const qLow = clamp((s.ias / 120) ** 2, 0, 1.6);
  set('dragNoise', inside * 0.34 * qLow * clamp(0.7 * s.gear + 0.9 * s.airbrake + 0.35 * s.flaps + 0.6 * s.chute, 0, 1.3), 1.5, 420);
  set('buffet', inside * 0.9 * smooth(13, 24, Math.abs(s.alpha)) * clamp(s.ias / 90), 1, 300);
  const roll = s.onGround ? clamp(s.groundSpeed / 65) : 0;
  set('roll', (inside ? 1 : 0.35) * 0.8 * roll ** 0.7, 0.45 + s.groundSpeed / 75, 250 + 22 * s.groundSpeed);
  set('squeal', s.onGround ? 0.35 * s.brake * smooth(0.5, 2, s.groundSpeed) * (1 - smooth(8, 14, s.groundSpeed)) : 0, 0.8 + s.groundSpeed / 40);

  const body = inside ? 1 : 0.5;                                       // machinery is faint outside
  set('gearTransit', body * (s.gearMoving ? 0.75 : 0));
  set('canopyMotor', body * (s.canopyMoving ? 0.6 : 0));
  set('hydraulics', inside * (0.10 * s.hydraulic + 0.40 * s.hydFlow * s.hydraulic), 0.9 + 0.12 * s.hydraulic - 0.06 * s.hydFlow);
  set('avionics', inside * (s.powered ? 0.28 : 0));
  const strain = clamp((s.g - 2.5) / 4.5);
  set('breathing', inside && s.pilotBreathing ? 0.35 + 0.9 * strain : 0, 1 + 0.35 * strain);

  const open = clamp(s.canopy * 2.5);
  return {
    loops,
    outGain: s.interior ? 0.16 + 0.5 * open : clamp(30 / Math.max(s.camDist, 30), 0.02, 1),
    outCut: s.interior ? 420 * (9000 / 420) ** open : clamp(20000 * Math.exp(-s.camDist / 900), 900, 20000),
  };
}

export type ShotId = 'light-off' | 'ab-light' | 'chute' | 'touchdown' | 'gear-unlock' | 'gear-lock' | 'canopy-lock' | 'air-release' | 'contactor' | 'crash';
export interface Shot { id: ShotId; gain: number; rate: number; pan: number }
/** Extra per-step facts needed only for one-off sounds. */
export interface ShotState extends SoundState {
  gearLegs: [number, number, number];                                  // nose, left, right: 0 up .. 1 down
  wheels: [boolean, boolean, boolean];                                 // on the ground
  sinkRate: number;                                                    // m/s, positive down, just before contact
  canopyLocked: boolean; crashed: boolean;
}
/** Compares two consecutive fixed steps and lists the sounds that start now. */
export function shotsBetween(a: ShotState, b: ShotState): Shot[] {
  const out: Shot[] = [], add = (id: ShotId, gain: number, pan = 0, rate = 1) => out.push({ id, gain, pan, rate });
  for (const [x, y, pan] of [[a.left, b.left, -0.3], [a.right, b.right, 0.3]] as const) {
    if (!x.lit && y.lit) add('light-off', 0.6, pan);
    if (x.ab <= 0 && y.ab > 0) add('ab-light', 0.8, pan);
  }
  const pans = [0, -0.35, 0.35];
  b.gearLegs.forEach((p, i) => {
    const o = a.gearLegs[i];
    if ((o === 0 || o === 1) && p !== o) add('gear-unlock', 0.6, pans[i]);
    if ((p === 0 || p === 1) && p !== o) add('gear-lock', 0.8, pans[i], i === 0 ? 1.12 : 1);
  });
  b.wheels.forEach((w, i) => {
    if (w && !a.wheels[i] && a.groundSpeed > 15) add('touchdown', clamp(0.25 + 0.3 * a.sinkRate, 0.25, 1.2), pans[i], i === 0 ? 1.15 : 1);
  });
  if (a.canopyLocked !== b.canopyLocked) add('canopy-lock', 0.7);
  if (a.brake > 0.3 && b.brake <= 0.3 && b.groundSpeed < 40) add('air-release', 0.5);
  if (a.powered !== b.powered || a.groundPower !== b.groundPower) add('contactor', 0.6);
  if (a.chute <= 0 && b.chute > 0) add('chute', 0.9);
  if (!a.crashed && b.crashed) add('crash', 1.4);
  return out;
}
