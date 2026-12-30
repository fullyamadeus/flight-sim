import { PerspectiveCamera, Vector3 } from 'three';
import type { PhotoQuality } from '../Graphics';
import type { PoseSnapshot } from '../sim/Simulation';
import type { World } from './World';

const RATIO = 16 / 9;

/**
 * Photographs of the target for the debrief. One is a single extra drawing of the scene into a corner of the picture, just
 * before the frame itself is drawn over it: a narrow view from the pilot's eye, without cockpit and HUD. It costs nothing otherwise.
 */
export class GunCamera {
  private readonly camera = new PerspectiveCamera(10, RATIO, 1, 100_000);
  private readonly up = new Vector3();

  constructor(private readonly world: World, private readonly quality: PhotoQuality) {}

  /** `eye` and `target` in the world; half the width of the picture shows `subject` metres. `place` fits what faces the camera to it. */
  take(eye: Vector3, pose: PoseSnapshot, target: Vector3, subject: number, place: (camera: PerspectiveCamera) => void): HTMLCanvasElement {
    const { world: w, camera: c } = this, r = w.renderer, { width, height } = w, screen = r.domElement;
    const photo = document.createElement('canvas');
    photo.width = Math.min(this.quality.width, width, Math.floor(height * RATIO));
    photo.height = Math.round(photo.width / RATIO);
    c.fov = (2 * Math.atan(subject / Math.max(50, eye.distanceTo(target)) / RATIO) * 180) / Math.PI;
    c.far = w.camera.far;
    c.updateProjectionMatrix();
    w.origin.toLocal(eye, c.position);
    c.up.copy(this.up.set(0, 1, 0).applyQuaternion(pose.orientation));
    c.lookAt(w.origin.toLocal(target, this.up));
    c.updateMatrixWorld();
    const { autoUpdate } = r.shadowMap;
    r.shadowMap.autoUpdate = false;
    r.autoClear = true;
    // Lamps and smoke are sized for the height of the picture.
    w.height = photo.height;
    try {
      place(c);
      r.setViewport(0, 0, photo.width, photo.height);
      r.render(w.scene, c);
      photo.getContext('2d')!.drawImage(screen, 0, height - photo.height, photo.width, photo.height, 0, 0, photo.width, photo.height);
    } finally {
      w.height = height;
      r.setViewport(0, 0, width, height);
      r.shadowMap.autoUpdate = autoUpdate;
    }
    return photo;
  }
}
