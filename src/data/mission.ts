import raw from '../../data/missions/night-intercept.json';
import { unwrap } from './sourced';

/** Plain-number view of the script values in data/missions/night-intercept.json (sources stripped). */
export interface MissionData {
  approach: { time_s: number; course_deg: number };
  contact_m: number;
  identify: { within_m: number; look_s: number };
  signal: { bank_deg: number; swings: number; swings_s: number; within_m: number; silence_s: number };
  fallBack_m: number;
  repeat: { times: number; after_s: Partial<Record<string, number>>; radarOff_s: number };
}

export const NIGHT_INTERCEPT = unwrap<MissionData>(raw);
export const NIGHT_INTERCEPT_RAW = raw;
