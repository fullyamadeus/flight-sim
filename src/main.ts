import {
  AmbientLight,
  DirectionalLight,
  FogExp2,
  HemisphereLight,
  PerspectiveCamera,
  Quaternion,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three';
import './style.css';
import { FixedStepLoop } from './core/FixedStepLoop';
import { FloatingOrigin } from './core/FloatingOrigin';
import { Terrain } from './world/Terrain';
import { createSky, HORIZON } from './world/Sky';
import { createAirfield } from './world/Airfield';
import { heightAt } from './world/heightfield';
import { createPlaceholderAirframe } from './aircraft/PlaceholderAirframe';
import { BENCH_DURATION, BenchmarkFlight, FlightState } from './bench/BenchmarkFlight';
import { BenchmarkRecorder } from './bench/BenchmarkRecorder';
import { StatsOverlay } from './ui/StatsOverlay';

// Fixed internal resolution: the target is 720p; CSS scales the canvas to fit.
const WIDTH = 1280;
const HEIGHT = 720;
const SIM_DT = 1 / 120; // s
const FAR = 90_000; // m

const renderer = new WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
renderer.setPixelRatio(1);
renderer.setSize(WIDTH, HEIGHT, false);
renderer.info.autoReset = true;
document.body.append(renderer.domElement);

const scene = new Scene();
scene.fog = new FogExp2(HORIZON.getHex(), 2.6e-5); // ~60 km visibility haze
scene.background = HORIZON.clone();

const camera = new PerspectiveCamera(60, WIDTH / HEIGHT, 1, FAR);

// Lighting: sun from the south-west at ~40° elevation, sky/ground fill.
const sun = new DirectionalLight(0xfff4e6, 2.4);
sun.position.set(-0.45, 0.64, 0.62);
scene.add(sun, new HemisphereLight(0xbfd2e6, 0x4a4a3c, 0.9), new AmbientLight(0xffffff, 0.15));

const sky = createSky(FAR * 0.95);
scene.add(sky);

const terrain = new Terrain();
scene.add(terrain.group);

const { group: airfield, anchors } = createAirfield();
scene.add(airfield);

const airframe = createPlaceholderAirframe();
scene.add(airframe);

const origin = new FloatingOrigin(2000);
const flight = new BenchmarkFlight();
const loop = new FixedStepLoop(SIM_DT, (_dt, t) => flight.step(t));
let recorder = new BenchmarkRecorder();
let benchDone = false;

const overlay = new StatsOverlay(document.body, gpuName(renderer));

type View = 'chase' | 'cockpit';
let view: View = 'chase';
addEventListener('keydown', (e) => {
  if (e.code === 'KeyV') view = view === 'chase' ? 'cockpit' : 'chase';
  else if (e.code === 'KeyH') overlay.toggle();
  else if (e.code === 'KeyR') restart();
});

function restart(): void {
  loop.reset();
  flight.step(0);
  flight.step(0);
  recorder = new BenchmarkRecorder();
  benchDone = false;
  overlay.hideReport();
}

const render: FlightState = { position: new Vector3(), orientation: new Quaternion(), speed: 0 };
const camWorld = new Vector3();
const offset = new Vector3();
const CHASE = new Vector3(0, 4.5, 24);
const COCKPIT = new Vector3(0, 1.05, -5.6);

let last = performance.now();
let lastCalls = 0;
let lastTris = 0;

function frame(now: number): void {
  requestAnimationFrame(frame);
  const frameMs = Math.min(now - last, 1000);
  last = now;

  const { alpha } = loop.advance(frameMs / 1000);
  flight.interpolate(alpha, render);

  // Camera in world coordinates (float64 on the CPU).
  offset.copy(view === 'chase' ? CHASE : COCKPIT).applyQuaternion(render.orientation);
  camWorld.copy(render.position).add(offset);
  const ground = heightAt(camWorld.x, camWorld.z) + 2;
  if (camWorld.y < ground) camWorld.y = ground;
  origin.update(camWorld);

  // Everything goes to the GPU relative to the floating origin.
  origin.toLocal(camWorld, camera.position);
  camera.quaternion.copy(render.orientation);
  origin.toLocal(render.position, airframe.position);
  airframe.quaternion.copy(render.orientation);
  airframe.visible = view === 'chase';
  for (const a of anchors) origin.toLocal(a.world, a.object.position);
  sky.position.copy(camera.position);
  terrain.update(camWorld, origin);

  renderer.render(scene, camera);
  lastCalls = renderer.info.render.calls;
  lastTris = renderer.info.render.triangles;

  const t = loop.time;
  if (!benchDone) {
    recorder.record(t, frameMs, lastCalls, lastTris);
    if (t >= BENCH_DURATION) {
      benchDone = true;
      const result = recorder.result();
      (window as unknown as { benchResult: unknown }).benchResult = result;
      console.log('[benchmark]', JSON.stringify({ gpu: gpuName(renderer), ...result }));
      overlay.showReport(result);
    }
  }

  overlay.update(
    { frameMs, drawCalls: lastCalls, triangles: lastTris },
    {
      chunks: terrain.visibleCount,
      chunksCached: terrain.cachedCount,
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      altitude: render.position.y,
      speed: render.speed,
      simTime: t,
      benchDuration: BENCH_DURATION,
      benchDone,
      view,
    },
  );
}

function gpuName(r: WebGLRenderer): string {
  const gl = r.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
}

requestAnimationFrame((t) => {
  last = t;
  frame(t);
});
