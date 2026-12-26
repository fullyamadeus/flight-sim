import raw from '../../data/airfields/damgarten/lights.json';
import field from '../../data/airfields/damgarten/airfield.json';

type P3 = [number, number, number];
interface Pool { distance_m: number; radius_m: number; strength: number }
export type LightKind = 'edge' | 'threshold' | 'end' | 'taxi' | 'approach' | 'obstruction' | 'flood';

/** Lights of the airfield, airfield frame. Drawing only, but for `beacon` (navigation). */
export interface AirfieldLights {
  colors: Record<LightKind, string>;
  strength: Record<LightKind, number>;
  size_m: Record<Exclude<LightKind, 'end'>, number>;
  /** Fixtures of M4.3. */
  fixtures: { runwayEdge: P3[]; threshold07: P3[]; threshold25: P3[]; taxi: P3[]; approach: P3[]; flood: [number, number, number, number][] };
  pool: Pool;
  standMasts: Pool & { height_m: number; at: { x: number; z: number; heading: number }[] };
  tops_m: { mast: number; tower: P3; radar: P3 };
  beacon: { x: number; z: number; antennaHeight_m: number };
}

export const AIRFIELD_LIGHTS = { ...raw, fixtures: field.lights } as unknown as AirfieldLights;
