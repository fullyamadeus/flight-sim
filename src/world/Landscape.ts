/** The Baltic map: loads its files and holds terrain, sea, roads, trees and houses. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { LandscapeQuality } from '../Graphics';
import type { FloatingOrigin } from '../core/FloatingOrigin';
import type { Atmosphere } from './Atmosphere';
import { gunzip, unpackBytes, unpackHeights } from './mapfiles';
import { INNER_N, OUTER_N, setHeights } from './heightfield';
import { DEFAULT_LOD } from './quadtree';
import { Roads } from './Roads';
import { CoverLookup, Scatter, type Place } from './Scatter';
import { Terrain } from './Terrain';
import { TerrainMaterial, type CoverGrid } from './TerrainMaterial';
import { townLights } from '../render/townLights';
import { Lamps } from '../render/Lamps';

/** File name to address: the map's files, and grass.jpg, trees.png and trim.jpg of the airfield. */
export type FileUrl = (name: string) => string;
export const COVER_N = 4096;
export const COVER_OUTER_N = 1024;

const bytes = async (url: string): Promise<Uint8Array<ArrayBuffer>> => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return gunzip(await r.arrayBuffer());
};
/** Elevation only. The simulation needs it before it starts. */
export async function loadHeights(url: FileUrl): Promise<void> {
  const [a, b] = await Promise.all([bytes(url('height.bin')), bytes(url('height-outer.bin'))]);
  setHeights(unpackHeights(a, INNER_N), unpackHeights(b, OUTER_N));
}

export class Landscape {
  readonly group = new THREE.Group();
  private constructor(readonly terrain: Terrain, private readonly material: TerrainMaterial, private readonly scatter: Scatter, private readonly roads: Roads, readonly towns: Lamps) {
    this.group.add(terrain.group, roads.group, scatter.group, towns.points);
  }

  /** Call `loadHeights` first. */
  static async load(url: FileUrl, air: Atmosphere, q: LandscapeQuality, townLightCount: number, anisotropy: number, shadows: boolean): Promise<Landscape> {
    const tl = new THREE.TextureLoader();
    const tex = async (n: string, colour = true, repeat = true): Promise<THREE.Texture> => {
      const t = await tl.loadAsync(url(n));
      if (colour) t.colorSpace = THREE.SRGBColorSpace;
      if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.flipY = false; t.anisotropy = anisotropy; t.needsUpdate = true;
      return t;
    };
    const json = async <T>(n: string): Promise<T> => (await fetch(url(n))).json() as Promise<T>;
    const [c, o, fields, forest, town, noise, grass, trees, trim, gltf, places, roads] = await Promise.all([
      bytes(url('cover.bin')), bytes(url('cover-outer.bin')), tex('fields.jpg'), tex('forest.jpg'), tex('town.jpg'), tex('noise.png', false), tex('grass.jpg'), tex('trees.png', true, false), tex('trim.jpg'),
      new GLTFLoader().loadAsync(url('buildings.glb')), json<Place[]>('places.json'), json<[number, number][][]>('roads.json'),
    ]);
    const cover: CoverGrid = { data: unpackBytes(c, 4, COVER_N, COVER_N), size: COVER_N }, outer: CoverGrid = { data: unpackBytes(o, 4, COVER_OUTER_N, COVER_OUTER_N), size: COVER_OUTER_N };
    const models = new Map<string, THREE.BufferGeometry>();
    gltf.scene.traverse((m) => { if (m instanceof THREE.Mesh) models.set(m.name, m.geometry as THREE.BufferGeometry); });
    const material = new TerrainMaterial(cover, outer, { fields, forest, town, noise, grass }, air, { ...q.terrain, anisotropy });
    const terrain = new Terrain(material, { ...DEFAULT_LOD, splitFactor: q.terrain.splitFactor, maxDistance: q.viewDistance_m });
    const lookup = new CoverLookup(cover);
    const towns = new Lamps('townLamps', townLights(lookup, townLightCount), { minPx: 1.7, maxPx: 14, fullTo_m: 9000 });
    return new Landscape(terrain, material, new Scatter(lookup, places, models, trees, trim, q.scatter, shadows), new Roads(roads, q.roadRadius_m), towns);
  }

  /** Once per frame. `jump`: the camera was moved to another place, build everything at once. */
  update(camera: THREE.Vector3, origin: FloatingOrigin, time: number, jump = false): void {
    this.material.update(origin.origin.x, origin.origin.z, time);
    this.terrain.update(camera, origin, jump);
    this.scatter.update(camera, origin.origin, jump);
    this.roads.update(camera, origin.origin, jump);
    this.towns.points.position.set(-origin.origin.x, -origin.origin.y, -origin.origin.z);
  }
  dispose(): void { this.group.removeFromParent(); this.terrain.dispose(); this.scatter.dispose(); this.roads.dispose(); this.towns.dispose(); }
}
