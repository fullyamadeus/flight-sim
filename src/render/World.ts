import { MeshLambertMaterial, AmbientLight, DirectionalLight, FogExp2, HemisphereLight, Mesh, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import { renderSize, type GraphicsPreset } from '../Graphics';
import { FloatingOrigin } from '../core/FloatingOrigin';
import { Terrain } from '../world/Terrain';
import type { FileUrl } from '../world/Landscape';
import { createSky, HORIZON } from '../world/Sky';
import { AIRFIELD_ELEVATION } from '../world/heightfield';
import { MAP } from '../data/map';
import { MIG29A } from '../data/aircraft';
import { AirfieldCollision } from '../sim/AirfieldCollision';
import type { CrewState } from '../sim/standCrew';
import { Airfield, type AircraftPoints } from './airfield/Airfield';
import { SunShadow } from './SunShadow';

/** Direction to the sun: south-west, about 40° above the horizon. */
export const SUN = new Vector3(-0.45, 0.64, 0.62).normalize();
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
export const FAR = 90_000; // m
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
  readonly camera = new PerspectiveCamera(60, 16 / 9, 1, FAR);
  /** Size of the picture, pixels; CSS scales the canvas to fit the window. */
  width = 0;
  height = 0;
  /** Medium and High only. */
  readonly sunShadow: SunShadow | null;
  readonly origin = new FloatingOrigin(2000);
  readonly terrain = new Terrain(new MeshLambertMaterial({ color: 0x4a5434 })); // plain until the next step of M4.4
  readonly sky: Mesh;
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
    parent.append(this.renderer.domElement);

    this.scene.fog = new FogExp2(HORIZON.getHex(), 2.6e-5); // ~60 km visibility haze
    this.scene.background = HORIZON.clone();
    // Sun and sky/ground fill.
    const sun = new DirectionalLight(0xfff4e6, 2.4);
    sun.position.copy(SUN);
    this.scene.add(sun, sun.target, new HemisphereLight(0xbfd2e6, 0x4a4a3c, 0.9), new AmbientLight(0xffffff, 0.15));
    this.sunShadow = preset.shadows ? new SunShadow(sun, preset.shadows, this.renderer) : null;
    this.sky = createSky(FAR * 0.95);
    this.scene.add(this.sky, this.terrain.group);
  }

  /** Is this world point inside a building or shelter? Masts and vehicles do not count: they hide little. */
  readonly insideBuilding = (p: Vector3): boolean => {
    this.solidPoint[0].subVectors(p, AIRFIELD_AT);
    return this.solidPoint[0].y < 25 && BUILDINGS.hit(this.solidPoint) !== null;
  };

  /** Loads the airfield at the quality of the preset. */
  async loadAirfield(): Promise<void> {
    const { airfield, render, shadows } = this.preset;
    this.airfield = await Airfield.load(MAP.airfield.layout, airfield, AIRCRAFT_POINTS, render.anisotropy, shadows !== null);
    this.airfield.group.name = 'airfield';
    this.scene.add(this.airfield.group);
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

  /** Re-centres the floating origin on the camera and moves the static world. Call once per frame. */
  place(cameraWorld: Vector3): void {
    this.origin.update(cameraWorld);
    this.origin.toLocal(cameraWorld, this.camera.position);
    if (this.airfield) {
      this.origin.toLocal(AIRFIELD_AT, this.airfield.group.position);
      this.airfield.update(this.fieldCamera.subVectors(cameraWorld, AIRFIELD_AT), this.crew);
    }
    this.sky.position.copy(this.camera.position);
    this.terrain.update(cameraWorld, this.origin);
  }

  gpuName(): string {
    const gl = this.renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  }
}
