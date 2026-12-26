/**
 * Sky, sun and haze. One place decides their colours; terrain, sea and sky read
 * the same uniforms. M4.5 changes `sunDirection`, `visibility_m` and the colours.
 */
import * as THREE from 'three';
import { srgb } from './color';

/** Haze thins out with height: the air at this height has 1/e of the haze at sea level. ESTIMATED. */
const HAZE_HEIGHT = 1500;

export interface AtmosphereState {
  /** Unit vector towards the sun. */
  sunDirection: THREE.Vector3;
  /** Distance at sea level at which only 5 % of the contrast is left. */
  visibility_m: number;
  horizon: THREE.Color;
  zenith: THREE.Color;
  sun: THREE.Color;
}
export const clearDay = (sunDirection: THREE.Vector3): AtmosphereState => ({
  sunDirection, visibility_m: 45_000, horizon: srgb(0xb4c0c8), zenith: srgb(0x4f7299), sun: srgb(0xfff0d8),
});

export class Atmosphere {
  readonly fog: THREE.FogExp2;
  readonly sky: THREE.Mesh;
  private exposure = 1;
  /** Shared by the terrain material. */
  readonly uniforms = {
    uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uHorizon: { value: new THREE.Color() }, uZenith: { value: new THREE.Color() }, uSunColor: { value: new THREE.Color() },
  };

  /** `viewDistance`: terrain ends there, so the haze is never thinner than what hides that edge. */
  constructor(private state: AtmosphereState, private readonly viewDistance: number) {
    this.fog = new THREE.FogExp2(0, 1e-5);
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: 'varying vec3 vDir;void main(){vDir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `uniform vec3 uSunDir,uHorizon,uZenith,uSunColor;varying vec3 vDir;
        void main(){vec3 d=normalize(vDir);float y=max(d.y,0.);vec3 c=mix(uHorizon,uZenith,1.-exp(-3.2*y-1.5*y*y));
        float s=max(dot(d,uSunDir),0.),up=smoothstep(0.,.10,d.y);
        c+=uSunColor*up*(.10*pow(s,8.)+.22*pow(s,90.)+3.*smoothstep(.99994,.99998,s));
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(viewDistance, 24, 12), mat);
    this.sky.name = 'sky'; this.sky.renderOrder = -1; this.sky.frustumCulled = false;
    this.set(state);
  }
  set(s: AtmosphereState): void {
    this.state = s;
    this.uniforms.uSunDir.value.copy(s.sunDirection).normalize();
    this.uniforms.uHorizon.value.copy(s.horizon); this.uniforms.uZenith.value.copy(s.zenith); this.uniforms.uSunColor.value.copy(s.sun);
    this.fog.color.copy(s.horizon).multiplyScalar(this.exposure);
  }
  /** Brightness of the picture: three adds the haze after the exposure of the renderer, so its colour needs it too. */
  setExposure(k: number): void {
    this.exposure = k;
    this.fog.color.copy(this.state.horizon).multiplyScalar(k);
  }
  /** Call once per frame with the camera's height above sea level and its render-space position. */
  update(height: number, camera: THREE.Vector3): void {
    this.sky.position.copy(camera);
    this.fog.density = hazeDensity(height, this.state.visibility_m, this.viewDistance);
  }
}

/** Density for exp² fog: mean haze between the camera and the ground, at least enough to hide the end of the terrain. */
export function hazeDensity(height: number, visibility: number, viewDistance: number): number {
  const h = Math.max(1, height) / HAZE_HEIGHT;
  const thin = (1 - Math.exp(-h)) / h;
  return Math.max((Math.sqrt(3) / visibility) * thin, 1.95 / viewDistance);
}
