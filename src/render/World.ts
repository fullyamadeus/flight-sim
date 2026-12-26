import { AmbientLight, DirectionalLight, FogExp2, HemisphereLight, Mesh, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import { renderSize, type GraphicsPreset } from '../Graphics';
import { FloatingOrigin } from '../core/FloatingOrigin';
import { Terrain } from '../world/Terrain';
import { createSky, HORIZON } from '../world/Sky';
import { Anchored, createAirfield } from '../world/Airfield';
import { SunShadow } from './SunShadow';

/** Direction to the sun: south-west, about 40° above the horizon. */
export const SUN = new Vector3(-0.45, 0.64, 0.62).normalize();
export const FAR = 90_000; // m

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
  readonly terrain = new Terrain();
  readonly sky: Mesh;
  readonly anchors: Anchored[];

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
    const { group, anchors } = createAirfield();
    this.scene.add(group);
    this.anchors = anchors;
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
    for (const a of this.anchors) this.origin.toLocal(a.world, a.object.position);
    this.sky.position.copy(this.camera.position);
    this.terrain.update(cameraWorld, this.origin);
  }

  gpuName(): string {
    const gl = this.renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  }
}
