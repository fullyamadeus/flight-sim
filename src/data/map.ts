import raw from '../../data/maps/placeholder.json';
import type { Bilingual } from './cockpit';

export type FlapSetting = 'up' | 'takeoff' | 'landing';

export interface StandStart {
  label: string;
  position: [number, number];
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
  runway: { centre: [number, number]; heading_deg: number; length: number; width: number; surfaceOffset: number };
  taxiway: { offset: number; length: number; width: number };
  apron: { centre: [number, number]; size: [number, number] };
  links: { along: number[]; width: number };
  starts: {
    cold: StandStart;
    apron: StandStart;
    runway: { label: string; distanceFromThreshold: number; heading_deg: number; flaps: FlapSetting };
    airborne: { label: string; alongTrack: number; heightAboveField: number; ias_kmh: number; heading_deg: number; flaps: FlapSetting };
  };
  groundCrew: GroundCrewData;
}

export const MAP: MapData = raw as unknown as MapData;

/** A paved rectangle aligned with the world axes: centre x/z and half sizes. */
export interface PavedRect {
  x: number;
  z: number;
  hx: number;
  hz: number;
}

/**
 * Taxiway, apron and link taxiways as world rectangles. The placeholder
 * airfield assumes a north-south runway (the runway itself is tested
 * separately, along its own heading).
 */
export function pavedAreas(m: MapData = MAP): PavedRect[] {
  const rw = m.runway;
  const tw = m.taxiway;
  const out: PavedRect[] = [
    { x: rw.centre[0] + tw.offset, z: rw.centre[1], hx: tw.width / 2, hz: tw.length / 2 },
    { x: m.apron.centre[0], z: m.apron.centre[1], hx: m.apron.size[0] / 2, hz: m.apron.size[1] / 2 },
  ];
  // Links from the runway centreline to the taxiway centreline; "along" is toward the runway heading (north = −z).
  for (const a of m.links.along) out.push({ x: rw.centre[0] + tw.offset / 2, z: rw.centre[1] - a, hx: tw.offset / 2, hz: m.links.width / 2 });
  return out;
}
