/**
 * The clouds one can fly over and through. A closed layer has one relief of its top, laid round the camera; its
 * underside is painted by the sky (Atmosphere). Single clouds are heaps of soft pictures that face the camera.
 * No ray marching and no pass of its own: inside a cloud the ordinary haze of the scene closes in.
 */
import * as THREE from 'three';
import type { CloudLayer } from '../data/weather';
import type { TimeLook } from '../data/timeOfDay';
import type { WeatherQuality } from '../Graphics';
import { hash } from '../world/Scatter';
import type { CloudNoise } from './cloudNoise';
import { NOISE_N, SLOPE } from './cloudNoise';

const f = (n: number): string => n.toFixed(1);
/** Tiles of the relief, m: large shapes and heads. Not multiples of each other, so that no pattern shows. */
const LARGE = 23_500, SMALL = 5_300;
const SHARE = 0.6;
const TONE = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';

/** The top of a closed layer. */
class Deck {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private amp = 100;
  private top = 0;

  constructor(private readonly noise: CloudNoise, q: WeatherQuality['deck'], reach: number, flash: { col: THREE.IUniform; dir: THREE.IUniform }) {
    const near = 30, k = (reach / near) ** (1 / q.rings), p: number[] = [], ix: number[] = [];
    for (let r = 0; r <= q.rings; r++) for (let s = 0; s < q.sectors; s++) {
      const a = ((s + (r % 2) / 2) / q.sectors) * 2 * Math.PI, d = r === 0 ? 0 : near * k ** r;
      p.push(Math.cos(a) * d, Math.max(d * (k - 1), (d * 2 * Math.PI) / q.sectors), Math.sin(a) * d);
      if (r < q.rings) { const n = (s + 1) % q.sectors, o = r * q.sectors, u = o + q.sectors; ix.push(o + s, o + n, u + s, o + n, u + n, u + s); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, side: THREE.DoubleSide,
      uniforms: { tCloud: { value: noise.map }, uAt: { value: new THREE.Vector2() }, uTop: { value: new THREE.Vector2() }, uSky: { value: new THREE.Color() }, uSun: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3() }, uFog: { value: new THREE.Color() }, uDensity: { value: 0 }, uFlashCol: flash.col, uFlashDir: flash.dir },
      vertexShader: `uniform sampler2D tCloud;uniform vec2 uAt,uTop;varying vec3 vP;varying vec2 vW;varying float vH;
        float h(vec2 w,float s){return ${f(SHARE)}*textureLod(tCloud,w/${f(LARGE)},log2(max(1.,s*${f(NOISE_N)}/${f(LARGE)}))).r+${f(1 - SHARE)}*textureLod(tCloud,w/${f(SMALL)},log2(max(1.,s*${f(NOISE_N)}/${f(SMALL)}))).r;}
        void main(){vW=position.xz+uAt;vH=h(vW,position.y);vec3 p=vec3(position.x,uTop.x-uTop.y*(1.-vH),position.z);
        vec4 mv=viewMatrix*modelMatrix*vec4(p,1.);vP=(modelMatrix*vec4(p,1.)).xyz-cameraPosition;gl_Position=projectionMatrix*mv;}`,
      fragmentShader: `uniform sampler2D tCloud;uniform vec2 uTop;uniform vec3 uSky,uSun,uSunDir,uFog,uFlashCol,uFlashDir;uniform float uDensity;varying vec3 vP;varying vec2 vW;varying float vH;
        void main(){float d=length(vP);
        vec4 a=texture2D(tCloud,vW/${f(LARGE)}),b=texture2D(tCloud,vW/${f(SMALL)}),e=texture2D(tCloud,vW/1710.);
        vec2 s=(${f(SHARE)}*(a.gb-.5)/${f(LARGE)}+${f(1 - SHARE)}*(b.gb-.5)/${f(SMALL)})*(uTop.y/${SLOPE})*1.9+.10*(e.gb-.5)/1710.*(uTop.y/${SLOPE})*exp(-d/3500.);
        vec3 n=normalize(vec3(-s.x,1.,-s.y));
        float hh=${f(SHARE)}*a.r+${f(1 - SHARE)}*b.r,sun=max(0.,(dot(n,uSunDir)+.12)/1.12),deep=smoothstep(.15,.75,hh);
        vec3 c=uSky*(.55+.6*deep)*(.7+.3*n.y)+uSun*sun*sun*(.55+.62*deep);
        c+=uFlashCol*exp(-1.8*(1.-dot(normalize(vP),uFlashDir)));
        float h=d*uDensity;c=mix(uFog,c,exp(-h*h));
        gl_FragColor=vec4(c,smoothstep(12.,130.,d));${TONE}}`,
    }));
    this.mesh.name = 'cloudDeck'; this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 2;
  }

  set(c: CloudLayer): void { this.top = c.top_m; this.amp = 330 + 700 * c.torn; }
  /** Height of the top above the sea at a place in the frame of the drifting clouds. */
  topAt(x: number, z: number): number {
    return this.top - this.amp * (1 - (SHARE * this.noise.at(x / LARGE, z / LARGE) + (1 - SHARE) * this.noise.at(x / SMALL, z / SMALL)));
  }
  update(x: number, z: number, camera: THREE.Vector3, originY: number, t: TimeLook, density: number): void {
    const u = this.mesh.material.uniforms, m = LARGE * SMALL;
    this.mesh.position.set(camera.x, -originY, camera.z);
    u['uAt']!.value.set(((x % m) + m) % m, ((z % m) + m) % m); u['uTop']!.value.set(this.top, this.amp); u['uDensity']!.value = density;
    light(u, t);
  }
  dispose(): void { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}

/** Light on white cloud: from the sky, and from the sun or moon. Clouds scatter more forward than chalk, hence a little over 1/pi. */
function light(u: Record<string, THREE.IUniform>, t: TimeLook): void {
  u['uSky']!.value.copy(t.hemisphere.sky).multiplyScalar(t.hemisphere.intensity * 0.42).add(tmp.copy(t.ambient.color).multiplyScalar(t.ambient.intensity * 0.42)).add(tmp.copy(t.glow).multiplyScalar(0.12));
  u['uSun']!.value.copy(t.light.color).multiplyScalar(t.light.intensity * 0.3); u['uSunDir']!.value.copy(t.toLight); u['uFog']!.value.copy(t.horizon);
}
const tmp = new THREE.Color();

interface Puff { x: number; y: number; z: number; size: number; tile: number; shade: number; fade: number }
/** One place in so many may hold a cloud; its middle lies anywhere in the cell. */
const CELL = 4200, COVER = 0.52;
/** Clouds in the frame of the drifting air, always the same ones. */
export function cloudOf(ix: number, iz: number, c: CloudLayer): { x: number; z: number; half: number; top: number } | null {
  if (hash(ix, iz, 1) > COVER) return null;
  const half = 550 + 950 * hash(ix, iz, 2) ** 1.4;
  return { x: (ix + 0.2 + 0.6 * hash(ix, iz, 3)) * CELL, z: (iz + 0.2 + 0.6 * hash(ix, iz, 4)) * CELL, half, top: c.base_m + (c.top_m - c.base_m) * (0.42 + 0.58 * hash(ix, iz, 5) * Math.min(1, half / 1000)) };
}
/** The heap a cloud is made of: a flat floor of puffs, and heads above its middle. `k`: which one, of `n`. */
function puffOf(ix: number, iz: number, k: number, n: number, c: CloudLayer, o: { x: number; z: number; half: number; top: number }, out: Puff): Puff {
  const floor = k < n * 0.55, a = 2.4 * k + 6.28 * hash(ix, iz, 10 + k), r = o.half * Math.sqrt((k % Math.ceil(n * 0.55)) / (n * 0.55)) * (floor ? 0.8 : 0.42);
  const size = o.half * (floor ? 0.62 : 0.55) * (0.8 + 0.4 * hash(ix, iz, 40 + k)), up = floor ? 0.15 * hash(ix, iz, 70 + k) : 0.35 + 0.5 * hash(ix, iz, 70 + k);
  out.x = o.x + Math.cos(a) * r; out.z = o.z + Math.sin(a) * r; out.y = c.base_m + size * 0.42 + (o.top - c.base_m - size * 0.75) * up;
  out.size = size; out.tile = Math.floor(4 * hash(ix, iz, 100 + k)); out.shade = up; out.fade = 1;
  return out;
}
const PER = 8; // numbers per picture: place, size, tile, shade, fade, half height

/** Scattered cumulus. */
class Heaps {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly data: Float32Array;
  private readonly buffer: THREE.InstancedInterleavedBuffer;
  private readonly most: number;
  private readonly at = new THREE.Vector3(Infinity, 0, 0);
  private readonly base = new THREE.Vector2();
  private layer: CloudLayer | null = null;

  constructor(private readonly q: WeatherQuality['heaps'], atlas: THREE.Texture) {
    const cells = (r: number): number => Math.ceil((Math.PI * (r + CELL) ** 2) / CELL ** 2);
    this.most = Math.ceil(cells(q.puffReach_m * 1.2) * COVER * 1.3) * q.puffs + cells(q.reach_m);
    this.data = new Float32Array(this.most * PER);
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, PER).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iAt', new THREE.InterleavedBufferAttribute(this.buffer, 4, 0)); g.setAttribute('iKind', new THREE.InterleavedBufferAttribute(this.buffer, 4, 4));
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { tAtlas: { value: atlas }, uSky: { value: new THREE.Color() }, uSun: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3() }, uFog: { value: new THREE.Color() }, uDensity: { value: 0 } },
      // Upright pictures turned to the camera; those near and steep above or below lean with the view.
      vertexShader: `attribute vec4 iAt,iKind;uniform float uDensity;varying vec2 vU;varying vec4 vK;varying vec3 vR,vT,vN;
        void main(){vec3 c=(modelMatrix*vec4(iAt.xyz,1.)).xyz,to=c-cameraPosition;float d=length(to);vec3 v=to/max(d,1.);
        vec3 r=normalize(cross(v,vec3(0.,1.,0.))+vec3(1e-4,0.,0.)),u=cross(r,v);if(iKind.x>3.5)u=vec3(0.,1.,0.);
        vR=r;vT=u;vN=-v;
        vec3 p=c+r*position.x*iAt.w+u*position.y*iKind.w;
        float t=iKind.x;vU=vec2((mod(t,4.)+position.x*.496+.5)/4.,(1.-floor(t/4.)+position.y*.496+.5)/2.);
        float h=d*uDensity;vK=vec4(iKind.y,iKind.z*smoothstep(.12,.85,d/iAt.w),exp(-h*h),position.y*.5+.5);
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);if(vK.y<.004)gl_Position=vec4(2.,2.,2.,1.);}`,
      fragmentShader: `uniform sampler2D tAtlas;uniform vec3 uSky,uSun,uSunDir,uFog;varying vec2 vU;varying vec4 vK;varying vec3 vR,vT,vN;
        void main(){vec4 t=texture2D(tAtlas,vU);float a=t.a*vK.y;if(a<.01)discard;
        vec2 s=(t.rg*2.-1.)*.8;vec3 n=normalize(vR*s.x+vT*s.y+vN*sqrt(max(.05,1.-dot(s,s))));
        float up=clamp(vK.x*.75+vK.w*.4,0.,1.),sun=max(0.,(dot(n,uSunDir)+.45)/1.45);
        float through=.35*pow(max(0.,dot(-vN,uSunDir)),6.)*(1.-t.a*.8);
        vec3 c=uSky*(.45+.75*up)*(.6+.6*t.b)+uSun*(sun*(.30+.75*up)*(.55+.6*t.b)+through);
        gl_FragColor=vec4(mix(uFog,c,vK.z),a);${TONE}}`,
    }));
    this.mesh.name = 'clouds'; this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 3;
  }

  set(c: CloudLayer): void { this.layer = c; this.at.setX(Infinity); }

  /** How deep a point is in a cloud, 0 .. 1. Place in the frame of the drifting clouds. */
  inside(x: number, y: number, z: number): number {
    const c = this.layer; if (!c || y < c.base_m - 200 || y > c.top_m + 200) return 0;
    let most = 0;
    this.near(x, z, CELL, (o, ix, iz) => {
      if (Math.hypot(o.x - x, o.z - z) > o.half * 1.7) return;
      for (let k = 0; k < this.q.puffs; k++) {
        const p = puffOf(ix, iz, k, this.q.puffs, c, o, one), d = Math.hypot(p.x - x, (p.y - y) * 1.15, p.z - z) / p.size;
        if (d < 0.78) { const t = Math.min(1, (0.78 - d) / 0.3); most = Math.max(most, t * t * (3 - 2 * t)); }
      }
    });
    return most;
  }

  private near(x: number, z: number, r: number, f: (o: { x: number; z: number; half: number; top: number }, ix: number, iz: number) => void): void {
    for (let iz = Math.floor((z - r) / CELL); iz <= Math.floor((z + r) / CELL); iz++) for (let ix = Math.floor((x - r) / CELL); ix <= Math.floor((x + r) / CELL); ix++) {
      const o = cloudOf(ix, iz, this.layer!); if (o) f(o, ix, iz);
    }
  }

  /** (x, z): camera in the frame of the clouds. */
  update(x: number, y: number, z: number, camera: THREE.Vector3, originY: number, t: TimeLook, density: number): void {
    const { layer, at, base } = this; if (!layer) return;
    if (!(Math.hypot(at.x - x, at.y - y, at.z - z) < 90)) { at.set(x, y, z); this.fill(x, y, z); }
    this.mesh.position.set(camera.x + base.x - x, -originY, camera.z + base.y - z);
    const u = this.mesh.material.uniforms; light(u, t); u['uDensity']!.value = density;
  }

  private readonly list: Puff[] = [];
  /** Works out all pictures anew, far ones first. */
  private fill(x: number, y: number, z: number): void {
    const { q, layer, list } = this, c = layer!; let n = 0;
    const next = (): Puff => (list[n] ??= { ...one }, list[n++]!);
    const near = q.puffReach_m, soft = near * 0.2;
    this.near(x, z, q.reach_m, (o, ix, iz) => {
      const d = Math.hypot(o.x - x, o.z - z); if (d > q.reach_m) return;
      const heap = 1 - Math.min(1, Math.max(0, (d - near) / soft));
      if (heap > 0) for (let k = 0; k < q.puffs; k++) puffOf(ix, iz, k, q.puffs, c, o, next()).fade = heap;
      if (heap < 1) { const p = next(), h = (o.top - c.base_m) * 0.5; p.x = o.x; p.z = o.z; p.size = o.half * 1.35; p.tile = 4 + Math.floor(4 * hash(ix, iz, 9)); p.y = c.base_m + h * 0.95; p.shade = -h * 1.55; p.fade = (1 - heap) * Math.min(1, (q.reach_m - d) / 6000); }
    });
    list.length = Math.max(list.length, n);
    const order = Array.from({ length: n }, (_, i) => i), far = list.slice(0, n).map((p) => (p.x - x) ** 2 + (p.y - y) ** 2 + (p.z - z) ** 2);
    order.sort((a, b) => far[b]! - far[a]!);
    this.base.set(Math.round(x), Math.round(z));
    const count = Math.min(n, this.most);
    order.slice(n - count).forEach((i, k) => {
      const p = list[i]!, whole = p.tile > 3;
      this.data.set([p.x - this.base.x, p.y, p.z - this.base.y, p.size, p.tile, whole ? 0.5 : p.shade, p.fade, whole ? -p.shade : p.size * 0.85], k * PER);
    });
    this.buffer.clearUpdateRanges(); this.buffer.addUpdateRange(0, count * PER); this.buffer.needsUpdate = true;
    this.mesh.geometry.instanceCount = count;
  }
  dispose(): void { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
const one: Puff = { x: 0, y: 0, z: 0, size: 1, tile: 0, shade: 0, fade: 1 };

export class Clouds {
  readonly group = new THREE.Group();
  private readonly deck: Deck;
  private readonly heaps: Heaps;
  private layer: CloudLayer | null = null;

  constructor(readonly noise: CloudNoise, atlas: THREE.Texture, q: WeatherQuality, viewDistance: number, flash: { col: THREE.IUniform; dir: THREE.IUniform }) {
    this.deck = new Deck(noise, q.deck, viewDistance * 1.1, flash); this.heaps = new Heaps(q.heaps, atlas);
    this.group.name = 'weatherClouds'; this.group.add(this.deck.mesh, this.heaps.mesh);
  }
  get objects(): THREE.Object3D[] { return [this.deck.mesh, this.heaps.mesh]; }

  set(c: CloudLayer | null): void { this.layer = c; if (c?.closed) this.deck.set(c); else if (c) this.heaps.set(c); this.deck.mesh.visible = this.heaps.mesh.visible = false; }

  /** Height of the cloud top here. (x, z) in the frame of the clouds. */
  topAt(x: number, z: number): number { return !this.layer ? 0 : this.layer.closed ? this.deck.topAt(x, z) : this.layer.top_m; }
  inside(x: number, y: number, z: number): number { return this.layer && !this.layer.closed ? this.heaps.inside(x, y, z) : 0; }

  /** `y`: height of the camera above the sea; `camera`: its place in the scene. */
  update(x: number, y: number, z: number, camera: THREE.Vector3, originY: number, t: TimeLook, density: number): void {
    const c = this.layer; if (!c) return;
    this.deck.mesh.visible = c.closed && y > this.deck.topAt(x, z) - 150; this.heaps.mesh.visible = !c.closed;
    if (this.deck.mesh.visible) this.deck.update(x, z, camera, originY, t, density);
    else if (!c.closed) this.heaps.update(x, y, z, camera, originY, t, density);
  }
  dispose(): void { this.group.removeFromParent(); this.deck.dispose(); this.heaps.dispose(); this.noise.map.dispose(); }
}
