import { Matrix4, Quaternion, Vector3 } from 'three';
import type { PoseSnapshot } from '../sim/Simulation';

export type CameraMode = 'cockpit' | 'chase';

/**
 * Cockpit: eye point fixed in the airframe, looking along the nose.
 * Chase: behind and above, following the aircraft's attitude with a lag
 * so motion stays readable; never below the ground.
 */
export class CameraRig {
  mode: CameraMode = 'cockpit';
  readonly world = new Vector3();
  readonly orientation = new Quaternion();
  readonly fovCockpit = 60;
  readonly fovChase = 55;
  private readonly smooth = new Quaternion();
  private initialised = false;
  private readonly tmp = new Vector3();
  private readonly m = new Matrix4();
  private readonly up = new Vector3();
  private readonly target = new Vector3();

  constructor(private readonly eye: readonly [number, number, number]) {}

  toggle(): void {
    this.mode = this.mode === 'cockpit' ? 'chase' : 'cockpit';
  }

  snap(): void {
    this.initialised = false;
  }

  update(pose: PoseSnapshot, dt: number, groundHeight: (x: number, z: number) => number): void {
    if (!this.initialised) {
      this.smooth.copy(pose.orientation);
      this.initialised = true;
    }
    if (this.mode === 'cockpit') {
      this.tmp.set(this.eye[0], this.eye[1], this.eye[2]).applyQuaternion(pose.orientation);
      this.world.copy(pose.position).add(this.tmp);
      this.orientation.copy(pose.orientation);
      this.smooth.copy(pose.orientation);
      return;
    }
    // Lagged attitude: about 0.35 s time constant.
    const k = 1 - Math.exp(-dt / 0.35);
    this.smooth.slerp(pose.orientation, k);
    this.tmp.set(0, 5, 26).applyQuaternion(this.smooth);
    this.world.copy(pose.position).add(this.tmp);
    const floor = groundHeight(this.world.x, this.world.z) + 1.5;
    if (this.world.y < floor) this.world.y = floor;
    // Look at a point slightly ahead of the aircraft, with the lagged up vector.
    this.target.set(0, 1, -6).applyQuaternion(pose.orientation).add(pose.position);
    this.up.set(0, 1, 0).applyQuaternion(this.smooth);
    this.m.lookAt(this.world, this.target, this.up);
    this.orientation.setFromRotationMatrix(this.m);
  }
}
