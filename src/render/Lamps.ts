/**
 * Lamps seen from outside: one set of points, one draw call, no light sources. Each point is as large as its lamp
 * glares, but never smaller than a few pixels, so that far away it neither vanishes nor flickers. It fades with
 * the haze and with distance.
 */
import * as THREE from 'three';

export interface Lamp {
  at: readonly [number, number, number];
  color: THREE.Color;
  strength: number;
  /** Size of the glare, m. */
  size: number;
  /** Shines this way only (x, z of a unit vector); behind it shows `back`, or is dark. */
  axis?: readonly [number, number];
  back?: THREE.Color;
  /** Cosine of half the angle it shines over; 0 = the half circle. */
  sector?: number;
}

export interface LampStyle {
  /** Least size, pixels at 720 lines. */
  minPx: number;
  maxPx: number;
  /** Beyond this distance a lamp gets weaker, m. */
  fullTo_m: number;
}

/** Lamps shine farther through rain and cloud than things are seen: 1 = as in clear air, less = farther. One value for all. */
export const PIERCE = { value: 1 };

const VERTEX = `
attribute vec3 color,back;attribute vec3 kind;attribute vec2 axis;
uniform float uLevel,uScale,uHaze,uPierce,uMin,uMax,uFull;uniform vec3 uCam;
varying vec3 vC;varying float vSmall;
void main(){
  vec4 mv=modelViewMatrix*vec4(position,1.);
  float d=length(mv.xyz);
  // a little nearer than it is: the ground far away is coarser than the lamp's height above it
  mv.xyz*=1.-min(.02,d*4e-6)-.1/max(d,1.);
  gl_Position=projectionMatrix*mv;
  float px=kind.y*uScale/d,lo=uMin;
  gl_PointSize=clamp(px,lo,uMax);
  vSmall=1.-smoothstep(lo,lo*3.,px);
  float s=dot(normalize(uCam.xz-position.xz+1e-4),axis);
  float weak=pow(min(1.,uFull/d),.75),h=d*uHaze*uPierce;
  vC=mix(back,color,smoothstep(-.08,.12,s+kind.z))*kind.x*uLevel*weak*exp(-h*h*.6);
}`;
const FRAGMENT = `
varying vec3 vC;varying float vSmall;
void main(){
  float r=min(1.,length(gl_PointCoord-.5)*2.);
  float glare=(1.-smoothstep(.12,.42,r))*1.1+pow(1.-r,2.5)*.55;
  gl_FragColor=vec4(vC*mix(glare,1.-smoothstep(.55,1.,r),vSmall),1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Lamps {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly strength: THREE.BufferAttribute;

  constructor(name: string, lamps: readonly Lamp[], private readonly style: LampStyle) {
    const n = lamps.length;
    const p = new Float32Array(n * 3), c = new Float32Array(n * 3), b = new Float32Array(n * 3), k = new Float32Array(n * 3), a = new Float32Array(n * 2);
    const dark = new THREE.Color(0);
    lamps.forEach((l, i) => {
      p.set(l.at, i * 3);
      l.color.toArray(c, i * 3);
      (l.axis ? (l.back ?? dark) : l.color).toArray(b, i * 3);
      k.set([l.strength, l.size, -(l.sector ?? 0)], i * 3);
      a.set(l.axis ?? [0, 0], i * 2);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    g.setAttribute('back', new THREE.BufferAttribute(b, 3)); g.setAttribute('axis', new THREE.BufferAttribute(a, 2));
    g.setAttribute('kind', (this.strength = new THREE.BufferAttribute(k, 3)));
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uLevel: { value: 1 }, uScale: { value: 1 }, uHaze: { value: 0 }, uPierce: PIERCE, uMin: { value: 1 }, uMax: { value: 1 }, uFull: { value: style.fullTo_m }, uCam: { value: new THREE.Vector3() } },
      vertexShader: VERTEX, fragmentShader: FRAGMENT,
    }));
    this.points.name = name; this.points.frustumCulled = false; this.points.renderOrder = 4;
    this.setLevel(0);
  }

  /** All of them, 0 = off and not drawn. */
  setLevel(k: number): void {
    this.points.material.uniforms['uLevel']!.value = k;
    this.points.visible = k > 0;
  }

  /** One lamp, 0 .. 1 of its strength; for the few on the aircraft. */
  setLamp(i: number, k: number): void {
    if (this.strength.getX(i) === k) return;
    this.strength.setX(i, k); this.strength.needsUpdate = true;
  }

  /** Once per frame. `camera`: in the frame of the lamps; `height`: of the picture, pixels. */
  update(camera: THREE.Vector3, haze: number, fov_deg: number, height: number): void {
    const u = this.points.material.uniforms;
    (u['uCam']!.value as THREE.Vector3).copy(camera);
    u['uHaze']!.value = haze;
    // Zooming in enlarges the lamps, but not their least size.
    u['uScale']!.value = height / 2 / Math.tan((fov_deg * Math.PI) / 360);
    u['uMin']!.value = (this.style.minPx * height) / 720;
    u['uMax']!.value = (this.style.maxPx * height) / 720;
  }

  dispose(): void { this.points.removeFromParent(); this.points.geometry.dispose(); this.points.material.dispose(); }
}
