import { BoxGeometry, BufferGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { srgb } from '../world/color';

/**
 * Placeholder cockpit: windscreen bows, canopy arch and a glare shield, in
 * the eye's frame. Drawn in its own pass after clearing depth, so it never
 * clips into the world and the world camera keeps a 1 m near plane.
 * One draw call.
 */
export class CockpitFrame {
  readonly scene = new Scene();
  readonly camera: PerspectiveCamera;

  constructor(fov: number, aspect: number) {
    this.camera = new PerspectiveCamera(fov, aspect, 0.05, 10);
    const parts: BufferGeometry[] = [];
    const bar = (w: number, h: number, d: number, x: number, y: number, z: number, rz = 0, rx = 0): void => {
      const g = new BoxGeometry(w, h, d);
      g.rotateX(rx);
      g.rotateZ(rz);
      g.translate(x, y, z);
      parts.push(g);
    };
    // Glare shield: top edge ~17° below the line of sight.
    bar(2.4, 0.5, 0.3, 0, -0.55, -0.8);
    // Windscreen side bows, leaning in toward the top.
    bar(0.02, 1.4, 0.02, -0.52, 0.12, -0.8, -0.3);
    bar(0.02, 1.4, 0.02, 0.52, 0.12, -0.8, 0.3);
    // Windscreen top bow and canopy arch.
    bar(0.7, 0.02, 0.02, 0, 0.5, -0.72);
    bar(1.6, 0.05, 0.05, 0, 0.5, 0.05);
    // Canopy rails.
    bar(0.05, 0.05, 1.6, -0.62, -0.18, -0.1);
    bar(0.05, 0.05, 1.6, 0.62, -0.18, -0.1);
    const geo = mergeGeometries(parts.map((p) => p.toNonIndexed()));
    const mesh = new Mesh(geo, new MeshBasicMaterial({ color: srgb(0x1c1f21) }));
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }
}
