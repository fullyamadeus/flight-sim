import { Vector3 } from 'three';
import { FixedStepLoop } from '../core/FixedStepLoop';
import { MIG29A } from '../data/aircraft';
import { MAP } from '../data/map';
import { Keyboard } from '../input/Keyboard';
import { GamepadReader } from '../input/Gamepad';
import { PilotInput, neutralFrame } from '../input/PilotInput';
import { Simulation, PoseSnapshot } from '../sim/Simulation';
import { World, WIDTH, HEIGHT } from '../render/World';
import { AircraftModel } from '../render/AircraftModel';
import { CameraRig } from '../render/CameraRig';
import { CockpitFrame } from '../render/CockpitFrame';
import { Hud, HudData } from '../render/Hud';
import { hudFromSim } from './hudData';
import { Menu } from '../ui/Menu';
import { heightAt } from '../world/heightfield';

export const SIM_DT = 1 / 120; // s

/** The game: free flight from the runway, player in control. */
export function runFlight(parent: HTMLElement): void {
  const world = new World(parent);
  const sim = new Simulation(MIG29A, MAP, heightAt);
  const model = new AircraftModel(MIG29A);
  world.scene.add(model.group);
  const rig = new CameraRig(MIG29A.geometry.cockpitEye);
  const cockpit = new CockpitFrame(rig.fovCockpit, WIDTH / HEIGHT);
  const hud = new Hud(parent, WIDTH, HEIGHT);

  const kb = new Keyboard();
  const pads = new GamepadReader();
  const input = new PilotInput(kb);
  const frame = neutralFrame();
  let paused = false;

  const loop = new FixedStepLoop(SIM_DT, (dt) => {
    input.sample(dt, frame);
    sim.step(dt, frame);
  });

  const menu = new Menu(
    parent,
    {
      resume: () => menu.show(false),
      runway: () => restart('runway'),
      airborne: () => restart('airborne'),
      controls: () => menu.toggleHelp(true),
      benchmark: () => (location.search = '?bench'),
    },
    { runway: MAP.starts.runway.label, airborne: MAP.starts.airborne.label },
  );

  function restart(kind: 'runway' | 'airborne' | null): void {
    if (kind) sim.start(kind);
    else sim.reset();
    input.reset();
    loop.reset();
    rig.snap();
    menu.show(false);
    paused = false;
  }

  kb.onAppAction = (a) => {
    switch (a) {
      case 'camera':
        rig.toggle();
        rig.snap();
        break;
      case 'mouseStick':
        input.mouse.enabled = !input.mouse.enabled;
        break;
      case 'pause':
        paused = !paused;
        break;
      case 'reset':
        restart(null);
        break;
      case 'help':
        menu.toggleHelp();
        break;
      case 'menu':
        if (!menu.help.hidden) menu.toggleHelp(false);
        else menu.show(!menu.open);
        break;
    }
  };
  kb.attach(window);
  addEventListener('mousemove', (e) => {
    const s = 0.35 * Math.min(innerWidth, innerHeight);
    input.mouse.x = Math.max(-1, Math.min(1, (e.clientX - innerWidth / 2) / s));
    input.mouse.y = Math.max(-1, Math.min(1, (e.clientY - innerHeight / 2) / s));
  });

  const pose: PoseSnapshot = { position: new Vector3(), orientation: sim.prev.orientation.clone() };
  let hudData: HudData | undefined;
  let last = performance.now();
  let fpsFrames = 0;
  let fpsStart = last;
  let perf = '';

  function tick(now: number): void {
    requestAnimationFrame(tick);
    const frameMs = Math.min(now - last, 250);
    last = now;
    const pad = pads.poll();
    input.setGamepad(pad);
    const halted = paused || menu.open || !menu.help.hidden;
    const { alpha } = halted ? { alpha: 1 } : loop.advance(frameMs / 1000);
    sim.interpolate(alpha, pose);

    rig.update(pose, frameMs / 1000, heightAt);
    world.camera.fov = rig.mode === 'cockpit' ? rig.fovCockpit : rig.fovChase;
    world.camera.updateProjectionMatrix();
    world.place(rig.world);
    world.camera.quaternion.copy(rig.orientation);
    world.origin.toLocal(pose.position, model.group.position);
    model.group.quaternion.copy(pose.orientation);
    model.group.visible = rig.mode === 'chase';
    model.update(sim.aircraft.gear.position, sim.aircraft.chute.inflation);

    const r = world.renderer;
    r.info.reset();
    r.autoClear = true;
    r.render(world.scene, world.camera);
    if (rig.mode === 'cockpit') {
      r.autoClear = false;
      r.clearDepth();
      r.render(cockpit.scene, cockpit.camera);
    }

    fpsFrames++;
    if (now - fpsStart > 500) {
      perf = `${((fpsFrames * 1000) / (now - fpsStart)).toFixed(0)} fps · ${r.info.render.calls} calls · ${(r.info.render.triangles / 1000).toFixed(0)}k tris${pad.connected ? ' · pad' : ''}`;
      fpsFrames = 0;
      fpsStart = now;
    }
    hudData = hudFromSim(sim, input.mouse.enabled, hudData);
    if (paused) hudData.message = 'PAUSED — P to resume';
    world.camera.updateMatrixWorld();
    hud.draw(hudData, rig.mode === 'cockpit', world.camera, rig.orientation, perf);
  }
  requestAnimationFrame((t) => {
    last = t;
    fpsStart = t;
    tick(t);
  });
}
