import { AmbientLight, DirectionalLight, FogExp2, HemisphereLight, Mesh, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import { FloatingOrigin } from '../core/FloatingOrigin';
import { Terrain } from '../world/Terrain';
import { createSky, HORIZON } from '../world/Sky';
import { Anchored, createAirfield } from '../world/Airfield';

/** Fixed internal resolution (Low preset): 720p, CSS scales the canvas to fit. */
export const WIDTH = 1280;
export const HEIGHT = 720;
export const FAR = 90_000; // m

/**
 * Renderer, scene, lighting, sky, terrain and airfield shared by the
 * flight and benchmark modes. Everything is placed relative to the floating
 * origin each frame via `place`.
 */
export class World {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(60, WIDTH / HEIGHT, 1, FAR);
  readonly origin = new FloatingOrigin(2000);
  readonly terrain = new Terrain();
  readonly sky: Mesh;
  readonly anchors: Anchored[];

  constructor(parent: HTMLElement) {
    this.renderer = new WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(WIDTH, HEIGHT, false);
    this.renderer.info.autoReset = false;
    parent.append(this.renderer.domElement);

    this.scene.fog = new FogExp2(HORIZON.getHex(), 2.6e-5); // ~60 km visibility haze
    this.scene.background = HORIZON.clone();
    // Sun from the south-west at ~40° elevation, sky/ground fill.
    const sun = new DirectionalLight(0xfff4e6, 2.4);
    sun.position.set(-0.45, 0.64, 0.62);
    this.scene.add(sun, new HemisphereLight(0xbfd2e6, 0x4a4a3c, 0.9), new AmbientLight(0xffffff, 0.15));
    this.sky = createSky(FAR * 0.95);
    this.scene.add(this.sky, this.terrain.group);
    const { group, anchors } = createAirfield();
    this.scene.add(group);
    this.anchors = anchors;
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
