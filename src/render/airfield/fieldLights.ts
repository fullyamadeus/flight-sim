/**
 * The lights of Damgarten at dawn, dusk and night: which lamps there are, the light that the flood lights throw on
 * the ground and on what stands there, and lit windows. The last two are painted in the shaders of the airfield's
 * own materials from one small picture; there are no light sources.
 */
import * as THREE from 'three';
import type { AirfieldLights } from '../../data/airfieldLights';
import { Lamps, type Lamp } from '../Lamps';
import { WetLamps, wetPuddle, wetUniform } from './WetLamps';

type Box = { x0: number; z0: number; w: number; h: number };
interface PoolAt { x: number; z: number; from: [number, number]; radius: number; strength: number }
/** Size of one dot of the light picture, m. */
const DOT = 4;
const heading = (deg: number): [number, number] => [Math.sin((deg * Math.PI) / 180), -Math.cos((deg * Math.PI) / 180)];

function pools(l: AirfieldLights): PoolAt[] {
  const at = (x: number, z: number, deg: number, p: { distance_m: number; radius_m: number; strength: number }): PoolAt => {
    const [dx, dz] = heading(deg);
    return { x: x + dx * p.distance_m, z: z + dz * p.distance_m, from: [x, z], radius: p.radius_m, strength: p.strength };
  };
  return [...l.fixtures.flood.map(([x, , z, deg]) => at(x, z, deg, l.pool)), ...l.standMasts.at.map((m) => at(m.x, m.z, m.heading, l.standMasts))];
}

/** Flood light at a point: strength 0 .. 1, and the direction it comes from (x, z; short where it comes from all sides). */
export function floodAt(l: AirfieldLights, x: number, z: number, list = pools(l)): { k: number; dx: number; dz: number } {
  let k = 0, dx = 0, dz = 0;
  for (const p of list) {
    const r2 = ((x - p.x) ** 2 + (z - p.z) ** 2) / p.radius ** 2;
    if (r2 > 6) continue;
    const s = p.strength * Math.exp(-r2), ex = p.from[0] - x, ez = p.from[1] - z, d = Math.hypot(ex, ez) || 1;
    k += s; dx += (ex / d) * s; dz += (ez / d) * s;
  }
  return k > 0 ? { k: Math.min(1, k), dx: dx / k, dz: dz / k } : { k: 0, dx: 0, dz: 0 };
}

/** Uniforms shared by everything that the lights reach. */
export const lampUniforms = { uLamps: { value: 0 } };
/** Wet ground: how wet, the sky that is mirrored in it, and the noise that makes puddles. */
export const wetUniforms = { ...wetUniform, uWetSky: { value: new THREE.Color() }, uWetHigh: { value: new THREE.Color() }, tPuddle: wetPuddle };
/** Warm white of the flood lights, and how bright their brightest spot is. */
export const FLOOD_LIGHT = new THREE.Color(0xffdcaa).multiplyScalar(0.55);

/**
 * Windows of the wall texture (trim.jpg): plaster and brick walls with four windows side by side. About one in four
 * is lit. `cell` is a vec3 that tells buildings and storeys apart.
 */
export const LIT_WINDOWS = `
vec3 litWindow(vec2 uv,vec3 cell,vec3 paint){
  float px=uv.x*4.,py=uv.y*2048.,fx=fract(px)*256.;
  if(py<40.||py>318.||(py>132.&&py<226.)||fx<76.||fx>184.)return vec3(0.);
  float h=fract(sin(dot(vec4(floor(px),cell),vec4(12.99,78.23,37.72,93.99)))*43758.5453);
  float glass=1.-smoothstep(.12,.3,max(paint.r,paint.g));
  return step(.74,h)*glass*mix(vec3(.95,.58,.24),vec3(.80,.72,.52),fract(h*37.));
}`;

/** One small picture: strength of the flood light, and the direction it comes from. */
export class FieldLight {
  readonly map: THREE.DataTexture;
  readonly lamps: Lamps;
  /** Medium and High: lamps and windows mirrored in wet concrete. */
  readonly mirrored: WetLamps | null;
  /** The light stands beside the start stand: there only while the lamps are on. */
  stands: THREE.Object3D | null = null;
  private readonly list: PoolAt[];
  private readonly uniforms: Record<string, THREE.IUniform>;

  /** `paved`: is this place concrete; `windows`: lit walls to be mirrored as well, or null for no mirroring. */
  constructor(private readonly l: AirfieldLights, box: Box, paved: (x: number, z: number) => boolean = () => true, windows: readonly Lamp[] | null = null) {
    this.list = pools(l);
    const w = Math.ceil(box.w / DOT), h = Math.ceil(box.h / DOT), d = new Uint8Array(w * h * 4);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const f = floodAt(l, box.x0 + (i + 0.5) * DOT, box.z0 + (j + 0.5) * DOT, this.list);
      d.set([f.k * 255, (f.dx * 0.5 + 0.5) * 255, (f.dz * 0.5 + 0.5) * 255, windows && paved(box.x0 + (i + 0.5) * DOT, box.z0 + (j + 0.5) * DOT) ? 255 : 0], (j * w + i) * 4);
    }
    this.map = new THREE.DataTexture(d, w, h);
    this.map.minFilter = this.map.magFilter = THREE.LinearFilter; this.map.needsUpdate = true;
    this.uniforms = { ...lampUniforms, tFlood: { value: this.map }, uFloodBox: { value: new THREE.Vector4(box.x0, box.z0, 1 / (w * DOT), 1 / (h * DOT)) }, uFloodLight: { value: FLOOD_LIGHT } };
    const list = this.lampList();
    this.mirrored = windows ? new WetLamps([...list, ...windows], this.map, this.uniforms['uFloodBox']!.value as THREE.Vector4) : null;
    this.lamps = new Lamps('fieldLamps', list, { minPx: 2.4, maxPx: 60, fullTo_m: 1500 });
  }

  at(x: number, z: number): { k: number; dx: number; dz: number } { return floodAt(this.l, x, z, this.list); }

  /** Adds the flood light to a Lambert material of the airfield; `flat`: ground, `windows`: walls. The position is in the airfield frame. */
  apply(s: { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string }, kind: 'paved' | 'grass' | 'things'): void {
    Object.assign(s.uniforms, this.uniforms);
    const things = kind === 'things';
    if (!things) {
      // Wet: darker, and at a flat angle a mirror of the sky, most of all in the puddles.
      Object.assign(s.uniforms, wetUniforms);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uWet;uniform vec4 uFloodScale;uniform vec3 uWetSky,uWetHigh;uniform sampler2D tPuddle;')
        .replace('#include <alphamap_fragment>', `#include <alphamap_fragment>\nif(uWet>0.)diffuseColor.rgb*=1.-${kind === 'paved' ? '.46' : '.22'}*uWet;`)
        .replace('#include <opaque_fragment>', kind === 'paved' ? `if(uWet>0.){
          vec2 at=vFlood/uFloodScale.zw;float nv=clamp(dot(normalize(vViewPosition),normal),0.,1.),pool=smoothstep(.42,.66,texture2D(tPuddle,at/83.).a*.6+texture2D(tPuddle,at/19.).a*.4);
          float fr=(.03+.80*pow(1.-nv,4.))*mix(.42,1.,pool);
          outgoingLight=mix(outgoingLight,mix(uWetSky,uWetHigh,nv),fr*uWet);}
        #include <opaque_fragment>` : '#include <opaque_fragment>');
      s.uniforms['uFloodScale'] = this.uniforms['uFloodBox']!;
    }
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nuniform vec4 uFloodBox;varying vec2 vFlood;${things ? 'varying vec3 vAt,vUp;' : ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        ${things ? `vec4 fp=vec4(transformed,1.);vec3 fn=objectNormal;
        #ifdef USE_INSTANCING
        fp=instanceMatrix*fp;fn=mat3(instanceMatrix)*fn;
        #endif
        vAt=fp.xyz;vUp=fn;` : 'vec4 fp=vec4(transformed,1.);'}
        vFlood=(fp.xz-uFloodBox.xy)*uFloodBox.zw;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uLamps;uniform sampler2D tFlood;uniform vec3 uFloodLight;varying vec2 vFlood;${things ? `varying vec3 vAt,vUp;${LIT_WINDOWS}` : ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if(uLamps>0.){
          vec3 fl=texture2D(tFlood,vFlood).rgb;
          ${things ? `vec3 to=vec3(fl.g*2.-1.,.5,fl.b*2.-1.);
          totalEmissiveRadiance+=diffuseColor.rgb*uFloodLight*(uLamps*fl.r*(.22+.95*max(dot(normalize(vUp),normalize(to)),0.)));
          totalEmissiveRadiance+=uLamps*litWindow(vMapUv,vec3(floor(vAt.y/3.05),floor(vAt.xz/45.)),diffuseColor.rgb);` : 'totalEmissiveRadiance+=diffuseColor.rgb*uFloodLight*(uLamps*fl.r);'}
        }`);
  }

  private lampList(): Lamp[] {
    const { l } = this, c = Object.fromEntries(Object.entries(l.colors).map(([k, v]) => [k, new THREE.Color(v)])) as Record<keyof AirfieldLights['colors'], THREE.Color>;
    const { fixtures: f, strength: s, size_m: z } = l, out: Lamp[] = [];
    for (const at of f.runwayEdge) out.push({ at, color: c.edge, strength: s.edge, size: z.edge });
    // One lamp, two colours: green for who comes in over it, red for who runs towards the end.
    const [a, b] = [f.runwayEdge[0]!, f.runwayEdge[f.runwayEdge.length - 2]!], len = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const along: [number, number] = [(b[0] - a[0]) / len, (b[2] - a[2]) / len];
    const both = (list: readonly [number, number, number][], sign: 1 | -1): void => {
      for (const at of list) out.push({ at, color: c.threshold, back: c.end, strength: s.threshold, size: z.threshold, axis: [along[0] * sign, along[1] * sign] });
    };
    both(f.threshold07, -1); both(f.threshold25, 1);
    for (const at of f.taxi) out.push({ at, color: c.taxi, strength: s.taxi, size: z.taxi });
    // Three lamps on the cross bar of each pole.
    for (const [x, y, w] of f.approach) for (const k of [-0.6, 0, 0.6]) out.push({ at: [x - along[1] * k, y, w + along[0] * k], color: c.approach, strength: s.approach, size: z.approach });
    const flood = (x: number, y: number, w: number, deg: number, reach: number): void => {
      const [dx, dz] = heading(deg);
      for (const k of [-0.95, 0.95]) out.push({ at: [x - dz * k + dx * 0.45, y, w + dx * k + dz * 0.45], color: c.flood, strength: s.flood, size: z.flood * reach, axis: [dx, dz] });
    };
    for (const [x, y, w, deg] of f.flood) {
      flood(x, y - 0.2, w, deg, 1);
      out.push({ at: [x, l.tops_m.mast, w], color: c.obstruction, strength: s.obstruction, size: z.obstruction });
    }
    for (const m of l.standMasts.at) flood(m.x, l.standMasts.height_m + 0.1, m.z, m.heading, 0.6);
    for (const at of [l.tops_m.tower, l.tops_m.radar]) out.push({ at, color: c.obstruction, strength: s.obstruction, size: z.obstruction });
    return out;
  }

  level = 0;
  setLevel(k: number): void { lampUniforms.uLamps.value = k; this.lamps.setLevel(k); this.level = k; if (this.stands) this.stands.visible = k > 0; }
  dispose(): void { this.map.dispose(); this.lamps.dispose(); this.mirrored?.dispose(); }
}

/** The two portable light stands of the start stand: pole, bar and two lamps each, one mesh. */
export function standMasts(l: AirfieldLights): THREE.BufferGeometry {
  const p: number[] = [], n: number[] = [], c: number[] = [], u: number[] = [];
  const add = (g: THREE.BufferGeometry, m: THREE.Matrix4, col: [number, number, number]): void => {
    const q = g.toNonIndexed().applyMatrix4(m), a = q.getAttribute('position'), b = q.getAttribute('normal');
    for (let i = 0; i < a.count; i++) { p.push(a.getX(i), a.getY(i), a.getZ(i)); n.push(b.getX(i), b.getY(i), b.getZ(i)); c.push(...col); u.push(0.5, 0.95); } // the white part of trim.jpg
    g.dispose(); q.dispose();
  };
  const H = l.standMasts.height_m;
  for (const m of l.standMasts.at) {
    const at = new THREE.Matrix4().makeRotationY((-m.heading * Math.PI) / 180).setPosition(m.x, 0, m.z);
    const part = (g: THREE.BufferGeometry, x: number, y: number, z: number, col: [number, number, number]): void => add(g, at.clone().multiply(new THREE.Matrix4().makeTranslation(x, y, z)), col);
    part(new THREE.CylinderGeometry(0.06, 0.1, H, 6), 0, H / 2, 0, [0.35, 0.36, 0.34]);
    part(new THREE.BoxGeometry(2.4, 0.09, 0.09), 0, H, 0, [0.2, 0.21, 0.2]);
    part(new THREE.BoxGeometry(1, 0.35, 1), 0, 0.17, 0, [0.4, 0.4, 0.38]);
    for (const x of [-0.95, 0.95]) { part(new THREE.BoxGeometry(0.5, 0.4, 0.28), x, H + 0.1, -0.12, [0.16, 0.17, 0.17]); part(new THREE.BoxGeometry(0.42, 0.32, 0.03), x, H + 0.1, -0.27, [0.9, 0.9, 0.84]); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
  return g;
}
