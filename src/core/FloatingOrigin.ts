import { Vector3 } from 'three';

/**
 * Floating origin.
 *
 * World positions are kept on the CPU as JS numbers (float64), in metres,
 * x = east, y = up, z = south, map centre at (0, 0, 0). The GPU only ever
 * sees positions relative to `origin`, which is re-centred on the camera
 * whenever the camera strays more than `threshold` metres from it, so float32
 * vertex precision stays sub-millimetre anywhere on the 300 km map.
 */
export class FloatingOrigin {
  readonly origin = new Vector3();
  /** Increments on every shift; lets caches detect a re-centre. */
  epoch = 0;

  constructor(readonly threshold = 2000) {}

  /** Returns true if the origin moved. */
  update(cameraWorld: Vector3): boolean {
    if (cameraWorld.distanceToSquared(this.origin) <= this.threshold * this.threshold) return false;
    // Snap to whole metres so repeated shifts do not accumulate fractions.
    this.origin.set(Math.round(cameraWorld.x), Math.round(cameraWorld.y), Math.round(cameraWorld.z));
    this.epoch++;
    return true;
  }

  toLocal(world: Vector3, out = new Vector3()): Vector3 {
    return out.subVectors(world, this.origin);
  }

  toWorld(local: Vector3, out = new Vector3()): Vector3 {
    return out.addVectors(local, this.origin);
  }

  reset(): void {
    this.origin.set(0, 0, 0);
    this.epoch++;
  }
}
