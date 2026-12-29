import raw from '../../data/weapons/gsh301.json';
import { unwrap } from './sourced';

/** Plain-number view of the cannon's data file (sources stripped). */
export interface CannonData {
  id: string;
  rounds: number;
  rate_rpm: number;
  /** In the model frame of the aircraft. */
  muzzle: [number, number, number];
  /** How a burst looks: speed of the lights, one for so many rounds, how long they burn and fade, how long the flash stands. */
  show: { speed_mps: number; every: number; burn_s: number; fade_s: number; flash_s: number };
  /** The line of fire: how far it counts, and how near it passes the middle of a target that is in it. */
  line: { reach_m: number; near_m: number };
}

export const GSH301 = unwrap<CannonData>(raw);
export const GSH301_RAW = raw;
