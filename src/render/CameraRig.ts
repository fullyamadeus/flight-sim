import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import type { PoseSnapshot } from '../sim/Simulation';

export type CameraMode = 'cockpit' | 'chase';

/** Default head pitch: a little down, so the HUD and the top of the panel are in view. */
const DEFAULT_PITCH = (-12 * Math.PI) / 180;
/** Head turn limits, rad: 150° to each side, 75° up, 70° down. */
const YAW_MAX = (150 * Math.PI) / 180;
const PITCH_UP = (75 * Math.PI) / 180;
const PITCH_DOWN = (70 * Math.PI) / 180;

/** The chase camera comes no closer than this part of its distance, and stops this part short of a building. */
const CHASE_NEAREST = 0.4;
const CHASE_CLEARANCE = 0.12;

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
  readonly fovWide = 85;
  fovCockpit = 58;
  /** Where the zoom is heading; `fovCockpit` follows it smoothly. */
  private fovTarget = 58;
  /** Head yaw (left +) and pitch (up +), rad, relative to the airframe. */
  headYaw = 0;
  headPitch = DEFAULT_PITCH;
  /** Head rotation in the body frame. */
  readonly head = new Quaternion();
  private readonly euler = new Euler(0, 0, 0, 'YXZ');
  private readonly smooth = new Quaternion();
  private initialised = false;
  private readonly tmp = new Vector3();
  private readonly m = new Matrix4();
  private readonly up = new Vector3();
  private readonly target = new Vector3();
  /** Chase distance now in use, as a part of the full one. */
  private reach = 1;

  constructor(private readonly eye: readonly [number, number, number]) {}

  toggle(): void {
    this.mode = this.mode === 'cockpit' ? 'chase' : 'cockpit';
  }

  /** Cockpit, looking ahead at normal zoom. */
  reset(): void {
    this.mode = 'cockpit';
    this.fovCockpit = this.fovTarget = this.fovNormal;
    this.reach = 1;
    this.centre();
    this.snap();
  }

  snap(): void {
    this.initialised = false;
  }

  /** Turns the head by (dYaw, dPitch) rad, within the limits of a strapped-in pilot. */
  look(dYaw: number, dPitch: number): void {
    this.headYaw = Math.max(-YAW_MAX, Math.min(YAW_MAX, this.headYaw + dYaw));
    this.headPitch = Math.max(-PITCH_DOWN, Math.min(PITCH_UP, this.headPitch + dPitch));
  }

  centre(): void {
    this.headYaw = 0;
    this.headPitch = DEFAULT_PITCH;
  }

  /** Mouse wheel zoom by notches (fractions from a touchpad): + widens, − closes in. */
  zoomBy(notches: number): void {
    this.fovTarget = Math.max(this.fovZoom, Math.min(this.fovWide, this.fovTarget * Math.exp(notches * 0.1)));
  }

  /** Z: close view, or back to normal from any closer-than-normal view. */
  toggleZoom(): void {
    this.fovTarget = this.fovTarget < this.fovNormal - 1 ? this.fovNormal : this.fovZoom;
  }

  /** `blocked`: is this world point inside a building? The chase camera then comes closer, in front of it. */
  update(pose: PoseSnapshot, dt: number, groundHeight: (x: number, z: number) => number, blocked: (p: Vector3) => boolean = () => false): void {
    const snapped = !this.initialised;
    if (!this.initialised) {
      this.smooth.copy(pose.orientation);
      this.initialised = true;
    }
    this.fovCockpit += (this.fovTarget - this.fovCockpit) * (1 - Math.exp(-dt / 0.08));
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
    let free = 1;
    for (let k = CHASE_NEAREST; k < 1.02; k += 0.04) {
      if (!blocked(this.world.copy(pose.position).addScaledVector(this.tmp, k))) continue;
      free = Math.max(CHASE_NEAREST, k - CHASE_CLEARANCE);
      break;
    }
    this.reach = snapped ? free : this.reach + (free - this.reach) * (1 - Math.exp(-dt / 0.25));
    this.world.copy(pose.position).addScaledVector(this.tmp, this.reach);
    const floor = groundHeight(this.world.x, this.world.z) + 1.5;
    if (this.world.y < floor) this.world.y = floor;
    // Look at a point slightly ahead of the aircraft, with the lagged up vector.
    this.target.set(0, 1, -6).applyQuaternion(pose.orientation).add(pose.position);
    this.up.set(0, 1, 0).applyQuaternion(this.smooth);
    this.m.lookAt(this.world, this.target, this.up);
    this.orientation.setFromRotationMatrix(this.m);
  }
}
