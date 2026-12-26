import raw from '../../data/aircraft/mig29a-exterior.json';
import { unwrap } from './sourced';

type V3 = [number, number, number];

/** Plain-number view of data/aircraft/mig29a-exterior.json (sources stripped). */
export interface ExteriorData {
  /** Model origin in the body frame. The only place where the two frames are joined. */
  offset: V3;
  /** Points that hit buildings and vehicles, body frame, right half. */
  outline: { edge: V3[]; finTip: V3; belly: V3 };
  wheels: { noseHub: V3; mainHub: V3; noseRadius: number; mainRadius: number; strutExtendTime: number; spinDownTau: number };
  slat: { alphaIn_deg: number; alphaOut_deg: number; travelTime: number };
  nozzle: { off: number; idle: number; mil: number; abMin: number; abMax: number; lag: number };
  inlet: { shut: number; openIas_kmh: number; closeRpm_pct: number; travelTime: number };
  flame: { minPower: number; fadeTime: number };
  shadow: { height: number; opacity: number; fadeHeight: number };
}

export const EXTERIOR: ExteriorData = unwrap<ExteriorData>(raw);
export const EXTERIOR_RAW = raw;
