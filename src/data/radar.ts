import raw from '../../data/aircraft/mig29a-radar.json';
import { unwrap } from './sourced';

/** Plain-number view of data/aircraft/mig29a-radar.json (sources stripped). */
export interface RadarData {
  warmUp_s: number;
  gimbal_deg: { side: number; up: number; down: number };
  scan: { width_deg: number; height_deg: number; period_s: number; memory_s: number };
  range_km: { find: number; hold: number };
  lock: { time_s: [number, number]; grace_s: number };
  scales_km: number[];
}

export const RADAR = unwrap<RadarData>(raw);
export const RADAR_RAW = raw;
