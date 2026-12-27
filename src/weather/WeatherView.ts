/**
 * The weather as it is drawn, and what of it is heard: light by height, clouds, rain, lightning. It reads the camera and
 * the wind and never writes to the simulation. Only values change from one weather to the next, so nothing is compiled.
 */
import * as THREE from 'three';
import { LIGHTNING, RAIN, WEATHERS, type Weather, type WeatherKind } from '../data/weather';
import type { TimeLook } from '../data/timeOfDay';
import type { WeatherQuality } from '../Graphics';
import { Bolt } from './Bolt';
import { Clouds } from './Clouds';
import { CloudNoise } from './cloudNoise';
import { Lightning, type Thunder } from './Lightning';
import { RainStreaks, type RainLight } from './RainStreaks';
import { WeatherLook, placeInClouds, smoothstep, visibility, type CloudPlace } from './look';

/** Contrast is gone at this many times 1 / density of the haze: nothing behind it needs to be drawn. */
const GONE = 2.6;
/** The far plane is never nearer than this, m: the aircraft in the chase view and the lamps round it. */
const LEAST_FAR = 350;

export interface WeatherFrame {
  /** Seconds since the last frame; 0 while the flight stands still. */
  dt: number;
  /** Mean wind and wind now, world frame, m/s. */
  wind: THREE.Vector3;
  /** No rain here: inside a shelter or building. */
  sheltered: boolean;
  /** No streaks nearer to the eye than this, m. */
  clear: number;
  light: RainLight;
}
/** What the frame needs besides the light. */
export interface WeatherResult { look: TimeLook; visibility: number; far: number; groundHidden: boolean }

export class WeatherView {
  weather: Weather = 'clear';
  readonly clouds: Clouds;
  readonly rain: RainStreaks;
  readonly bolt: Bolt;
  /** Thunder that is heard in this frame. */
  heard: Thunder[] = [];
  /** Rain where the camera is, 0 .. 1, a shelter included; and above it the roof is not. */
  rainHere = 0;
  /** Light of the lightning now, 0 .. 1. */
  flash = 0;
  place: CloudPlace = { light: 1, open: 1, inside: 0 };
  /** 0 under the clouds .. 1 above them. */
  above = 0;
  readonly look: WeatherLook;
  private kind: WeatherKind = WEATHERS.clear;
  private lightning: Lightning | null = null;
  /** How far the clouds have drifted, m. */
  private readonly drift = new THREE.Vector2();
  private readonly last = new THREE.Vector3(Infinity, 0, 0);
  private readonly past = new THREE.Vector3();
  private readonly foot = new THREE.Vector3();
  private readonly flashCol: THREE.IUniform<THREE.Color>;
  private readonly flashDir: THREE.IUniform<THREE.Vector3>;
  private shelter = 0;

  constructor(t: TimeLook, q: WeatherQuality, atlas: THREE.Texture, private readonly viewDistance: number, readonly sky: { uCover: THREE.IUniform; uBase: THREE.IUniform; uCloudCol: THREE.IUniform; uCloudAt: THREE.IUniform; tCloud: THREE.IUniform; uFlashCol: THREE.IUniform<THREE.Color>; uFlashDir: THREE.IUniform<THREE.Vector3> }) {
    const noise = new CloudNoise();
    this.look = new WeatherLook(t);
    sky.tCloud.value = noise.map; this.flashCol = sky.uFlashCol; this.flashDir = sky.uFlashDir;
    this.clouds = new Clouds(noise, atlas, q, viewDistance, { col: this.flashCol, dir: this.flashDir });
    this.rain = new RainStreaks(q.rainStreaks); this.bolt = new Bolt(q.boltBranches);
  }
  get objects(): THREE.Object3D[] { return [...this.clouds.objects, this.rain.mesh, this.bolt.mesh]; }

  /** Another weather, at once. `seed`: of the lightning. */
  set(w: Weather, seed: number): void {
    this.weather = w; this.kind = WEATHERS[w];
    this.clouds.set(this.kind.cloud);
    this.lightning = this.kind.look.lightning ? new Lightning(seed) : null;
    this.heard = []; this.flash = 0; this.rainHere = 0; this.above = 0; this.last.setX(Infinity); this.drift.set(0, 0); this.shelter = 0;
    this.flashCol.value.setRGB(0, 0, 0); this.rain.mesh.visible = this.bolt.mesh.visible = false; this.sky.uCover.value = 0;
  }

  /** The strokes so far, for tests and pictures. */
  get storm(): Lightning | null { return this.lightning; }

  /** Before the frame is lit. `clearVisibility`: what the clear sky of this time would have here. */
  update(t: TimeLook, clearVisibility: number, at: THREE.Vector3, camera: THREE.PerspectiveCamera, origin: THREE.Vector3, pictureHeight: number, f: WeatherFrame): WeatherResult {
    const { kind, clouds } = this, c = kind.cloud, { dt } = f;
    this.drift.x += f.wind.x * dt; this.drift.y += f.wind.z * dt;
    const x = at.x - this.drift.x, z = at.z - this.drift.y;
    this.place = placeInClouds(kind, at.y, clouds.topAt(x, z), clouds.inside(x, at.y, z));
    this.above = c ? smoothstep(c.base_m, c.top_m, at.y) : 0;
    this.strike(dt, at, origin, c?.base_m ?? 1000);
    const look = this.look.set(t, kind, this.place, this.flash);
    const seen = visibility(kind, this.place, at.y, clearVisibility), density = Math.sqrt(3) / seen;
    const far = Math.min(this.viewDistance * 1.15, Math.max(LEAST_FAR, GONE / density));

    if (c) {
      const s = this.sky;
      s.uCover.value = c.closed ? 1 - this.place.open : 0;
      s.uBase.value.set(Math.max(4, c.base_m - at.y), c.torn, c.dark, density); s.uCloudCol.value.copy(this.look.cloud).multiplyScalar(1 - 0.12 * c.torn);
      s.uCloudAt.value.set(x, z);
      clouds.update(x, at.y, z, camera.position, origin.y, look, density);
    }
    this.fall(dt, at, camera, pictureHeight, look, f);
    return { look, visibility: seen, far, groundHidden: !!c?.closed && at.y > c.base_m + 260 };
  }

  private fall(dt: number, at: THREE.Vector3, camera: THREE.PerspectiveCamera, pictureHeight: number, look: TimeLook, f: WeatherFrame): void {
    const amount = this.kind.look.rain, base = this.kind.cloud?.base_m ?? 0;
    this.shelter += ((f.sheltered ? 1 : 0) - this.shelter) * (1 - Math.exp(-dt / 0.35));
    this.rainHere = amount * (1 - smoothstep(base + RAIN.fadeFrom_m, base + RAIN.fadeTo_m, at.y)) * (1 - this.shelter);
    if (dt > 0) {
      const { past, last } = this, jump = !(last.distanceToSquared(at) < (700 * dt + 30) ** 2);
      past.set(f.wind.x, f.wind.y - RAIN.fall_mps, f.wind.z);
      if (!jump) { past.x -= (at.x - last.x) / dt; past.y -= (at.y - last.y) / dt; past.z -= (at.z - last.z) / dt; }
      last.copy(at);
    }
    this.rain.update(dt, this.rainHere, this.past, f.clear, look.horizon, f.light, camera, pictureHeight);
  }

  private strike(dt: number, at: THREE.Vector3, origin: THREE.Vector3, base: number): void {
    const { lightning } = this; this.heard = [];
    if (!lightning) return;
    this.heard = lightning.step(dt, at);
    const l = lightning.level, { flash } = lightning;
    if (!flash || l === 0) { this.flash = 0; this.flashCol.value.setRGB(0, 0, 0); this.bolt.mesh.visible = false; return; }
    const d = Math.hypot(flash.x - at.x, flash.z - at.z);
    // A far flash lights less than a near one.
    this.flash = l * Math.min(1, (LIGHTNING.distance_m.bolt[0]! * 1.6) / Math.max(d, 1)) ** 0.7;
    this.flashDir.value.set(flash.x - at.x, base + 500 - at.y, flash.z - at.z).normalize();
    this.flashCol.value.setRGB(0.80, 0.88, 1).multiplyScalar(this.flash * 0.75);
    this.foot.set(flash.x - origin.x, -origin.y, flash.z - origin.z);
    this.bolt.update(this.foot, base * 1.02, flash.shape, flash.bolt ? l * (1 - this.place.inside) : 0, 0.0009, 0.0015);
  }
  dispose(): void { this.clouds.dispose(); this.rain.dispose(); this.bolt.dispose(); }
}
