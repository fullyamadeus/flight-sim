import { Vector3, type Quaternion } from 'three';
import { EXTERIOR } from '../data/exterior';
import type { MapData } from '../data/map';
import { AirfieldCollision, type Prepared } from './AirfieldCollision';

/** Above this height over the field nothing is tested, m; the tallest object is an 18 m mast. */
const CEILING = 25;
/** Distance between the tested points of the outline, m: less than the width of a mast (0.8 m). */
const SPACING = 0.6;
/** From the CG to the farthest part (the nose), m. */
const REACH = 11;

const NAMES: Record<string, string> = {
  shelter: 'a shelter', building: 'a building', tower: 'the control tower', mast: 'a light mast', tank: 'a fuel tank', radar: 'the radar',
  uaz: 'a van', ural_apa: 'the power truck', ural_fuel: 'a fuel truck', ural_cargo: 'a truck', mig: 'a parked aircraft',
};

/** Points of the aircraft's outline, body frame: its edge on both sides, the fin tips and the belly. */
export function outlinePoints(): Vector3[] {
  const { edge, finTip, belly } = EXTERIOR.outline;
  const half: Vector3[] = [new Vector3(...finTip)];
  for (let i = 1; i < edge.length; i++) {
    const a = new Vector3(...edge[i - 1]);
    const b = new Vector3(...edge[i]);
    const n = Math.ceil(a.distanceTo(b) / SPACING);
    for (let k = 0; k < n; k++) half.push(a.clone().lerp(b, k / n));
  }
  return [...half, ...half.map((p) => new Vector3(-p.x, p.y, p.z)), new Vector3(...edge[edge.length - 1]), new Vector3(...belly)];
}

/** Buildings, shelters, masts, vehicles and parked aircraft of the airfield. Hitting one ends the flight. */
export class Obstacles {
  private readonly solid: AirfieldCollision;
  private readonly body = outlinePoints();
  private readonly field = this.body.map(() => new Vector3());
  private readonly at = new Vector3();
  private readonly close: Prepared[] = [];

  constructor(private readonly airfield: MapData['airfield']) {
    this.solid = new AirfieldCollision(airfield.layout.colliders);
  }

  /** What the aircraft has hit, as the crash message, or null. */
  crash(position: Vector3, orientation: Quaternion): string | null {
    const { position: o, elevation } = this.airfield;
    const p = this.at.set(position.x - o[0], position.y - elevation, position.z - o[1]);
    if (p.y > CEILING || !this.solid.near(p.x, p.z, REACH, this.close).length) return null;
    for (let i = 0; i < this.body.length; i++) this.field[i].copy(this.body[i]).applyQuaternion(orientation).add(p);
    const hit = this.solid.hit(this.field, this.close);
    return hit && `Crashed: hit ${NAMES[hit.kind] ?? 'an obstacle'}`;
  }
}
