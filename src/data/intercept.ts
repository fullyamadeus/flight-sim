import raw from '../../data/missions/intercept.json';
import type { Point2 } from '../core/polygon';
import { unwrap } from './sourced';

/** Plain-number view of data/missions/intercept.json (sources stripped). */
export interface InterceptData {
  target: { speed_kt: number; altitude_m: number; altitudeSpread_m: number; bank_deg: number; trimBank_deg: number; route_km: Point2[]; routeSpread_km: Point2[] };
  hit: { roll_dps: number; rollBuild_s: number; liftGone_s: number; terminal_mps: number };
  guidance: {
    every_s: number; takeOver_s: number; cruiseMach: number; cruiseIas_kmh: number; planSpeed_mps: number; turnBank_deg: number; behind_m: number; below_m: number;
    station: { behind_m: number; fire_m: number; right_m: number; aside_m: number; below_m: number; from_m: number };
    closing: { max_mps: number; back_mps: number; decel_mps2: number; lookAhead_m: number; maxAngle_deg: number };
    drift_s: number;
    remind: { after_s: number; again_s: number; heading_deg: number; altitude_m: number; speedShare: number };
  };
  nearStart: { targetTime_s: number; behind_m: number; right_m: number; mach: number };
}

export const INTERCEPT = unwrap<InterceptData>(raw);
export const INTERCEPT_RAW = raw;
