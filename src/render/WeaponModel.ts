import { BufferAttribute, BufferGeometry, Group, Mesh, type Material, type Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import glbUrl from '../../data/weapons/r27r/r27r.glb?url';
import type { WeaponQuality } from '../Graphics';
import type { WeaponData } from '../data/weapon';

/** A missile in two levels of detail; one draw call. */
export class MissileMesh extends Group {
  readonly full: Mesh;
  readonly lite: Mesh;

  constructor(scene: Object3D, private readonly quality: WeaponQuality) {
    super();
    const copy = (name: string): Mesh => {
      const m = scene.getObjectByName(name) as Mesh;
      return new Mesh(m.geometry, m.material);
    };
    this.full = copy('full');
    this.lite = copy('lite');
    this.lite.visible = false;
    this.add(this.full, this.lite);
  }

  /** `distance`: to the camera, m. */
  setDistance(distance: number): void {
    this.full.visible = distance < this.quality.full_m;
    this.lite.visible = !this.full.visible && distance < this.quality.reach_m;
  }
}

/** The two missiles on their pylons, in the model frame of the aircraft: at most three draw calls. */
export class WeaponLoad extends Group {
  readonly missiles: readonly [MissileMesh, MissileMesh];
  readonly pylons: Mesh;

  /** `scene`: the loaded GLB of the weapon. */
  constructor(readonly source: Object3D, w: WeaponData, private readonly quality: WeaponQuality) {
    super();
    const [x, y, z] = w.mount.position;
    const place = (side: number): MissileMesh => {
      const m = new MissileMesh(source, quality);
      m.position.set(side * x, y, z);
      return m;
    };
    this.missiles = [place(-1), place(1)];
    const pylon = source.getObjectByName('pylon') as Mesh;
    this.pylons = new Mesh(pair(pylon.geometry, w.mount.position), pylon.material);
    this.name = 'weapons';
    this.add(...this.missiles, this.pylons);
  }

  static async load(w: WeaponData, quality: WeaponQuality): Promise<WeaponLoad> {
    return new WeaponLoad((await new GLTFLoader().loadAsync(glbUrl)).scene, w, quality);
  }

  get material(): Material {
    return this.pylons.material as Material;
  }

  /** `rails`: which missiles are still there, left and right; null = the flight has no weapons and no pylons. */
  show(rails: readonly [boolean, boolean] | null, distance: number): void {
    this.visible = rails !== null && distance < this.quality.reach_m;
    if (!rails) return;
    this.missiles.forEach((m, i) => {
      m.visible = rails[i]!;
      m.setDistance(distance);
    });
  }
}

/** Both pylons as one geometry. The pylon is symmetric, so the left one is only moved. */
function pair(g: BufferGeometry, [x, y, z]: readonly [number, number, number]): BufferGeometry {
  const out = new BufferGeometry(), n = g.getAttribute('position').count;
  for (const name of ['position', 'normal', 'color']) {
    const a = g.getAttribute(name), k = a.itemSize, v = new Float32Array(2 * n * k);
    for (let side = 0; side < 2; side++) for (let i = 0; i < n; i++) for (let c = 0; c < k; c++) {
      const move = name === 'position' ? [side ? x : -x, y, z][c]! : 0;
      v[(side * n + i) * k + c] = a.getComponent(i, c) + move;
    }
    out.setAttribute(name, new BufferAttribute(v, k));
  }
  const ix = Array.from(g.index!.array);
  out.setIndex([...ix, ...ix.map((i) => i + n)]);
  return out;
}
