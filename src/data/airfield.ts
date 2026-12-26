import raw from '../../data/airfields/damgarten/airfield.json';
import type { Point2, Polygon } from '../core/polygon';
import type { Collider } from '../sim/AirfieldCollision';
import { unwrap } from './sourced';

export interface AirfieldStart {
  x: number;
  z: number;
  heading: number;
}

export interface AirfieldObject extends AirfieldStart {
  model: string;
  group?: string;
}

interface Area {
  outer: Polygon;
  holes: Polygon[];
}

/**
 * Layout of an airfield in its own frame: x east, y up, z south, metres, origin
 * at the aerodrome reference point, everything flat at y = 0. Headings are true.
 */
export interface AirfieldLayout {
  name: string;
  reference: { lat: number; lon: number; elevation_m: number };
  runway: { name: string; heading_deg: number; length_m: number; width_m: number; threshold07: Point2; threshold25: Point2 };
  /** Points on the ground under the CG. */
  starts: Record<'stand' | 'runway07' | 'runway25', AirfieldStart>;
  /** Edge of the level ground. */
  pad: Polygon;
  surfaces: Record<'runway' | 'taxi' | 'road', Area[]>;
  shelters: (AirfieldStart & { osm: string; open: boolean })[];
  objects: AirfieldObject[];
  colliders: Collider[];
  macro: { x0: number; z0: number; w: number; h: number };
  taxiRoute07: Point2[];
}

export const AIRFIELD: AirfieldLayout = unwrap<AirfieldLayout>(raw);
