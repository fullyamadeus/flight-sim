import type { Vector3 } from 'three';
import type { Aircraft } from './Aircraft';

/** A radio beacon on the ground: world x and z, height of its antenna above the sea, m. */
export interface BeaconData {
  position: readonly [number, number];
  antenna: number;
}

/** Radio horizon, km per root of metres, with the usual bending of the waves; the figure and the limit are ESTIMATED for this beacon. */
const HORIZON_KM = 4.12;
const MAX_RANGE = 250_000;

/** How far the beacon can be received from a height above the sea, m. */
export function beaconRange(own: number, antenna: number): number {
  return Math.min(MAX_RANGE, HORIZON_KM * 1000 * (Math.sqrt(Math.max(0, own)) + Math.sqrt(Math.max(0, antenna))));
}

/** Direction (true, 0 .. 360 degrees) and slant distance from a point to the beacon, m. */
export function toBeacon(b: BeaconData, p: Vector3): { bearing_deg: number; distance: number } {
  const dx = b.position[0] - p.x, dz = b.position[1] - p.z;
  return { bearing_deg: ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360, distance: Math.hypot(dx, dz, b.antenna - p.y) };
}

/**
 * What needle and distance readout get, or null: the navigation system must be
 * powered, ready and aligned, and the beacon in line of sight. No tuning and
 * no state: the instruments keep the last value themselves.
 */
export function receiveBeacon(ac: Aircraft, b: BeaconData): { bearing_deg: number; distance: number } | null {
  const { sys } = ac;
  if (!sys.acBus || !sys.nav.aligned || !sys.nav.hsiValid(sys.useStbyGyro)) return null;
  const f = toBeacon(b, ac.position);
  return f.distance <= beaconRange(ac.position.y, b.antenna) ? f : null;
}
