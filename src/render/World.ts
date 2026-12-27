import { AmbientLight, Color, CustomToneMapping, DirectionalLight, HemisphereLight, PerspectiveCamera, Scene, ShaderChunk, TextureLoader, Vector3, WebGLRenderer, type Texture } from 'three';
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
import { LAMP_REACH, WEATHERS, type Weather } from '../data/weather';
import { WeatherView, type WeatherFrame } from '../weather/WeatherView';
import { PIERCE, type Lamp } from './Lamps';
import { wetUniforms } from './airfield/fieldLights';
import { Areas } from '../core/polygon';
import { hazeDensity } from '../world/Atmosphere';
import atlasUrl from '../../data/weather-textures/cloud-atlas.webp?url';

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
/** Lit walls as weak wide lamps, one for each stretch of a building, to be mirrored in wet concrete. */
function litWalls(): Lamp[] {
  const color = new Color(0xffc27a);
  return MAP.airfield.layout.colliders.filter((c) => c.kind === 'building' || c.kind === 'tower').flatMap((c) => {
    const a = (c.heading * Math.PI) / 180, long = c.hx > c.hz, half = Math.max(c.hx, c.hz), n = Math.max(1, Math.round(half / 12));
    return Array.from({ length: n }, (_, i): Lamp => {
      const s = ((i + 0.5) / n) * 2 * half - half, [dx, dz] = long ? [Math.cos(a), Math.sin(a)] : [-Math.sin(a), Math.cos(a)];
      return { at: [c.x + dx * s, 3, c.z + dz * s], color, strength: 0.28, size: 5 };
    });
  });
}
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
  time: TimeOfDay = 'day';
  readonly weather: WeatherView;
  private readonly atlas: Promise<unknown>;
  private readonly resting: WeatherFrame;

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
    let atlas!: Texture;
    this.atlas = new Promise((done) => (atlas = new TextureLoader().load(atlasUrl, done, undefined, done)));
    this.weather = new WeatherView(this.look, preset.weather, atlas, view, this.atmosphere.cloud);
    this.scene.add(...this.weather.objects);
    wetUniforms.tPuddle.value = this.weather.clouds.noise.map;
    this.resting = { dt: 0, wind: new Vector3(), sheltered: false, clear: 1, light: { beamAt: this.exterior.beam.position, beamDir: new Vector3(), beam: 0, beamAngle: 0.3, flood: 0 } };
    this.setTime('day');
  }

  /** Changes the light at once. Only values change, never the number of lights or shadows: nothing is compiled. */
  setTime(time: TimeOfDay): void {
    this.time = time;
    this.light(TIMES[time]);
  }

  /** Another weather, at once. `seed`: of the lightning. */
  setWeather(w: Weather, seed = Math.floor(Math.random() * 2 ** 32)): void {
    this.weather.set(w, seed);
    PIERCE.value = LAMP_REACH[w];
    wetUniforms.uWet.value = WEATHERS[w].sim.wet ? 1 : 0;
    if (this.airfield) this.airfield.group.visible = true;
    if (this.landscape) { this.landscape.group.visible = true; this.landscape.terrain.reach = Infinity; }
    this.camera.far = this.preset.landscape.viewDistance_m * 1.15;
    this.camera.updateProjectionMatrix();
    this.light(TIMES[this.time]);
  }

  private light(t: TimeLook): void {
    this.look = t;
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
    await this.atlas;
    this.landscape = await Landscape.load(mapFile, this.atmosphere, landscape, lights.townLights, render.anisotropy, shadows !== null);
    this.landscape.towns.setLevel(this.look.lamps);
    this.scene.add(this.landscape.group);
  }

  /** Loads the airfield at the quality of the preset. */
  async loadAirfield(): Promise<void> {
    const { airfield, render, shadows } = this.preset, paved = new Areas(MAP.paved);
    this.airfield = await Airfield.load(MAP.airfield.layout, airfield, AIRCRAFT_POINTS, render.anisotropy, shadows !== null, this.preset.weather.reflections ? { paved: (x, z) => paved.contains(x + AIRFIELD_AT.x, z + AIRFIELD_AT.z), windows: litWalls() } : null);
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

  /**
   * Re-centres the floating origin on the camera and moves the static world. Call once per frame. `time`: seconds, for the waves.
   * `air`: what the weather needs of this frame; without it the weather stands still.
   */
  place(cameraWorld: Vector3, time: number, air?: Pick<WeatherFrame, 'dt' | 'wind' | 'clear'>): void {
    // A new start puts the camera elsewhere: build what it sees at once, not over many frames.
    const jump = !(cameraWorld.distanceToSquared(this.placed) < 3000 ** 2);
    this.placed.copy(cameraWorld);
    this.origin.update(cameraWorld);
    this.origin.toLocal(cameraWorld, this.camera.position);
    if (this.airfield) {
      this.origin.toLocal(AIRFIELD_AT, this.airfield.group.position);
      this.airfield.update(this.fieldCamera.subVectors(cameraWorld, AIRFIELD_AT), this.crew);
    }
    this.atmosphere.update(cameraWorld.y, this.camera.position, this.height, this.weather.weather === 'clear' ? undefined : this.placeWeather(cameraWorld, air));
    this.landscape!.update(cameraWorld, this.origin, time, jump);
    if (this.look.lamps > 0) {
      const { density } = this.atmosphere.fog, { fov } = this.camera;
      this.airfield?.light.lamps.update(this.fieldCamera, density, fov, this.height);
      this.airfield?.light.mirrored?.update(this.fieldCamera, density, this.look.lamps);
      this.landscape!.towns.update(cameraWorld, density, fov, this.height);
    }
  }

  /** Light, haze and far plane for where the camera is in the weather. */
  private placeWeather(at: Vector3, air?: Pick<WeatherFrame, 'dt' | 'wind' | 'clear'>): { visibility: number; far: number } {
    const f = Object.assign(this.resting, air ?? { dt: 0 }), t = TIMES[this.time], { beam } = this.exterior, { viewDistance_m } = this.preset.landscape;
    f.sheltered = this.insideBuilding(at);
    f.light.beam = beam.intensity; f.light.beamAngle = beam.angle; f.light.beamDir.subVectors(beam.target.position, beam.position).normalize();
    f.light.flood = this.floodAt(at).k;
    const r = this.weather.update(t, Math.sqrt(3) / hazeDensity(at.y, t.visibility_m, viewDistance_m), at, this.camera, this.origin.origin, this.height, f);
    this.light(r.look);
    wetUniforms.uWetSky.value.copy(r.look.horizon); wetUniforms.uWetHigh.value.copy(this.weather.look.cloud).multiplyScalar(0.8);
    if (this.airfield) this.airfield.group.visible = !r.groundHidden;
    this.landscape!.group.visible = !r.groundHidden;
    this.landscape!.terrain.reach = r.far * 1.1;
    if (Math.abs(this.camera.far - r.far) > 0.5) { this.camera.far = r.far; this.camera.updateProjectionMatrix(); }
    return r;
  }

  /** Everything that only some times of day and weathers show, drawn once with `draw`: its shaders are then ready. */
  warmUp(draw: () => void): void {
    const all = [this.atmosphere.stars, this.exterior.lamps.points, this.landscape!.towns.points, ...this.weather.objects, ...(this.airfield ? [this.airfield.light.lamps.points, ...(this.airfield.light.mirrored ? [this.airfield.light.mirrored.mesh] : [])] : [])];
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
