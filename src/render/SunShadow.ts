/** One shadow map that follows a point. Create it only when the preset has shadows. */
import * as THREE from 'three';
import type { ShadowQuality } from '../Graphics';

export class SunShadow {
  private readonly toSun = new THREE.Vector3();
  constructor(private readonly light: THREE.DirectionalLight, private readonly q: ShadowQuality, renderer: THREE.WebGLRenderer) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    light.castShadow = true;
    const s = light.shadow, c = s.camera;
    s.mapSize.set(q.mapSize, q.mapSize);
    s.radius = q.softness; s.bias = -0.0004; s.normalBias = 0.04;
    c.left = c.bottom = -q.halfSize_m; c.right = c.top = q.halfSize_m; c.near = 1; c.far = 700;
    c.updateProjectionMatrix();
  }
  /** 0 = no shadows are seen. The light keeps its shadow map: taking it away would compile every shader anew. */
  setStrength(k: number): void { this.light.shadow.intensity = k; }
  /** focus: render-space point to centre on; toSun: unit vector towards the sun. Snapped to whole texels, so edges do not crawl. */
  update(focus: THREE.Vector3, toSun: THREE.Vector3): void {
    this.toSun.copy(toSun).normalize();
    const right = new THREE.Vector3(0, 1, 0).cross(this.toSun);
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
    right.normalize();
    const up = new THREE.Vector3().crossVectors(this.toSun, right);
    const texel = (2 * this.q.halfSize_m) / this.q.mapSize;
    const r = Math.round(focus.dot(right) / texel) * texel, u = Math.round(focus.dot(up) / texel) * texel;
    const t = this.light.target.position.copy(right).multiplyScalar(r).addScaledVector(up, u).addScaledVector(this.toSun, focus.dot(this.toSun));
    this.light.position.copy(t).addScaledVector(this.toSun, 350);
    this.light.target.updateMatrixWorld();
  }
}
