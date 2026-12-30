import raw from '../../data/missions/night-intercept.json';
import { unwrap } from './sourced';

/** Plain-number view of the script values in data/missions/night-intercept.json (sources stripped). */
export interface MissionData {
  approach: { time_s: number; course_deg: number };
  /** From the alert, s: a reminder, and the end of the mission if the player is not in the air. */
  takeOff: { hurry_s: number; limit_s: number };
  contact_m: number;
  identify: { within_m: number; look_s: number };
  signal: { bank_deg: number; swings: number; swings_s: number; within_m: number; silence_s: number };
  fallBack_m: number;
  repeat: { times: number; after_s: Partial<Record<string, number>>; radarOff_s: number };
  photos: Record<'identified' | 'hit', { subject_m: number; after_s: number; caption: string }>;
  debrief: {
    crash_s: number; cancelled_s: number; shutdown_s: number; leftOn_s: number;
    form: string; sheet: string; title: string; subject: string; unit: string; board: string; pilot: string; aircraft: string; conditions: string; target: string; signatures: string;
  };
}

export const NIGHT_INTERCEPT = unwrap<MissionData>(raw);
export const NIGHT_INTERCEPT_RAW = raw;
