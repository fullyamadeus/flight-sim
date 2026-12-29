import raw from '../../data/weapons/r27r.json';
import type { AircraftFile } from './aircraftFile';
import { unwrap } from './sourced';

type V3 = [number, number, number];

/** Plain-number view of a file in data/weapons/ (sources stripped). */
export interface WeaponData {
  id: string;
  size: { length: number; diameter: number; span: number; finSpan: number };
  mass: number;
  /** Origin of the right missile in the model frame of the aircraft; the left one is its mirror image. */
  mount: { position: V3; missileCdA_m2: number; pylonCdA_m2: number };
  launch: { zone_km: [number, number]; trigger_s: number; meanSpeed_mps: number };
}

export const R27R = unwrap<WeaponData>(raw);
export const R27R_RAW = raw;
/** Its document in the menu; the sources are those of the weapon's own file. */
export const R27R_FILE = { ...raw.file, sources: raw.sources } as unknown as AircraftFile;
