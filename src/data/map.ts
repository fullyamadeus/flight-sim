import raw from '../../data/maps/placeholder.json';

export type FlapSetting = 'up' | 'takeoff' | 'landing';

export interface MapData {
  name: string;
  runway: { centre: [number, number]; heading_deg: number; length: number; width: number; surfaceOffset: number };
  taxiway: { offset: number; length: number; width: number };
  apron: { centre: [number, number]; size: [number, number] };
  starts: {
    runway: { label: string; distanceFromThreshold: number; heading_deg: number; flaps: FlapSetting };
    airborne: { label: string; alongTrack: number; heightAboveField: number; ias_kmh: number; heading_deg: number; flaps: FlapSetting };
  };
}

export const MAP: MapData = raw as unknown as MapData;
