import raw from '../../data/weapons/gsh301.json';
import { unwrap } from './sourced';

/** Plain-number view of the cannon's data file (sources stripped). */
export interface CannonData {
  id: string;
  rounds: number;
  rate_rpm: number;
}

export const GSH301 = unwrap<CannonData>(raw);
export const GSH301_RAW = raw;
