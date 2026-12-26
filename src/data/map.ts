import raw from '../../data/maps/baltic/map.json';
import airspace from '../../data/maps/baltic/airspace.json';
import type { Point2, Polygon } from '../core/polygon';
import { AIRFIELD, type AirfieldLayout } from './airfield';
import { AIRFIELD_LIGHTS } from './airfieldLights';
import type { BeaconData } from '../sim/Beacon';
import type { Bilingual } from './cockpit';
import { Airspace, type ZoneData } from '../world/Airspace';

export type FlapSetting = 'up' | 'takeoff' | 'landing';

export interface StandStart {
  label: string;
  position: Point2;
  heading_deg: number;
}

export interface GroundCrewData {
  connectTime: number;
  disconnectTime: number;
  chockTime: number;
  chockFriction: number;
  cableSlack: number;
  maxApproachRpm: number;
  phrases: Record<'ack' | 'powerOn' | 'powerOff' | 'chocksIn' | 'chocksOut' | 'already' | 'moving' | 'engines' | 'torn' | 'busy', Bilingual>;
}

export interface MapData {
  name: string;
  /** Where the airfield's own frame sits in the world (no rotation), and the height of its level ground. */
  airfield: { position: Point2; elevation: number; layout: AirfieldLayout };
  runway: { centre: Point2; heading_deg: number; length: number; width: number };
  /** Runway, taxiways and aprons, world coordinates. */
  paved: { outer: Polygon; holes: Polygon[] }[];
  starts: {
    cold: StandStart;
    apron: StandStart;
    runway: { label: string; position: Point2; heading_deg: number; flaps: FlapSetting };
    airborne: { label: string; alongTrack: number; heightAboveField: number; ias_kmh: number; heading_deg: number; flaps: FlapSetting };
  };
  groundCrew: GroundCrewData;
  /** Radio beacon of the airfield. */
  beacon: BeaconData;
  /** Whose airspace is where. */
  airspace: Airspace;
}

/** Joins the map file and the airfield file: everything in world coordinates. */
function buildMap(a: AirfieldLayout): MapData {
  const p = raw.projection;
  const x0 = (a.reference.lon - p.lon0) * p.metresPerDegLon * Math.cos((p.lat0 * Math.PI) / 180);
  const z0 = -(a.reference.lat - p.lat0) * p.metresPerDegLat;
  const world = ([x, z]: Point2): Point2 => [x0 + x, z0 + z];
  const { threshold07: t0, threshold25: t1, heading_deg, length_m, width_m } = a.runway;
  const { stand, runway07 } = a.starts;
  const standStart = { position: world([stand.x, stand.z]), heading_deg: stand.heading };
  const s = raw.starts;
  return {
    name: raw.name,
    airfield: { position: [x0, z0], elevation: raw.airfieldElevation, layout: a },
    runway: { centre: world([(t0[0] + t1[0]) / 2, (t0[1] + t1[1]) / 2]), heading_deg, length: length_m, width: width_m },
    paved: [...a.surfaces.runway, ...a.surfaces.taxi].map((r) => ({ outer: r.outer.map(world), holes: r.holes.map((h) => h.map(world)) })),
    starts: {
      cold: { ...s.cold, ...standStart },
      apron: { ...s.apron, ...standStart },
      runway: { label: s.runway.label, flaps: s.runway.flaps as FlapSetting, position: world([runway07.x, runway07.z]), heading_deg: runway07.heading },
      airborne: { ...s.airborne, flaps: s.airborne.flaps as FlapSetting, heading_deg },
    },
    groundCrew: raw.groundCrew,
    beacon: { position: world([AIRFIELD_LIGHTS.beacon.x, AIRFIELD_LIGHTS.beacon.z]), antenna: raw.airfieldElevation + AIRFIELD_LIGHTS.beacon.antennaHeight_m },
    airspace: new Airspace(airspace.zones as unknown as ZoneData[]),
  };
}

export const MAP: MapData = buildMap(AIRFIELD);

/** World position of a point given along the runway heading from the runway centre, and to the right of it. */
export function fromRunway(along: number, right: number, m: MapData = MAP): Point2 {
  const h = (m.runway.heading_deg * Math.PI) / 180;
  const [cx, cz] = m.runway.centre;
  return [cx + along * Math.sin(h) + right * Math.cos(h), cz - along * Math.cos(h) + right * Math.sin(h)];
}

/** The reverse of `fromRunway`. */
export function toRunway(x: number, z: number, m: MapData = MAP): { along: number; right: number } {
  const h = (m.runway.heading_deg * Math.PI) / 180;
  const dx = x - m.runway.centre[0];
  const dz = z - m.runway.centre[1];
  return { along: dx * Math.sin(h) - dz * Math.cos(h), right: dx * Math.cos(h) + dz * Math.sin(h) };
}
