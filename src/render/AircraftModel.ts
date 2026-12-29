import {
  Color, Group, Mesh, Quaternion, SkinnedMesh, TextureLoader, Vector3, type Bone, type Material, type MeshStandardMaterial, type Object3D, type PerspectiveCamera, type Scene, type Texture, type WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import glbUrl from '../../data/aircraft/mig29a-exterior/mig29a.glb?url';
import shadowUrl from '../../data/aircraft/mig29a-exterior/mig29a-shadow.png?url';
import rigJson from '../../data/aircraft/mig29a-exterior/mig29a-rig.json';
import type { FloatingOrigin } from '../core/FloatingOrigin';
import { EXTERIOR } from '../data/exterior';
import { TIMES, type TimeLook } from '../data/timeOfDay';
import type { ExteriorState } from '../sim/Exterior';
import type { PoseSnapshot } from '../sim/Simulation';
import { Afterburner, DragChute, makeGroundShadow } from './exterior/mig29Fx';
import type { WeaponLoad } from './WeaponModel';
import { FLOOD_LIGHT } from './airfield/fieldLights';
import { Mig29Rig, type RigData } from './exterior/mig29Rig';

const ANISOTROPY = 4;

/**
 * The MiG-29A seen from outside: airframe with pilot, two flames, brake
 * chute, and a soft ground shadow (a world object). Shown in chase view only.
 * `group` has its origin at the CG, nose toward −z.
 */
export class AircraftModel {
  readonly group = new Group();
  readonly shadow: Mesh;
  private readonly rig: Mig29Rig;
  private readonly canopyBones: Bone[];
  private readonly flames = [new Afterburner('left'), new Afterburner('right')] as const;
  private readonly chute = new DragChute();
  private readonly shadowMaterial: Material;
  private readonly origin = new Vector3();
  private readonly fwd = new Vector3();
  /** Brightness of the picture. The flames have a shader of their own, which does not know the renderer's. */
  brightness = 1;
  /** Stronger flames and weaker shadows when it is dark. */
  private flameGain = 1;
  private shadowGain = 1;

  /** Flood lights of the stand on the skin: colour times strength, and the direction to them as the camera sees it. */
  private readonly flood = { uFlood: { value: new Color(0) }, uFloodDir: { value: new Vector3(0, 1, 0) } };

  /** `scene`: the loaded mig29a.glb, in the model frame. `weapons`: pylons and missiles, shown when asked for. */
  constructor(scene: Object3D, shadowTexture: Texture, readonly weapons: WeaponLoad | null = null) {
    const data = rigJson as RigData;
    this.rig = new Mig29Rig(scene, data);
    this.canopyBones = data.joints.flatMap((j, i) => (j.ops.some((o) => o.ch === 'canopy') ? [scene.getObjectByName(`j${i}`) as Bone] : []));
    // The one place where the model frame meets the body frame.
    scene.position.set(...EXTERIOR.offset);
    scene.add(...this.flames, this.chute);
    if (weapons) {
      scene.add(weapons);
      this.floodLit(weapons.material);
    }
    scene.traverse((o) => {
      const map = o instanceof Mesh ? (o.material as MeshStandardMaterial).map : null;
      if (map) map.anisotropy = ANISOTROPY;
      if (o instanceof SkinnedMesh) this.floodLit(o.material as Material);
    });
    // Used only where the preset has a shadow map. The flames give light, not shade.
    scene.traverse((o) => {
      if (!(o instanceof Mesh) || o instanceof Afterburner) return;
      o.castShadow = !(o.material as Material).transparent; // not the canopy glass
      o.receiveShadow = true;
    });
    this.group.name = 'aircraft';
    this.group.add(scene);
    const shadow = makeGroundShadow(shadowTexture);
    shadow.name = 'aircraftShadow';
    this.shadow = shadow;
    this.shadowMaterial = shadow.material;
  }

  static async load(weapons: Promise<WeaponLoad> | null = null): Promise<AircraftModel> {
    const [gltf, tex, load] = await Promise.all([new GLTFLoader().loadAsync(glbUrl), new TextureLoader().loadAsync(shadowUrl), weapons]);
    return new AircraftModel(gltf.scene, tex, load);
  }

  /** The model's textures by material name; the cockpit's outer skin uses them too. */
  textures(): Map<string, Texture> {
    const out = new Map<string, Texture>();
    this.group.traverse((o) => {
      const m = o instanceof Mesh ? (o.material as MeshStandardMaterial) : null;
      if (m?.map) out.set(m.name, m.map);
    });
    return out;
  }

  /** Draws everything once, so that shaders and textures are ready before the first switch to the chase view. */
  warmUp(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera): void {
    const saved: [Object3D, boolean, boolean][] = [];
    for (const root of [this.group, this.shadow])
      root.traverse((o) => {
        saved.push([o, o.visible, o.frustumCulled]);
        o.visible = true;
        o.frustumCulled = false;
      });
    renderer.render(scene, camera);
    for (const [o, visible, culled] of saved) {
      o.visible = visible;
      o.frustumCulled = culled;
    }
  }

  private floodLit(m: Material): void {
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.flood);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uFlood,uFloodDir;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=diffuseColor.rgb*uFlood*(.22+.95*max(dot(normal,uFloodDir),0.));');
    };
    m.customProgramCacheKey = () => 'aircraft-skin';
  }

  /** `k`: strength; (dx, dz): where it comes from, world; `view`: orientation of the camera. */
  setFlood(f: { k: number; dx: number; dz: number }, view: Quaternion): void {
    this.flood.uFlood.value.copy(FLOOD_LIGHT).multiplyScalar(f.k);
    if (f.k > 0) this.flood.uFloodDir.value.set(f.dx, 0.5, f.dz).normalize().applyQuaternion(this.view.copy(view).invert());
  }
  private readonly view = new Quaternion();

  /** Matches the time of day what the lights of the scene do not reach. */
  setTime(t: TimeLook): void {
    this.flameGain = t.flame;
    // The soft shadow of Low is as dark as the light that makes it is strong against the rest.
    const direct = (l: TimeLook): number => (l.light.shadow * l.light.intensity * Math.max(0, l.toLight.y)) / (l.light.intensity * Math.max(0, l.toLight.y) + l.hemisphere.intensity + l.ambient.intensity);
    this.shadowGain = t === TIMES.day ? 1 : direct(t) / direct(TIMES.day);
    this.chute.setLight(t === TIMES.day ? 1 : (t.light.intensity * 0.5 + t.hemisphere.intensity) / (TIMES.day.light.intensity * 0.5 + TIMES.day.hemisphere.intensity));
  }

  show(v: boolean): void {
    this.group.visible = v;
    this.shadow.visible = v;
  }

  /** Poses the model. `time`: simulation time, s, for flicker and sway. */
  update(s: ExteriorState, time: number): void {
    Object.assign(this.rig.state, s);
    this.rig.update();
    if (s.canopyOn < 1) for (const b of this.canopyBones) b.matrix.makeScale(0, 0, 0); // separated in flight
    this.flames[0].set(s.flameL, time, this.brightness * this.flameGain);
    this.flames[1].set(s.flameR, time, this.brightness * this.flameGain);
    this.chute.set(s.chute, time);
  }

  /** World position of the model origin, the centre of the shadow texture. */
  originWorld(pose: PoseSnapshot): Vector3 {
    return this.origin.set(...EXTERIOR.offset).applyQuaternion(pose.orientation).add(pose.position);
  }

  /** `height`: of the wheels above the ground, m. */
  updateShadow(pose: PoseSnapshot, ground: number, height: number, origin: FloatingOrigin): void {
    const d = EXTERIOR.shadow;
    const o = this.originWorld(pose);
    o.y = ground + d.height;
    origin.toLocal(o, this.shadow.position);
    this.fwd.set(0, 0, -1).applyQuaternion(pose.orientation);
    this.shadow.rotation.y = -Math.atan2(this.fwd.x, -this.fwd.z);
    const k = Math.min(1, Math.max(0, 1 - height / d.fadeHeight));
    this.shadowMaterial.opacity = d.opacity * k * this.shadowGain;
    this.shadow.visible = this.group.visible && k > 0;
  }
}
