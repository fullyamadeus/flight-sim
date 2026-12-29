import { Color, Group, Mesh, Quaternion, type MeshStandardMaterial, type PerspectiveCamera } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import glbUrl from '../../data/aircraft/sr71/sr71.glb?url';
import type { IntruderQuality } from '../Graphics';
import type { Intruder } from '../intercept/Intruder';
import type { PoseSnapshot } from '../sim/Simulation';
import { Afterburner } from './exterior/mig29Fx';
import { Lamps, type Lamp } from './Lamps';
import { TargetSmoke } from './TargetSmoke';
import type { World } from './World';

/** Model frame, m: nozzle of the left engine, the one that still runs. The radius of the J58's nozzle against the RD-33's makes the scale. */
const NOZZLE = [-4.205, -0.372, 12.6] as const, FLAME_SCALE = 1.7, FLAME_POWER = 0.75;
const SIM_DT = 1 / 120;
/** Red beacon: flashes per second, and part of the time that it is lit. ESTIMATED. */
const BEACON_HZ = 0.8, BEACON_ON = 0.18;

const nav = (at: [number, number, number], hex: number, azimuth_deg: number, half_deg: number): Lamp => {
  const a = (azimuth_deg * Math.PI) / 180;
  return { at, color: new Color(hex), strength: 1, size: 0.6, axis: [Math.sin(a), -Math.cos(a)], sector: Math.cos((half_deg * Math.PI) / 180) };
};
/** Wing tips, tail, beacons above and below, and the nozzle. Places measured on the model, strengths ESTIMATED. */
const LAMPS: Lamp[] = [
  nav([-8.46, -0.7, 12.4], 0xff2418, -55, 55), nav([8.46, -0.7, 12.4], 0x18ff50, 55, 55), nav([0, -0.3, 17], 0xfff2e0, 180, 70),
  { at: [0, 0.6, 1], color: new Color(0xff2010), strength: 1.6, size: 1 }, { at: [0, -1.6, 1], color: new Color(0xff2010), strength: 1.6, size: 1 },
  // The glow in the nozzle of the running engine: the flame itself fades when one looks along it, and that is how the player comes.
  { ...nav([-4.205, -0.372, 13.6], 0xff9a4a, 180, 65), strength: 2, size: 1.9 },
];
const BEACONS = [3, 4];

/** The damaged SR-71: airframe in two levels of detail, one flame, lamps, smoke. Four draw calls. Its fins are turned against the pull of the one engine. */
export class IntruderModel {
  readonly group = new Group();
  private readonly airframe = new Group();
  private readonly trail: TargetSmoke;
  private readonly flame = new Afterburner('left');
  private readonly lamps = new Lamps('intruderLamps', LAMPS, { minPx: 1.6, maxPx: 60, fullTo_m: 2500 });
  private readonly pose: PoseSnapshot;
  private readonly inv = new Quaternion();

  constructor(private readonly full: Mesh, private readonly lite: Mesh, private readonly quality: IntruderQuality, anisotropy: number) {
    this.pose = { position: this.airframe.position.clone(), orientation: this.airframe.quaternion.clone() };
    const { map } = full.material as MeshStandardMaterial;
    if (map) map.anisotropy = anisotropy;
    this.flame.position.set(...NOZZLE);
    this.flame.scale.setScalar(FLAME_SCALE);
    this.group.name = 'intruder';
    this.trail = new TargetSmoke(quality.smoke);
    this.airframe.add(full, lite, this.flame, this.lamps.points);
    this.group.add(this.airframe, this.trail.smoke.mesh);
    this.group.visible = false;
  }

  static async load(quality: IntruderQuality, anisotropy: number): Promise<IntruderModel> {
    const { scene } = await new GLTFLoader().loadAsync(glbUrl);
    return new IntruderModel(scene.getObjectByName('full') as Mesh, scene.getObjectByName('lite') as Mesh, quality, anisotropy);
  }

  hide(): void {
    this.group.visible = false;
  }

  /** Makes everything visible once with `draw`, so that no shader is compiled in flight. */
  warmUp(draw: () => void): void {
    const all = [this.group, ...this.group.children, ...this.airframe.children], seen = all.map((o) => o.visible), culled = all.map((o) => o.frustumCulled);
    for (const o of all) { o.visible = true; o.frustumCulled = false; }
    draw();
    all.forEach((o, i) => { o.visible = seen[i]!; o.frustumCulled = culled[i]!; });
  }

  /** Once per frame, after `world.place`. */
  update(world: World, intruder: Intruder, alpha: number, camera: PerspectiveCamera, brightness: number): void {
    const { airframe: group, pose, quality: q, lamps } = this, { look, atmosphere } = world;
    intruder.interpolate(alpha, pose);
    world.origin.toLocal(pose.position, group.position);
    group.quaternion.copy(pose.orientation);
    const distance = group.position.distanceTo(camera.position);
    this.group.visible = distance < q.lamps_m;
    if (!this.group.visible) return;
    const { smoke } = this.trail, burning = intruder.struck !== null;
    this.trail.update(intruder, pose, intruder.time - (1 - alpha) * SIM_DT);
    smoke.update((w, out) => world.origin.toLocal(w, out), look, atmosphere.fog.density, camera.fov, world.height, this.trail.albedo);
    group.visible = intruder.down === null;
    this.full.visible = distance < q.full_m;
    this.lite.visible = !this.full.visible && distance < q.reach_m;
    // The flame has no haze of its own.
    const { density } = atmosphere.fog, clear = Math.exp(-((distance * density) ** 2));
    this.flame.set(!burning && distance < q.reach_m && clear > 0.02 ? FLAME_POWER : 0, intruder.time, brightness * look.flame * clear);
    lamps.setLevel(burning ? 0 : look.lamps > 0 ? 1 : 0.5);
    const lit = (intruder.time * BEACON_HZ) % 1 < BEACON_ON ? 1 : 0;
    for (const i of BEACONS) lamps.setLamp(i, LAMPS[i]!.strength * lit);
    lamps.update(camera.position.clone().sub(group.position).applyQuaternion(this.inv.copy(group.quaternion).invert()), density, camera.fov, world.height);
  }
}
