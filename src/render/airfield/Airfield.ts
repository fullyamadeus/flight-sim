/**
 * Damgarten. Everything is in the airfield frame: x east, y up, z south, metres, surface at y = 0.
 * Put `group` at the airfield's place in the world; it has no rotation.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { AirfieldQuality } from '../../Graphics';
import type { AirfieldLayout, AirfieldObject } from '../../data/airfield';
import type { CrewState } from '../../sim/standCrew';
import { AIRFIELD_LIGHTS } from '../../data/airfieldLights';
import type { Lamp } from '../Lamps';
import { FieldLight, standMasts } from './fieldLights';

type AirfieldData = Pick<AirfieldLayout, 'starts' | 'objects' | 'macro'>;
const FILES = import.meta.glob<string>(['../../../data/airfields/damgarten/*.{glb,jpg,png}', '../../../data/airfields/damgarten/trees.json'], { query: '?url', import: 'default', eager: true });
const fileUrl = (name: string): string => FILES[`../../../data/airfields/damgarten/${name}`]!;
/** Positions on the parked aircraft in its own frame: x right, y up from the ground, z back, from the stand point. */
export interface AircraftPoints { mainWheels: [number, number][]; ladder: [number, number]; powerSocket: [number, number, number] }

/** For the mirroring of lamps in wet ground: where it is paved, and lit walls. */
export interface WetGround { paved: (x: number, z: number) => boolean; windows: Lamp[] }

type Kind = 'vehicle' | 'crew' | 'aircraft' | 'prop';
const kindOf = (m: string): Kind => (m.startsWith('crew') ? 'crew' : m === 'mig' ? 'aircraft' : /^(ural|uaz)/.test(m) ? 'vehicle' : 'prop');
const UP = new THREE.Vector3(0, 1, 0);
/** Heading in degrees, model nose at -z. */
const pose = (o: { x: number; z: number; heading: number }, s = 1): THREE.Matrix4 =>
  new THREE.Matrix4().compose(new THREE.Vector3(o.x, 0, o.z), new THREE.Quaternion().setFromAxisAngle(UP, (-o.heading * Math.PI) / 180), new THREE.Vector3(s, s, s));

interface Item { kind: Kind; model: string; group?: string; x: number; z: number; m: THREE.Matrix4 }
/** Width and height in metres of the four tree pictures: pine, spruce, birch, oak. */
const TREE = [[15, 15], [12, 17], [13, 13.5], [15, 14]] as const;

export class Airfield {
  readonly group = new THREE.Group();
  readonly light: FieldLight;
  private readonly items: Item[] = [];
  private readonly levels = new Map<string, THREE.InstancedMesh>();
  private readonly nearTrees: THREE.InstancedMesh[] = [];
  private readonly last = new THREE.Vector3(Infinity, 0, 0);
  private lastState = '';
  private cable: THREE.Mesh | null = null;
  private readonly owned: { dispose(): void }[] = [];

  private constructor(readonly data: AirfieldData, private readonly q: AirfieldQuality, private readonly trees: [number, number, number, number][], wet: WetGround | null) {
    this.light = new FieldLight(AIRFIELD_LIGHTS, data.macro, wet?.paved, wet?.windows ?? null);
    this.owned.push(this.light); this.group.add(this.light.lamps.points);
    if (this.light.mirrored) this.group.add(this.light.mirrored.mesh);
  }

  static async load(data: AirfieldData, q: AirfieldQuality, points: AircraftPoints, anisotropy: number, shadows: boolean, wet: WetGround | null = null): Promise<Airfield> {
    const tl = new THREE.TextureLoader();
    const tex = async (n: string, color = true, repeat = true): Promise<THREE.Texture> => {
      const t = await tl.loadAsync(fileUrl(n));
      if (color) t.colorSpace = THREE.SRGBColorSpace;
      if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = anisotropy; t.flipY = false; t.needsUpdate = true;
      return t;
    };
    const [gltf, treeList, concrete, grass, asphalt, trim, macro, uaz, treeTex] = await Promise.all([
      new GLTFLoader().loadAsync(fileUrl('airfield.glb')),
      fetch(fileUrl('trees.json')).then((r) => { if (!r.ok) throw new Error('trees.json ' + r.status); return r.json() as Promise<[number, number, number, number][]>; }),
      tex('concrete.jpg'), tex('grass.jpg'), tex('asphalt.jpg'), tex('trim.jpg'), tex('airfield-macro.jpg', false, false), tex('uaz.jpg'), tex('trees.png', true, false),
    ]);
    const a = new Airfield(data, q, treeList, wet);
    a.owned.push(concrete, grass, asphalt, trim, macro, uaz, treeTex);
    const geo = new Map<string, THREE.BufferGeometry>();
    gltf.scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      geo.set(o.name, o.geometry as THREE.BufferGeometry); a.owned.push(o.geometry, o.material as THREE.Material);
    });
    a.build(geo, { concrete, grass, asphalt, trim, macro, uaz, treeTex }, points, shadows);
    return a;
  }

  /** Lambert material whose texture is multiplied by the large-scale map: wear, rubber, dirt, contact shade. */
  private groundMaterial(map: THREE.Texture | null, macro: THREE.Texture, kind: 'paved' | 'grass' = 'paved'): THREE.Material {
    const m = new THREE.MeshLambertMaterial({ map, vertexColors: true });
    const { x0, z0, w, h } = this.data.macro;
    m.onBeforeCompile = (s) => {
      s.uniforms['macroMap'] = { value: macro };
      s.uniforms['macroBox'] = { value: new THREE.Vector4(x0, z0, 1 / w, 1 / h) };
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform vec4 macroBox;varying vec2 vMacro;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMacro=(position.xz-macroBox.xy)*macroBox.zw;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D macroMap;varying vec2 vMacro;')
        .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb*=texture2D(macroMap,vMacro).rgb*2.0;');
      this.light.apply(s, kind);
    };
    m.customProgramCacheKey = () => `airfield-ground-${kind}`;
    this.owned.push(m);
    return m;
  }

  private build(geo: Map<string, THREE.BufferGeometry>, t: Record<'concrete' | 'grass' | 'asphalt' | 'trim' | 'macro' | 'uaz' | 'treeTex', THREE.Texture>, pts: AircraftPoints, shadows: boolean): void {
    const mat = (p: THREE.MeshLambertMaterialParameters): THREE.MeshLambertMaterial => { const m = new THREE.MeshLambertMaterial(p); this.owned.push(m); return m; };
    const trim = mat({ map: t.trim, vertexColors: true }), uaz = mat({ map: t.uaz, vertexColors: true });
    for (const m of [trim, uaz]) { m.onBeforeCompile = (s) => this.light.apply(s, 'things'); m.customProgramCacheKey = () => 'airfield-things'; }
    const ground: Record<string, THREE.Material> = {
      ground_concrete: this.groundMaterial(t.concrete, t.macro), ground_grass: this.groundMaterial(t.grass, t.macro, 'grass'),
      ground_road: this.groundMaterial(t.asphalt, t.macro), ground_paint: this.groundMaterial(null, t.macro),
    };
    const addMesh = (name: string, g: THREE.BufferGeometry, m: THREE.Material, cast: boolean): void => {
      const o = new THREE.Mesh(g, m); o.name = name; o.castShadow = shadows && cast; o.receiveShadow = shadows;
      o.matrixAutoUpdate = false; this.group.add(o);
    };
    for (const [n, g] of geo) {
      const gm = ground[n];
      if (gm) addMesh(n, g, gm, false);
      else if (n.startsWith('static_') || (this.q.detail && n.startsWith('detail_'))) addMesh(n, g, trim, true);
    }
    const masts = standMasts(AIRFIELD_LIGHTS); this.owned.push(masts); addMesh('standMasts', masts, trim, true);
    this.light.stands = this.group.children[this.group.children.length - 1]!;
    // vehicles, crew, parked aircraft and small props
    const push = (o: AirfieldObject, m = pose(o)): void => {
      const it: Item = { kind: kindOf(o.model), model: o.model, x: o.x, z: o.z, m };
      if (o.group) it.group = o.group;
      this.items.push(it);
    };
    this.data.objects.forEach((o) => push(o));
    const st = this.data.starts.stand, stand = pose(st);
    const onAircraft = (model: string, x: number, z: number, heading: number, group: string): void => {
      const m = stand.clone().multiply(pose({ x, z, heading })); push({ model, x: m.elements[12], z: m.elements[14], heading: 0, group }, m);
    };
    for (const [x, z] of pts.mainWheels) onAircraft('chock', x, z, 0, 'chocksIn');
    onAircraft('ladder', pts.ladder[0], pts.ladder[1], 270, 'ladder');
    const count = new Map<string, number>();
    for (const i of this.items) count.set(i.model, (count.get(i.model) ?? 0) + 1);
    for (const [model, n] of count) {
      const d = this.q.lod_m[kindOf(model)];
      d.forEach((dist, l) => {
        const g = geo.get(`${model}_l${l}`);
        if (!g || dist === 0) return;
        const im = new THREE.InstancedMesh(g, model === 'uaz' ? uaz : trim, n);
        im.name = `${model}_l${l}`; im.count = 0; im.frustumCulled = false; im.castShadow = im.receiveShadow = shadows;
        this.levels.set(im.name, im); this.group.add(im); this.owned.push(im);
      });
    }
    // ground power cable, from the truck to the aircraft
    const truck = this.data.objects.find((o) => o.model === 'ural_apa');
    if (truck) {
      const end = new THREE.Vector3(...pts.powerSocket).applyMatrix4(stand), a = new THREE.Vector3(1.4, 1.0, 1.8).applyMatrix4(pose(truck));
      const g0 = a.clone().lerp(end, 0.15).setY(0.04), g1 = a.clone().lerp(end, 0.5).setY(0.04).add(new THREE.Vector3(0.5, 0, 0.9)), g2 = end.clone().lerp(a, 0.08).setY(0.04);
      const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([a, g0, g1, g2, end]), 28, 0.035, 5);
      const py = g.getAttribute('position'); // the curve must not dip into the concrete
      for (let i = 0; i < py.count; i++) py.setY(i, Math.max(py.getY(i), 0.015));
      this.cable = new THREE.Mesh(g, mat({ color: 0x0b0b0b })); this.cable.visible = false; this.group.add(this.cable); this.owned.push(g);
    }
    this.buildTrees(t.treeTex, shadows);
  }

  private buildTrees(map: THREE.Texture, shadows: boolean): void {
    const m = new THREE.MeshLambertMaterial({ map, alphaTest: 0.42, side: THREE.DoubleSide });
    // both faces lit from above, otherwise half of the cards would be dark
    m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal=normalize(vNormal);'); };
    m.customProgramCacheKey = () => 'airfield-trees';
    this.owned.push(m);
    const cells = new Map<number, [number, number, number, number][]>();
    for (const tr of this.trees.slice(0, this.q.trees)) {
      const k = Math.floor((tr[0] + 2300) / 1250) * 2 + (tr[1] > 0 ? 1 : 0);
      const c = cells.get(k); if (c) c.push(tr); else cells.set(k, [tr]);
    }
    const quads = (list: { x: number; z: number; s: number; ty: number; a: number }[]): THREE.BufferGeometry => {
      const p: number[] = [], n: number[] = [], u: number[] = [], ix: number[] = [];
      for (const q of list) {
        const [w, h] = TREE[q.ty] ?? TREE[0], c = (Math.cos(q.a) * w * q.s) / 2, d = (Math.sin(q.a) * w * q.s) / 2, b = p.length / 3, u0 = q.ty / 4 + 0.002, u1 = u0 + 0.246;
        p.push(q.x - c, -0.1, q.z - d, q.x + c, -0.1, q.z + d, q.x + c, h * q.s, q.z + d, q.x - c, h * q.s, q.z - d);
        for (let i = 0; i < 4; i++) n.push(0.25, 0.94, 0.2);
        u.push(u0, 0.998, u1, 0.998, u1, 0.002, u0, 0.002); ix.push(b, b + 1, b + 2, b, b + 2, b + 3);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.setIndex(ix);
      this.owned.push(g); return g;
    };
    for (const [k, list] of cells) {
      const g = quads(list.flatMap(([x, z, s, ty], i) => [{ x, z, s, ty, a: i * 2.4 }, { x, z, s, ty, a: i * 2.4 + Math.PI / 2 }]));
      const o = new THREE.Mesh(g, m); o.name = 'trees_' + k; o.receiveShadow = shadows; o.matrixAutoUpdate = false; this.group.add(o);
    }
    if (this.q.treesNear > 0) for (let ty = 0; ty < 4; ty++) {
      const im = new THREE.InstancedMesh(quads([0.5, 1.2, 1.9, 2.7].map((a, i) => ({ x: (i - 1.5) * 0.5, z: ((i * 7) % 3 - 1) * 0.6, s: 0.93 - i * 0.05, ty, a }))), m, this.q.treesNear);
      im.name = 'treesNear_' + ty; im.count = 0; im.frustumCulled = false; im.castShadow = im.receiveShadow = shadows; this.nearTrees.push(im); this.group.add(im); this.owned.push(im);
    }
  }

  /** Call once per frame with the camera in the airfield frame. Does nothing until the camera has moved 4 m or the crew state has changed. */
  update(camera: THREE.Vector3, s: CrewState): void {
    const key = `${s.chocksIn}${s.groundPower}${s.ladder}`;
    if (key === this.lastState && camera.distanceToSquared(this.last) < 16) return;
    this.last.copy(camera); this.lastState = key;
    for (const m of this.levels.values()) m.count = 0;
    for (const i of this.items) {
      if ((i.group === 'chocksIn' && !s.chocksIn) || (i.group === 'chocksOut' && s.chocksIn) || (i.group === 'ladder' && !s.ladder)) continue;
      const d = Math.hypot(camera.x - i.x, camera.y, camera.z - i.z), l = this.q.lod_m[i.kind].findIndex((v) => d < v);
      const m = l < 0 ? undefined : this.levels.get(`${i.model}_l${l}`);
      if (m) m.setMatrixAt(m.count++, i.m);
    }
    for (const m of this.levels.values()) { m.visible = m.count > 0; m.instanceMatrix.needsUpdate = true; }
    if (this.cable) this.cable.visible = s.groundPower && camera.length() < 1e5;
    if (this.nearTrees.length) {
      for (const m of this.nearTrees) m.count = 0;
      const r = this.q.treesNearDistance_m, near = this.trees.slice(0, this.q.trees).map((t) => ({ t, d: Math.hypot(t[0] - camera.x, camera.y, t[1] - camera.z) })).filter((e) => e.d < r).sort((x, y) => x.d - y.d).slice(0, this.q.treesNear);
      for (const { t } of near) { const m = this.nearTrees[t[3]]; if (m) m.setMatrixAt(m.count++, pose({ x: t[0], z: t[1], heading: (t[0] * 37) % 360 }, t[2])); }
      for (const m of this.nearTrees) { m.visible = m.count > 0; m.instanceMatrix.needsUpdate = true; }
    }
  }

  dispose(): void { this.group.removeFromParent(); for (const o of this.owned) o.dispose(); }
}
