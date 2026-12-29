import { Bone, Matrix4, Mesh, SkinnedMesh, Texture, Vector3, type Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import glb from '../data/aircraft/mig29a-exterior/mig29a.glb?inline';
import rig from '../data/aircraft/mig29a-exterior/mig29a-rig.json';
import weaponGlb from '../data/weapons/r27r/r27r.glb?inline';
import { preset } from '../src/Graphics';
import { R27R } from '../src/data/weapon';
import { WeaponLoad } from '../src/render/WeaponModel';
import { AircraftModel } from '../src/render/AircraftModel';
import { exteriorRest, type ExteriorState } from '../src/sim/Exterior';
import type { Simulation } from '../src/sim/Simulation';

/** Loads the real GLB with three's loader. Node cannot decode images, so the textures are left out. */
export async function loadScene(url: string = glb): Promise<Object3D> {
  const file = await (await fetch(url)).arrayBuffer();
  const n = new DataView(file).getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 20, n)));
  delete json.images;
  delete json.textures;
  delete json.extensionsRequired; // WebP pictures, left out as well
  for (const m of json.materials) if (m.pbrMetallicRoughness.baseColorTexture) delete m.pbrMetallicRoughness.baseColorTexture;
  // Same length as before, padded with spaces, so the headers stay valid.
  const text = new TextEncoder().encode(JSON.stringify(json));
  new Uint8Array(file, 20, n).fill(0x20).set(text);
  const gltf = await new GLTFLoader().parseAsync(file, '');
  return gltf.scene;
}

/** The game's own AircraftModel, with access to the posed vertices of every part. */
export class ModelProbe {
  readonly model: AircraftModel;
  readonly bones: Bone[];
  /** Vertices of each part, model frame, rest pose. */
  readonly parts = new Map<string, Vector3[]>();
  readonly state = exteriorRest();
  private readonly m = new Matrix4();
  private readonly v = new Vector3();

  constructor(readonly scene: Object3D, weapons: WeaponLoad | null = null) {
    this.model = new AircraftModel(scene, new Texture(), weapons);
    this.bones = rig.joints.map((_, i) => scene.getObjectByName(`j${i}`) as Bone);
    scene.traverse((o) => {
      if (!(o instanceof SkinnedMesh)) return;
      const p = o.geometry.getAttribute('position');
      const j = o.geometry.getAttribute('skinIndex');
      for (let i = 0; i < p.count; i++) {
        const name = rig.joints[j.getX(i)].name;
        if (!this.parts.has(name)) this.parts.set(name, []);
        this.parts.get(name)!.push(new Vector3().fromBufferAttribute(p, i));
      }
    });
  }

  /** `armed`: with the two missiles, as in the menu. */
  static async load(armed = false): Promise<ModelProbe> {
    const weapons = armed ? new WeaponLoad(await loadScene(weaponGlb), R27R, preset('high').weapons) : null;
    return new ModelProbe(await loadScene(), weapons);
  }

  pose(s: Partial<ExteriorState>): void {
    this.model.update(Object.assign(this.state, exteriorRest(), s), 0);
  }

  /** Poses and places the model exactly as the simulation has it now. */
  follow(sim: Simulation): void {
    this.model.update(sim.exterior.interpolate(1, this.state), 0);
    this.model.group.position.copy(sim.aircraft.position);
    this.model.group.quaternion.copy(sim.aircraft.orientation);
    this.model.group.updateMatrixWorld(true);
  }

  private matrix(part: string, world: boolean): Matrix4 {
    const bone = this.bones[rig.joints.findIndex((j) => j.name === part)];
    if (!world) return this.m.copy(bone.matrix);
    return this.m.copy(bone.matrixWorld);
  }

  /** Present position of the rest-pose vertex of `part` that scores highest. */
  point(part: string, score: (v: Vector3) => number): Vector3 {
    const vs = this.parts.get(part)!;
    let best = vs[0];
    for (const v of vs) if (score(v) > score(best)) best = v;
    return best.clone().applyMatrix4(this.matrix(part, false));
  }

  trailingEdge = (part: string): Vector3 => this.point(part, (v) => v.z);
  leadingEdge = (part: string): Vector3 => this.point(part, (v) => -v.z);

  /** Lowest point of a posed part, in the model frame or, after `follow`, the world. */
  lowest(part: string, world = false): Vector3 {
    const m = this.matrix(part, world);
    const low = new Vector3(0, Infinity, 0);
    for (const p of this.parts.get(part)!) if (this.v.copy(p).applyMatrix4(m).y < low.y) low.copy(this.v);
    return low;
  }

  /** Triangles and draw calls with everything shown at once. */
  cost(): { triangles: number; calls: number } {
    let triangles = 0;
    let calls = 0;
    for (const root of [this.model.group, this.model.shadow])
      root.traverse((o) => {
        const g = (o as Mesh).geometry;
        if (!g) return;
        calls++;
        if (o instanceof Mesh) triangles += (g.index?.count ?? g.getAttribute('position').count) / 3;
      });
    return { triangles, calls };
  }
}

export const TYRES = ['Nose_tyre_L', 'Main_tyre_L', 'Main_tyre_R'] as const;
