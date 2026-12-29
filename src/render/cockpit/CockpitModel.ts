import {
  AmbientLight, Color, DirectionalLight, HemisphereLight, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene, SkinnedMesh, SpotLight, Vector3,
  type Box3, type MeshBasicMaterial, type Object3D, type Texture, type WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import glbUrl from '../../../data/aircraft/mig29a-cockpit/mig29a-cockpit.glb?url';
import rigJson from '../../../data/aircraft/mig29a-cockpit/cockpit-rig.json';
import { COCKPIT, type ControlDef } from '../../data/cockpit';
import type { Simulation } from '../../sim/Simulation';
import { cockpitLights } from '../../sim/lights';
import { TIMES, type TimeLook } from '../../data/timeOfDay';
import { applyLights } from '../lights';
import { CockpitDisplays } from './displays';
import { DISTANCE_DRUMS, DigitDrums } from './digitDrums';
import { Instruments, litLamps } from './instruments';
import { Occluder, Picker } from './Picker';
import { CockpitRig, type CockpitRigData } from './cockpitRig';
import { Spots, lampBounds, type Spot } from './spots';
import { CanopyRain } from './CanopyRain';
import { RadarScreen } from './RadarScreen';
import type { ScreenQuality } from '../../Graphics';

const ANISOTROPY = 8;
/** Seconds for a switch or a lever to move from one position to another. */
const MOVE = { toggle: 0.08, button: 0.08, lampButton: 0.08, guard: 0.08, frame: 0.08, lever: 0.25, throttle: 0.25, knob: 0 } as const;
/** Flood lamps: from, to (model frame, m). */
const FLOOD: [[number, number, number], [number, number, number]][] = [
  [[-0.37, 0.83, -3.15], [-0.3, 0.5, -3.7]],
  [[0.37, 0.83, -3.15], [0.3, 0.5, -3.6]],
  [[0, 0.95, -3.45], [0, 0.6, -4]],
];
const FLOOD_FULL = 0.35;
/** Light of the stand's flood lights in the cockpit (ESTIMATED). */
const SPILL = new Color(0xffdcaa).multiplyScalar(0.13);
/** Glow of the panels with the instrument lighting at full (ESTIMATED). */
const GLOW = new Color(0.3, 0.26, 0.2);

/**
 * The rig file, with two repairs. The drums of the distance readout stand still
 * and 1 mm nearer, out of the plate that hides them (see digitDrums). And 'o/snv' stands in the source for every switch
 * without a function, among them the cabin heat lever, which has one here. It
 * gets a channel of its own, so that it does not move the others with it.
 */
export const COCKPIT_RIG: CockpitRigData = (() => {
  const r = structuredClone(rigJson) as unknown as CockpitRigData;
  for (const op of r.joints.find((j) => j.name === 'hcgp:hcgp.lever1')!.ops) op.ch = 'hcgp/heat';
  for (const j of r.joints) if ((DISTANCE_DRUMS as readonly string[]).includes(j.name)) j.ops = [{ t: 't', ch: j.ops[0]!.ch, axis: [0, 0, 1], k: 0, o: 0.001 }];
  return r;
})();

/** Pilot's eye in the model frame, which the exterior model shares. */
export const EYE = new Vector3(...(COCKPIT_RIG.eye as [number, number, number]));

/** Rig channel that shows the position of a control, if it has one that nothing else drives. */
export function channelOf(def: ControlDef): string | null {
  return def.model.values ? (def.model.channel ?? def.model.control ?? null) : null;
}

/** Channel value for a position or knob setting. */
export function channelValue(def: ControlDef, pos: number): number {
  const v = def.model.values!;
  if (def.kind !== 'knob') return v[pos] ?? v[0];
  const [lo, hi] = def.range!;
  return v[0] + ((pos - lo) / (hi - lo)) * (v[1] - v[0]);
}

interface Mover {
  def: ControlDef;
  channel: string;
  now: number;
  want: number;
  /** Channel units per second. */
  speed: number;
}

/**
 * The MiG-29A cockpit (M4.2b): the supplied model, posed from the simulation.
 * Drawn in its own pass, in the model frame, with the camera at the pilot's eye.
 */
export class CockpitModel {
  readonly scene = new Scene();
  readonly camera: PerspectiveCamera;
  readonly rig: CockpitRig;
  readonly spots: Spots;
  readonly picker: Picker;
  /** HUD glass, for clipping the symbology: top left, top right, bottom right, bottom left. */
  readonly hudCorners = [[-0.092, 1.134, -3.848], [0.092, 1.134, -3.848], [0.092, 0.946, -4.049], [-0.092, 0.946, -4.049]].map((p) => new Vector3(...p));
  private readonly sun = new DirectionalLight();
  private readonly fill = new HemisphereLight();
  private readonly ambient = new AmbientLight();
  private readonly lampMaterials: MeshBasicMaterial[] = [];
  private look: TimeLook = TIMES.day;
  private readonly flood: SpotLight[];
  private floodOn = false;
  private readonly instruments = new Instruments();
  readonly distance: DigitDrums;
  private readonly movers: Mover[];
  private readonly displays: CockpitDisplays | null;
  private readonly panel: MeshStandardMaterial | null;
  private readonly lastSys: { of: unknown } = { of: null };
  private stick = true;
  /** Drops on the canopy glass; `addRain` makes them. */
  rain: CanopyRain | null = null;
  /** The repeater screen; `addRadarScreen` makes it. */
  radarScreen: RadarScreen | null = null;
  private readonly glass: SkinnedMesh | null;

  /**
   * `root`: the loaded GLB. `skins`: the exterior model's textures by material
   * name. `displays`: false where there is no canvas (tests).
   */
  constructor(root: Object3D, skins: ReadonlyMap<string, Texture>, fov: number, aspect: number, displays = true) {
    this.camera = new PerspectiveCamera(fov, aspect, 0.03, 10);
    this.camera.position.copy(EYE);
    // The same light as outside; the shading of the corners is in the vertex colours.
    this.scene.add(this.camera, root, this.sun, this.sun.target, this.fill, this.ambient);
    applyLights(this.look, this.sun, this.fill, this.ambient);

    let panel: MeshStandardMaterial | null = null, glass: SkinnedMesh | null = null;
    root.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const m = o.material as MeshStandardMaterial;
      if (m.name === 'ext1') m.map = skins.get('fuselage') ?? null;
      if (m.name === 'ext2') m.map = skins.get('wings') ?? null;
      if (m.name === 'panel') panel = m;
      if (m.name === 'glass' && o instanceof SkinnedMesh) glass = o;
      if (m.name === 'lamp') this.lampMaterials.push(m as unknown as MeshBasicMaterial);
      if (m.map) m.map.anisotropy = ANISOTROPY;
    });
    this.panel = panel as MeshStandardMaterial | null;
    this.glass = glass as SkinnedMesh | null;
    if (this.panel) this.panel.emissiveMap = this.panel.map;

    this.rig = new CockpitRig(root, COCKPIT_RIG);
    this.distance = new DigitDrums(root, DISTANCE_DRUMS.map((n) => COCKPIT_RIG.joints.findIndex((j) => j.name === n)));
    const lamps: Map<string, Box3> = lampBounds(root, COCKPIT_RIG);
    this.spots = new Spots(this.rig, COCKPIT_RIG, lamps);
    this.picker = new Picker(this.spots, new Occluder(root, EYE));
    this.displays = displays ? new CockpitDisplays(lamps) : null;
    if (this.displays) {
      this.scene.add(this.displays.group);
      this.lampMaterials.push(this.displays.glowMaterial);
    }

    this.movers = COCKPIT.controls.flatMap((def) => {
      const channel = channelOf(def);
      return channel ? [{ def, channel, now: NaN, want: NaN, speed: Infinity }] : [];
    });
    this.flood = FLOOD.map(([from, to]) => {
      const l = new SpotLight(0xffb878, 0, 1.6, 0.75, 0.8);
      l.position.set(...from);
      l.target.position.set(...to);
      return l;
    });
  }

  static async load(skins: ReadonlyMap<string, Texture>, fov: number, aspect: number, progress: (part: number) => void = () => {}): Promise<CockpitModel> {
    const gltf = await new GLTFLoader().loadAsync(glbUrl, (e) => progress(e.lengthComputable ? e.loaded / e.total : 0));
    progress(1);
    return new CockpitModel(gltf.scene, skins, fov, aspect);
  }

  /** Makes the drops on the glass at the quality of the preset. Before `warmUp`. */
  addRain(quality: 1 | 2 | 3): void {
    if (this.glass) this.rain = new CanopyRain(this.glass, quality);
  }

  /** Makes the repeater screen at the quality of the preset. Before `warmUp`. */
  addRadarScreen(quality: ScreenQuality): void {
    this.radarScreen = new RadarScreen(quality);
    this.scene.add(this.radarScreen.mesh);
  }

  /** Draws once, so that shaders and textures are ready before the first real frame. */
  warmUp(renderer: WebGLRenderer): void {
    // With the flood lamps and without: each number of lights has its own shaders, and both are kept.
    const { rain, radarScreen } = this;
    if (radarScreen) radarScreen.mesh.visible = true;
    if (rain) { rain.mesh.visible = true; rain.grab(renderer); }
    for (const level of [1, 0]) {
      this.setFlood(level);
      renderer.render(this.scene, this.camera);
    }
    if (rain) rain.mesh.visible = false;
    if (radarScreen) radarScreen.mesh.visible = false;
  }

  /** The light of the time of day. Values only, so nothing is compiled. */
  setTime(t: TimeLook): void {
    this.look = t;
    applyLights(t, this.sun, this.fill, this.ambient);
    this.setSpill(0);
  }

  /** Light that falls in from the flood lights of the stand, 0 .. 1, on top of the least light of the time of day. */
  setSpill(k: number): void {
    const { ambient, cockpitFill } = this.look;
    this.ambient.color.copy(ambient.color).multiplyScalar(ambient.intensity + cockpitFill);
    this.ambient.color.r += SPILL.r * k; this.ambient.color.g += SPILL.g * k; this.ambient.color.b += SPILL.b * k;
    this.ambient.intensity = 1;
  }

  get stickVisible(): boolean {
    return this.stick;
  }

  setStickVisible(on: boolean): void {
    this.stick = on;
    this.rig.setStickVisible(on);
  }

  /** What the centre dot points at. */
  pick(): Spot | null {
    this.camera.updateMatrixWorld();
    return this.picker.pick(this.camera, this.stick);
  }

  /** `sunBody`: direction to the sun in the body frame. `t`: real time for lamp flashing, s. `dt`: since the last call, s. */
  update(sim: Simulation, sunBody: Vector3, t: number, dt: number): void {
    const sys = sim.aircraft.sys;
    this.sun.position.copy(sunBody).multiplyScalar(5);
    this.instruments.update(sim, (ch, v) => this.rig.set(ch, v));
    this.distance.set(this.instruments.distance);
    if (this.lastSys.of !== sys) {
      for (const m of this.movers) m.now = NaN; // another aircraft: no movement from the last one
      this.rig.refresh(); // and its canopy is back
    }
    this.lastSys.of = sys;
    this.moveControls(sys.sw, dt);

    const lit = litLamps(sim, t, this.rig.lampNames);
    for (const n of this.rig.lampNames) this.rig.lamp(n, lit.rig.has(n));
    this.displays?.update(lit.own, sys.dc && sys.aekran.state !== 'off' ? (sys.aekran.display()?.ru ?? '') : null);
    const light = cockpitLights(sim.aircraft);
    this.panel?.emissive.copy(GLOW).multiplyScalar(light.panel);
    this.setFlood(light.flood);
    for (const m of this.lampMaterials) m.color.setScalar(this.look.warningLamps * (sys.dc ? light.lamps : 1)); // without power only the dark glass of the AEKRAN is left
    this.rig.update();
    if (sys.canopy.lost) this.hideCanopy();
  }

  private moveControls(sw: { get(id: string): number; isHeld(id: string): boolean }, dt: number): void {
    for (const m of this.movers) {
      const { kind, id } = m.def;
      const want = channelValue(m.def, kind === 'button' || kind === 'lampButton' ? (sw.isHeld(id) ? 1 : 0) : sw.get(id));
      if (want !== m.want) {
        m.want = want;
        m.speed = MOVE[kind] && Number.isFinite(m.now) ? Math.abs(want - m.now) / MOVE[kind] : Infinity;
      }
      const step = m.speed * dt;
      m.now = !Number.isFinite(m.now) || !(Math.abs(m.want - m.now) > step) ? m.want : m.now + Math.sign(m.want - m.now) * step;
      this.rig.set(m.channel, m.now);
    }
  }

  /** 0 = lamps taken out of the scene, so that they cost nothing by day. */
  private setFlood(level: number): void {
    const on = level > 0;
    if (on !== this.floodOn) {
      this.floodOn = on;
      for (const l of this.flood) {
        if (on) this.scene.add(l, l.target);
        else this.scene.remove(l, l.target);
      }
    }
    for (const l of this.flood) l.intensity = FLOOD_FULL * level;
  }

  private hideCanopy(): void {
    COCKPIT_RIG.joints.forEach((j, i) => {
      if (j.ops.some((o) => o.ch === 'canopy')) this.rig.matrixOf(i).makeScale(0, 0, 0);
    });
  }
}
