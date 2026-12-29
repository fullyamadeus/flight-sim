/**
 * Smoke, fire and flashes: soft pictures that face the camera, stretched along the way they were laid, all in one draw
 * call. Smoke covers what is behind it, fire adds its light, both with the same blending. Everything a puff does follows
 * from its age, so the processor only writes a puff once.
 * All values of the looks are ESTIMATED.
 */
import * as THREE from 'three';
import type { SmokeQuality } from '../Graphics';
import type { TimeLook } from '../data/timeOfDay';

export interface Puff {
  /** World frame, m; m/s, which the air soon takes away. */
  at: THREE.Vector3;
  velocity?: THREE.Vector3;
  /** Half of the stretch of the trail that it covers, m. */
  along?: THREE.Vector3;
  /** Radius at first, and growth with the square root of its age, m. */
  size: number; growth: number;
  life_s: number; opacity: number;
  /** It glows for so long, s. */
  heat_s?: number;
}
const PER = 16; // numbers per puff
/** The air stops a puff at this rate, 1/s. */
const DRAG = 0.9;

const VERTEX = `
attribute vec4 iAt,iMove,iForm,iAlong;uniform float uTime,uDensity,uPixel;
varying vec2 vM;varying vec4 vK;varying vec3 vG;
void main(){
  float age=uTime-iAt.w,k=age/iForm.z;
  gl_Position=vec4(2.,2.,2.,1.);
  if(age<0.||k>=1.)return;
  vec3 c=(modelMatrix*vec4(iAt.xyz+iMove.xyz*(1.-exp(-${DRAG.toFixed(1)}*age))/${DRAG.toFixed(1)},1.)).xyz,to=c-cameraPosition;
  float d=length(to);vec3 v=to/max(d,.01);
  float r=iForm.x+iForm.y*sqrt(age),hot=iAlong.w>0.?max(0.,1.-age/iAlong.w):0.;
  // fire glares: far away it keeps a size that one can see
  float seen=max(r,d*uPixel*(1.+3.*hot));
  vec3 a=iAlong.xyz-v*dot(iAlong.xyz,v);float h=length(a);
  vec3 u=h>.01?a/h:normalize(cross(v,vec3(.31,.2,.93))),w=cross(u,v);
  vM=vec2(position.x*seen,position.y*(seen+h));vG=vec3(seen,h,iMove.w);
  float fog=d*uDensity;
  // thinner with age, never thinner than a pixel, and gone right in front of the eye
  vK=vec4(iForm.w*(1.-k)*(1.-k)*mix(min(1.,r/seen),1.,hot)*smoothstep(.4,2.,d/r),hot,exp(-fog*fog),k);
  gl_Position=projectionMatrix*viewMatrix*vec4(c+w*vM.x+u*vM.y,1.);
}`;
const FRAGMENT = (detail: number): string => `
uniform vec3 uLight,uFog;varying vec2 vM;varying vec4 vK;varying vec3 vG;
float hash(vec2 p){return fract(sin(dot(p,vec2(12.99,78.23)))*43758.5);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);}
void main(){
  float e=length(vec2(vM.x,max(0.,abs(vM.y)-vG.y)))/vG.x,a=1.-smoothstep(.1,1.,e);
  ${detail > 0 ? `vec2 p=vM/vG.x*1.6+vG.z*37.;float n=noise(p);${detail > 1 ? 'n=n*.65+.35*noise(p*2.7+9.);' : ''}a*=smoothstep(.0,.75,n+.55*(1.-e));` : ''}
  a*=vK.x;if(a<.004)discard;
  float f=vK.y*vK.y*(1.-.5*e);
  vec3 smoke=mix(uFog,uLight*(.75+.25*(1.-e)),vK.z),fire=mix(vec3(1.,.20,.03),vec3(1.,.66,.26),clamp(vK.y*1.5-.35-.5*e,0.,1.))*1.6;
  gl_FragColor=vec4(mix(smoke,fire,min(1.,f*2.)),1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  a*=mix(1.,vK.z,min(1.,f*2.));
  gl_FragColor=vec4(gl_FragColor.rgb*a,a*(1.-.8*min(1.,f*2.)));
}`;

export class Smoke {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  /** Seconds, on the clock of what smokes. */
  time = 0;
  private readonly data: Float32Array;
  private readonly buffer: THREE.InstancedInterleavedBuffer;
  private readonly anchor = new THREE.Vector3();
  private next = 0;

  /** `fixed`: places that are written anew in every frame, for a fire that stays with what burns; drawn last. */
  constructor(private readonly q: SmokeQuality, fixed: number) {
    const n = q.puffs + fixed, g = new THREE.InstancedBufferGeometry();
    this.data = new Float32Array(n * PER);
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, PER).setUsage(THREE.DynamicDrawUsage);
    ['iAt', 'iMove', 'iForm', 'iAlong'].forEach((name, i) => g.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    g.instanceCount = n;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uTime: { value: 0 }, uDensity: { value: 0 }, uPixel: { value: 0 }, uLight: { value: new THREE.Color() }, uFog: { value: new THREE.Color() } },
      vertexShader: VERTEX, fragmentShader: FRAGMENT(q.detail),
    }));
    this.mesh.name = 'smoke'; this.mesh.frustumCulled = false; this.mesh.renderOrder = 6;
    this.reset(this.anchor);
  }

  /** No puffs any more. `near`: a place near those to come: they are kept relative to it, so that they stay exact. */
  reset(near: THREE.Vector3): void {
    this.anchor.copy(near).round();
    for (let i = 0; i < this.data.length; i += PER) { this.data.fill(0, i, i + PER); this.data[i + 3] = -1e6; this.data[i + 10] = 1; }
    this.next = 0; this.buffer.needsUpdate = true;
  }

  /** The oldest makes room for it. `born`: on the clock of `time`. */
  add(p: Puff, born = this.time): void {
    this.write(this.next, p, born, (this.next * 0.618) % 1);
    this.next = (this.next + 1) % this.q.puffs;
  }
  /** One of the fixed places. */
  put(i: number, p: Puff, born: number, seed: number): void { this.write(this.q.puffs + i, p, born, seed); }

  private write(i: number, p: Puff, born: number, seed: number): void {
    const { anchor: o, data } = this, { at, velocity: v, along: a } = p, k = i * PER;
    data[k] = at.x - o.x; data[k + 1] = at.y - o.y; data[k + 2] = at.z - o.z; data[k + 3] = born;
    data[k + 4] = v?.x ?? 0; data[k + 5] = v?.y ?? 0; data[k + 6] = v?.z ?? 0; data[k + 7] = seed;
    data[k + 8] = p.size; data[k + 9] = p.growth; data[k + 10] = p.life_s; data[k + 11] = p.opacity;
    data[k + 12] = a?.x ?? 0; data[k + 13] = a?.y ?? 0; data[k + 14] = a?.z ?? 0; data[k + 15] = p.heat_s ?? 0;
    this.buffer.needsUpdate = true;
  }

  /** Once per frame. `albedo`: how much of the light on it the smoke gives back. */
  update(toLocal: (world: THREE.Vector3, out: THREE.Vector3) => THREE.Vector3, look: TimeLook, density: number, fov_deg: number, height: number, albedo: number): void {
    const u = this.mesh.material.uniforms, { hemisphere: h, ambient: a, light: l } = look;
    toLocal(this.anchor, this.mesh.position);
    u['uTime']!.value = this.time; u['uDensity']!.value = density;
    u['uPixel']!.value = Math.tan((fov_deg * Math.PI) / 360) / (height / 2) * 0.8;
    (u['uLight']!.value as THREE.Color).copy(h.sky).multiplyScalar(h.intensity * 0.5).add(tmp.copy(a.color).multiplyScalar(a.intensity * 0.5)).add(tmp.copy(l.color).multiplyScalar(l.intensity * 0.25)).multiplyScalar(albedo);
    (u['uFog']!.value as THREE.Color).copy(look.horizon);
  }
  dispose(): void { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
const tmp = new THREE.Color();
