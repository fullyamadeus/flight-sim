import { AmbientLight, CustomToneMapping, DirectionalLight, HemisphereLight, PerspectiveCamera, Scene, ShaderChunk, Vector3, WebGLRenderer } from 'three';
import { renderSize, type GraphicsPreset } from '../Graphics';
import { FloatingOrigin } from '../core/FloatingOrigin';
import { TIMES, type TimeLook, type TimeOfDay } from '../data/timeOfDay';
import { Atmosphere } from '../world/Atmosphere';
import { Landscape, type FileUrl } from '../world/Landscape';
import type { Terrain } from '../world/Terrain';
import { AIRFIELD_ELEVATION } from '../world/heightfield';
import { MAP } from '../data/map';
import { MIG29A } from '../data/aircraft';
import { AirfieldCollision } from '../sim/AirfieldCollision';
import type { CrewState } from '../sim/standCrew';
import { Airfield, type AircraftPoints } from './airfield/Airfield';
import { applyLights } from './lights';
import { ExteriorLights } from './exteriorLights';
import { SunShadow } from './SunShadow';

/**
 * Brightness: one multiplication at the end of every shader, no extra pass. three has a slot for an own tone mapping
 * and gives it the exposure; unlike its linear one it must not clip, because the haze is mixed in afterwards.
 */
ShaderChunk.tonemapping_pars_fragment = ShaderChunk.tonemapping_pars_fragment.replace(
  'vec3 CustomToneMapping( vec3 color ) { return color; }',
  'vec3 CustomToneMapping( vec3 color ) { return color * toneMappingExposure; }',
);
/** Shaders work in linear light, the slider in what the eye sees. */
const EXPOSURE_GAMMA = 2.2;

/** Where the airfield's own frame sits in the world. */
const AIRFIELD_AT = new Vector3(MAP.airfield.position[0], AIRFIELD_ELEVATION, MAP.airfield.position[1]);
/** What the chase camera stays out of: buildings, and whole shelters, the open ones too. */
const BUILDINGS = new AirfieldCollision([
  ...MAP.airfield.layout.colliders.filter((c) => c.kind === 'building' || c.kind === 'tower'),
  ...MAP.airfield.layout.shelters.map((s) => ({ kind: 'shelter', x: s.x, z: s.z, heading: s.heading, hx: 11, hz: 14, y0: 0, y1: 8.6 })),
]);
const gear = MIG29A.gear;
/** Where the ground crew's things meet the parked aircraft. */
const AIRCRAFT_POINTS: AircraftPoints = { mainWheels: [gear.left, gear.right].map(([x, , z]) => [x, z]), ladder: [-1.54, -4.5], powerSocket: [-0.93, 1.05, -1.2] };
/** Files of the map, and the three the airfield shares with it. */
const FILES = import.meta.glob<string>(['../../data/maps/baltic/*.{bin,jpg,png,glb}', '../../data/maps/baltic/{places,roads}.json', '../../data/airfields/damgarten/{grass.jpg,trees.png,trim.jpg}'], { query: '?url', import: 'default', eager: true });
export const mapFile: FileUrl = (name) => {
  const k = Object.keys(FILES).find((f) => f.endsWith(`/${name}`));
  if (!k) throw new Error(`no map file ${name}`);
  return FILES[k];
};

/**
 * Renderer, scene, lighting, sky, terrain and airfield shared by the
 * flight and benchmark modes. Everything is placed relative to the floating
 * origin each frame via `place`. The graphics preset sets the picture size,
 * antialiasing and shadows.
 */
export class World {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(60, 16 / 9, 1, 100_000);
  /** Size of the picture, pixels; CSS scales the canvas to fit the window. */
  width = 0;
  height = 0;
  /** Medium and High only. */
  readonly sunShadow: SunShadow | null;
  private readonly sun = new DirectionalLight();
  private readonly fill = new HemisphereLight();
  private readonly ambient = new AmbientLight();
  /** Lamps of the aircraft, and the landing light: the only light source besides the sky, always in the scene. */
  readonly exterior = new ExteriorLights();
  /** The time of day shown. */
  look: TimeLook = TIMES.day;
  readonly origin = new FloatingOrigin(2000);
  readonly atmosphere: Atmosphere;
  private landscape: Landscape | null = null;
  private airfield: Airfield | null = null;
  /** What the ground crew has done; the airfield shows it. */
  readonly crew: CrewState = { chocksIn: false, groundPower: false, ladder: false };
  private readonly fieldCamera = new Vector3();
  private readonly solidPoint = [new Vector3()];

  constructor(parent: HTMLElement, readonly preset: GraphicsPreset) {
    this.renderer = new WebGLRenderer({ antialias: preset.render.antialias, powerPreference: 'high-performance', stencil: false });
    this.renderer.setPixelRatio(1);
    this.resize();
    this.renderer.info.autoReset = false;
    this.renderer.toneMapping = CustomToneMapping;
    parent.append(this.renderer.domElement);

    const view = preset.landscape.viewDistance_m;
    this.camera.far = view * 1.15;
    this.camera.updateProjectionMatrix();
    this.atmosphere = new Atmosphere(this.look, view, preset.lights.stars);
    this.scene.fog = this.atmosphere.fog;
    this.scene.add(this.sun, this.sun.target, this.fill, this.ambient, this.exterior.beam, this.exterior.beam.target);
    this.sunShadow = preset.shadows ? new SunShadow(this.sun, preset.shadows, this.renderer) : null;
    this.scene.add(this.atmosphere.sky, this.atmosphere.stars);
    this.setTime('day');
  }

  /** Changes the light at once. Only values change, never the number of lights or shadows: nothing is compiled. */
  setTime(time: TimeOfDay): void {
    const t = (this.look = TIMES[time]);
    applyLights(t, this.sun, this.fill, this.ambient);
    this.sun.position.copy(t.toLight);
    this.sunShadow?.setStrength(t.light.shadow);
    this.atmosphere.set(t);
    this.airfield?.light.setLevel(t.lamps);
    this.landscape?.towns.setLevel(t.lamps);
    this.stillShadows(this.still);
  }

  private still = false;
  /** `on`: the shadow map is drawn on demand, not every frame (menu). Never where the time has no shadows. */
  stillShadows(on: boolean): void {
    this.still = on;
    this.renderer.shadowMap.autoUpdate = !on && this.look.light.shadow > 0;
  }

  /** Is this world point inside a building or shelter? Masts and vehicles do not count: they hide little. */
  readonly insideBuilding = (p: Vector3): boolean => {
    this.solidPoint[0].subVectors(p, AIRFIELD_AT);
    return this.solidPoint[0].y < 25 && BUILDINGS.hit(this.solidPoint) !== null;
  };

  /** 1 = as made. Changes the 3D picture only. */
  setBrightness(v: number): void {
    const k = v ** EXPOSURE_GAMMA;
    this.renderer.toneMappingExposure = k;
    this.atmosphere.setExposure(k);
  }

  get terrain(): Terrain {
    return this.landscape!.terrain;
  }

  /** Loads the map at the quality of the preset. The heights must be loaded before. */
  async loadLandscape(): Promise<void> {
    const { landscape, lights, render, shadows } = this.preset;
    this.landscape = await Landscape.load(mapFile, this.atmosphere, landscape, lights.townLights, render.anisotropy, shadows !== null);
    this.landscape.towns.setLevel(this.look.lamps);
    this.scene.add(this.landscape.group);
  }

  /** Loads the airfield at the quality of the preset. */
  async loadAirfield(): Promise<void> {
    const { airfield, render, shadows } = this.preset;
    this.airfield = await Airfield.load(MAP.airfield.layout, airfield, AIRCRAFT_POINTS, render.anisotropy, shadows !== null);
    this.airfield.group.name = 'airfield';
    this.scene.add(this.airfield.group);
    this.airfield.light.setLevel(this.look.lamps);
  }

  /** Fits the picture to the window as the preset asks. Returns true if its size changed. */
  resize(): boolean {
    const { width, height } = renderSize(this.preset, innerWidth, innerHeight);
    if (width === this.width && height === this.height) return false;
    this.width = width;
    this.height = height;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    return true;
  }

  private readonly placed = new Vector3(Infinity, 0, 0);

  /** Re-centres the floating origin on the camera and moves the static world. Call once per frame. `time`: seconds, for the waves. */
  place(cameraWorld: Vector3, time: number): void {
    // A new start puts the camera elsewhere: build what it sees at once, not over many frames.
    const jump = !(cameraWorld.distanceToSquared(this.placed) < 3000 ** 2);
    this.placed.copy(cameraWorld);
    this.origin.update(cameraWorld);
    this.origin.toLocal(cameraWorld, this.camera.position);
    if (this.airfield) {
      this.origin.toLocal(AIRFIELD_AT, this.airfield.group.position);
      this.airfield.update(this.fieldCamera.subVectors(cameraWorld, AIRFIELD_AT), this.crew);
    }
    this.atmosphere.update(cameraWorld.y, this.camera.position, this.height);
    this.landscape!.update(cameraWorld, this.origin, time, jump);
    if (this.look.lamps > 0) {
      const { density } = this.atmosphere.fog, { fov } = this.camera;
      this.airfield?.light.lamps.update(this.fieldCamera, density, fov, this.height);
      this.landscape!.towns.update(cameraWorld, density, fov, this.height);
    }
  }

  /** Everything that only some times of day show, drawn once with `draw`: its shaders are then ready. */
  warmUp(draw: () => void): void {
    const all = [this.atmosphere.stars, this.exterior.lamps.points, this.landscape!.towns.points, ...(this.airfield ? [this.airfield.light.lamps.points] : [])];
    const seen = all.map((o) => o.visible);
    for (const o of all) o.visible = true;
    draw();
    all.forEach((o, i) => (o.visible = seen[i]!));
  }

  /** Flood light where the aircraft stands: strength 0 .. 1 and direction it comes from (world x, z). */
  floodAt(p: Vector3): { k: number; dx: number; dz: number } {
    const f = this.airfield && this.look.lamps > 0 && p.y - AIRFIELD_AT.y < 15 ? this.airfield.light.at(p.x - AIRFIELD_AT.x, p.z - AIRFIELD_AT.z) : { k: 0, dx: 0, dz: 0 };
    f.k *= this.look.lamps;
    return f;
  }

  gpuName(): string {
    const gl = this.renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  }
}
