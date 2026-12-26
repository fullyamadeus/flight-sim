import { Quaternion, Vector3 } from 'three';
import { FixedStepLoop } from '../core/FixedStepLoop';
import { heightAt } from '../world/heightfield';
import { BENCH_DURATION, BenchmarkFlight, FlightState } from '../bench/BenchmarkFlight';
import { BenchmarkRecorder } from '../bench/BenchmarkRecorder';
import { StatsOverlay } from '../ui/StatsOverlay';
import { AircraftModel } from '../render/AircraftModel';
import { exteriorRest } from '../sim/Exterior';
import { mapFile, World } from '../render/World';
import { loadHeights } from '../world/Landscape';
import { isPresetName, preset } from '../Graphics';

/** M1 performance test: scripted flight, fixed views, PASS/FAIL report. The aircraft is the real exterior model, gear up.
 * Always on Low, whatever the menu says, so that results stay comparable; `?bench=medium` or `?bench=high` asks for another. */
export async function runBenchmark(parent: HTMLElement): Promise<void> {
  const asked = new URLSearchParams(location.search).get('bench');
  const name = isPresetName(asked) ? asked : 'low';
  const world = new World(parent, preset(name));
  const [model] = await Promise.all([AircraftModel.load(), world.loadAirfield(), loadHeights(mapFile).then(() => world.loadLandscape())]);
  const airframe = model.group;
  world.scene.add(airframe);
  model.warmUp(world.renderer, world.scene, world.camera);
  model.update({ ...exteriorRest(), gearN: 0, gearL: 0, gearR: 0 }, 0);
  const flight = new BenchmarkFlight();
  const loop = new FixedStepLoop(1 / 120, (_dt, t) => flight.step(t));
  let recorder = new BenchmarkRecorder();
  let benchDone = false;
  const overlay = new StatsOverlay(parent, `${name} · ${world.width}×${world.height} · ${world.gpuName()}`, world.preset.budget);
  addEventListener('resize', () => world.resize());

  let view: 'chase' | 'cockpit' = 'chase';
  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey) return;
    if (e.code === 'KeyV' || e.code === 'KeyC') view = view === 'chase' ? 'cockpit' : 'chase';
    else if (e.code === 'KeyH') overlay.toggle();
    else if (e.code === 'KeyR') restart();
    else if (e.code === 'Escape') location.search = '';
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

  function frame(now: number): void {
    requestAnimationFrame(frame);
    const frameMs = Math.min(now - last, 1000);
    last = now;
    const { alpha } = loop.advance(frameMs / 1000);
    flight.interpolate(alpha, render);

    offset.copy(view === 'chase' ? CHASE : COCKPIT).applyQuaternion(render.orientation);
    camWorld.copy(render.position).add(offset);
    const ground = heightAt(camWorld.x, camWorld.z) + 2;
    if (camWorld.y < ground) camWorld.y = ground;
    world.place(camWorld, loop.time);
    world.camera.quaternion.copy(render.orientation);
    world.origin.toLocal(render.position, airframe.position);
    airframe.quaternion.copy(render.orientation);
    model.show(view === 'chase');

    world.sunShadow?.update(airframe.position, world.look.toLight);
    world.renderer.info.reset();
    world.renderer.render(world.scene, world.camera);
    const calls = world.renderer.info.render.calls;
    const tris = world.renderer.info.render.triangles;

    const t = loop.time;
    if (!benchDone) {
      recorder.record(t, frameMs, calls, tris);
      if (t >= BENCH_DURATION) {
        benchDone = true;
        const result = recorder.result();
        (window as unknown as { benchResult: unknown }).benchResult = result;
        console.log('[benchmark]', JSON.stringify({ preset: name, gpu: world.gpuName(), ...result }));
        overlay.showReport(result);
      }
    }
    overlay.update(
      { frameMs, drawCalls: calls, triangles: tris },
      {
        chunks: world.terrain.visibleCount,
        chunksCached: world.terrain.cachedCount,
        geometries: world.renderer.info.memory.geometries,
        textures: world.renderer.info.memory.textures,
        altitude: render.position.y,
        speed: render.speed,
        simTime: t,
        benchDuration: BENCH_DURATION,
        benchDone,
        view,
      },
    );
  }
  requestAnimationFrame((t) => {
    last = t;
    frame(t);
  });
}
