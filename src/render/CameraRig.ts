import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import type { PoseSnapshot } from '../sim/Simulation';

export type CameraMode = 'cockpit' | 'chase';

/** Default head pitch: a little down, so the HUD and the top of the panel are in view. */
const DEFAULT_PITCH = -0.16;

/**
 * Cockpit: eye point fixed in the airframe, looking along the nose.
 * Chase: behind and above, following the aircraft's attitude with a lag
 * so motion stays readable; never below the ground.
 */
export class CameraRig {
  mode: CameraMode = 'cockpit';
  readonly world = new Vector3();
  readonly orientation = new Quaternion();
  readonly fovChase = 55;
  /** Normal cockpit field of view and the zoomed one (Z), vertical, deg (58° ≈ 90° across at 16:9). */
  readonly fovNormal = 58;
  readonly fovZoom = 28;
  fovCockpit = 58;
  /** Head yaw (left +) and pitch (up +), rad, relative to the airframe. */
  headYaw = 0;
  headPitch = DEFAULT_PITCH;
  /** Head rotation in the body frame. */
  readonly head = new Quaternion();
  zoomed = false;
  private readonly euler = new Euler(0, 0, 0, 'YXZ');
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

  /** Turns the head by (dYaw, dPitch) rad, within the limits of a strapped-in pilot. */
  look(dYaw: number, dPitch: number): void {
    this.headYaw = Math.max(-2.6, Math.min(2.6, this.headYaw + dYaw));
    this.headPitch = Math.max(-1.25, Math.min(1.3, this.headPitch + dPitch));
  }

  centre(): void {
    this.headYaw = 0;
    this.headPitch = DEFAULT_PITCH;
  }

  /** Mouse wheel zoom: steps the field of view between the zoom and wide limits. */
  zoomBy(steps: number): void {
    this.fovCockpit = Math.max(this.fovZoom, Math.min(85, this.fovCockpit + steps * 4));
  }

  toggleZoom(): void {
    this.zoomed = !this.zoomed;
    this.fovCockpit = this.zoomed ? this.fovZoom : this.fovNormal;
  }

  update(pose: PoseSnapshot, dt: number, groundHeight: (x: number, z: number) => number): void {
    if (!this.initialised) {
      this.smooth.copy(pose.orientation);
      this.initialised = true;
    }
    if (this.mode === 'cockpit') {
      this.tmp.set(this.eye[0], this.eye[1], this.eye[2]).applyQuaternion(pose.orientation);
      this.world.copy(pose.position).add(this.tmp);
      this.head.setFromEuler(this.euler.set(this.headPitch, this.headYaw, 0));
      this.orientation.copy(pose.orientation).multiply(this.head);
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
