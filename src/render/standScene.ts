/** What stands round the parked aircraft, for the menu camera to stay out of. */
import { Vector3 } from 'three';
import type { MapData } from '../data/map';
import type { Collider } from '../sim/AirfieldCollision';
import type { PoseSnapshot } from '../sim/Simulation';

/** Only things this close to the stand matter, m: farther than the camera goes. */
const RADIUS = 60;
/** Half width and height of what has no collision box of its own (people, small things), m. ESTIMATED. */
const SMALL = { half: 0.45, height: 1.95 };
/** People and things this close to the aircraft count as part of it, m. */
const AT_AIRCRAFT = 5;
/** The ladder at the cockpit, body frame, and its height above the ground, m. */
const LADDER = { x: -1.54, z: -4.5, half: 0.4, height: 3 };

/** Boxes of buildings, whole shelters, vehicles and people, world coordinates. */
export function standBoxes(map: MapData): Collider[] {
  const { layout, position, elevation } = map.airfield;
  const { stand } = layout.starts;
  const near = (o: { x: number; z: number }): boolean => Math.hypot(o.x - stand.x, o.z - stand.z) < RADIUS;
  const boxes: Collider[] = [
    ...layout.colliders,
    // The open ones too, as for the chase camera: inside, the walls would hide the aircraft.
    ...layout.shelters.map((s) => ({ kind: 'shelter', x: s.x, z: s.z, heading: s.heading, hx: 11, hz: 14, y0: 0, y1: 8.6 })),
    ...layout.objects
      .filter((o) => !/^(ural|uaz|mig)/.test(o.model) && Math.hypot(o.x - stand.x, o.z - stand.z) >= AT_AIRCRAFT)
      .map((o) => ({ kind: o.model, x: o.x, z: o.z, heading: o.heading, hx: SMALL.half, hz: SMALL.half, y0: 0, y1: SMALL.height })),
  ];
  return boxes.filter(near).map((b) => ({ ...b, x: b.x + position[0], z: b.z + position[1], y0: b.y0 + elevation, y1: b.y1 + elevation }));
}

/** Points of what stands at the aircraft itself, body frame: the ladder and the crew at the chocks. */
export function atAircraft(map: MapData, pose: PoseSnapshot): Vector3[] {
  const { layout, position, elevation } = map.airfield;
  const { stand } = layout.starts;
  const inverse = pose.orientation.clone().invert();
  const out: Vector3[] = [];
  const column = (at: (x: number, y: number, z: number) => Vector3, half: number, height: number): void => {
    for (let x = -half; x <= half; x += half / 2) for (let z = -half; z <= half; z += half / 2) for (let y = 0; y <= height; y += 0.15) out.push(at(x, y, z));
  };
  const floor = elevation - pose.position.y;
  column((x, y, z) => new Vector3(LADDER.x + x, floor + y, LADDER.z + z), LADDER.half, LADDER.height);
  for (const o of layout.objects) {
    if (Math.hypot(o.x - stand.x, o.z - stand.z) >= AT_AIRCRAFT) continue;
    column((x, y, z) => new Vector3(o.x + position[0] + x, elevation + y, o.z + position[1] + z).sub(pose.position).applyQuaternion(inverse), SMALL.half * 0.8, SMALL.height);
  }
  return out;
}
