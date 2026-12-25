import { Quaternion, Vector3 } from 'three';
import { FixedStepLoop } from '../core/FixedStepLoop';
import { MIG29A } from '../data/aircraft';
import { MAP } from '../data/map';
import { Keyboard } from '../input/Keyboard';
import { GamepadReader } from '../input/Gamepad';
import { PilotInput, neutralFrame } from '../input/PilotInput';
import { Simulation, PoseSnapshot, type StartKind } from '../sim/Simulation';
import { Checklist, type ProbeRoot } from '../sim/Checklist';
import { World, WIDTH, HEIGHT } from '../render/World';
import { AircraftModel } from '../render/AircraftModel';
import { CameraRig } from '../render/CameraRig';
import { CockpitModel } from '../render/cockpit/CockpitModel';
import { Picker, type Hit } from '../render/cockpit/Picker';
import { Hud, HudData } from '../render/Hud';
import { hudFromSim } from './hudData';
import { Menu } from '../ui/Menu';
import { CockpitUI } from '../ui/CockpitUI';
import { heightAt } from '../world/heightfield';

export const SIM_DT = 1 / 120; // s
const SUN = new Vector3(-0.45, 0.64, 0.62).normalize();
const LOOK_RATE = 1.6; // rad/s with the arrow keys

/** Where the kneeboard starts for each kind of start. */
const CHECKLIST_START: Record<StartKind, string | null> = { cold: null, apron: 'chocksOut', runway: 'takeoff', airborne: 'landing' };

/** The game: from a cold cockpit, a quick start, the runway or the air. */
export function runFlight(parent: HTMLElement): void {
  const world = new World(parent);
  const initial: StartKind = (localStorage.getItem('mig29.start') as StartKind) ?? 'cold';
  const sim = new Simulation(MIG29A, MAP, heightAt, initial);
  const model = new AircraftModel(MIG29A);
  world.scene.add(model.group);
  const rig = new CameraRig(MIG29A.geometry.cockpitEye);
  const cockpit = new CockpitModel(rig.fovCockpit, WIDTH / HEIGHT);
  const picker = new Picker(cockpit.layout);
  const hud = new Hud(parent, WIDTH, HEIGHT);
  const list = new Checklist();
  const ui = new CockpitUI(parent, list);
  const sys = () => sim.aircraft.sys;
  if (import.meta.env.DEV) Object.assign(window, { sim }); // for debugging in the browser console
  const root = (): ProbeRoot => ({ sw: sys().sw.pos, sys: sys(), ac: sim.aircraft, sim });

  const kb = new Keyboard();
  const pads = new GamepadReader();
  const input = new PilotInput(kb);
  const frame = neutralFrame();
  let paused = false;
  let info = false;

  const loop = new FixedStepLoop(SIM_DT, (dt) => {
    input.sample(dt, frame);
    sim.step(dt, frame);
  });

  const menu = new Menu(
    parent,
    {
      resume: () => menu.show(false),
      cold: () => restart('cold'),
      apron: () => restart('apron'),
      runway: () => restart('runway'),
      airborne: () => restart('airborne'),
      controls: () => menu.toggleHelp(true),
      benchmark: () => (location.search = '?bench'),
    },
    { cold: MAP.starts.cold.label, apron: MAP.starts.apron.label, runway: MAP.starts.runway.label, airborne: MAP.starts.airborne.label },
  );

  function startChecklist(kind: StartKind): void {
    list.reset();
    const at = CHECKLIST_START[kind];
    if (at === 'takeoff' || at === 'landing') list.jumpTo(at);
    else if (at) list.jumpToStep(at);
  }

  function restart(kind: StartKind | null): void {
    if (kind) {
      sim.start(kind);
      localStorage.setItem('mig29.start', kind);
    } else sim.reset();
    startChecklist(sim.startKind);
    input.reset();
    loop.reset();
    rig.snap();
    rig.centre();
    menu.show(false);
    paused = false;
  }
  startChecklist(initial);

  ui.onCrew = (a) => sim.crew.request(a, sim.aircraft);
  ui.onSkip = () => list.skip();
  ui.onPhase = (p) => list.jumpTo(p);

  kb.onAppAction = (a) => {
    ui.unlockAudio();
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
      case 'kneeboard':
        ui.toggleKneeboard();
        break;
      case 'crew':
        ui.toggleCrew();
        break;
      case 'info':
        info = !info;
        break;
      case 'viewCentre':
        rig.centre();
        break;
      case 'zoom':
        rig.toggleZoom();
        break;
    }
  };
  kb.attach(window);

  // ---------------------------------------------------------------------------
  // Mouse: clickable cockpit, right-drag to look, wheel on a knob or to zoom.

  const canvas = world.renderer.domElement;
  const mouse = { x: 0, y: 0, ndcX: 0, ndcY: 0, inside: false };
  let rightDrag: { x: number; y: number; moved: boolean } | null = null;
  let heldButton: string | null = null;
  let hover: Hit | null = null;

  function toNdc(cx: number, cy: number): void {
    const s = Math.min(innerWidth / WIDTH, innerHeight / HEIGHT);
    const ox = (innerWidth - WIDTH * s) / 2;
    const oy = (innerHeight - HEIGHT * s) / 2;
    mouse.x = cx;
    mouse.y = cy;
    mouse.ndcX = ((cx - ox) / (WIDTH * s)) * 2 - 1;
    mouse.ndcY = -(((cy - oy) / (HEIGHT * s)) * 2 - 1);
    mouse.inside = Math.abs(mouse.ndcX) <= 1 && Math.abs(mouse.ndcY) <= 1;
  }

  const blocked = (): boolean => menu.open || !menu.help.hidden || rig.mode !== 'cockpit';

  function act(hit: Hit | null, dir: 1 | -1, mult = 1): void {
    if (!hit || hit.kind !== 'control') return;
    const d = hit.def;
    const sw = sys().sw;
    if (d.kind === 'button' || d.kind === 'lampButton') {
      sw.press(d.id);
      heldButton = d.id;
    } else if (d.kind === 'frame') sw.tap(d.id);
    else sw.step(d.id, dir, mult);
  }

  canvas.addEventListener('mousedown', (e) => {
    ui.unlockAudio();
    toNdc(e.clientX, e.clientY);
    if (blocked()) return;
    if (e.button === 2) rightDrag = { x: e.clientX, y: e.clientY, moved: false };
    else if (e.button === 0) act(pickNow(), 1);
  });
  addEventListener('mouseup', (e) => {
    if (e.button === 0 && heldButton) {
      sys().sw.release(heldButton);
      heldButton = null;
    }
    if (e.button === 2 && rightDrag) {
      if (!rightDrag.moved && !blocked()) act(pickNow(), -1);
      rightDrag = null;
    }
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('mousemove', (e) => {
    const s = 0.35 * Math.min(innerWidth, innerHeight);
    input.mouse.x = Math.max(-1, Math.min(1, (e.clientX - innerWidth / 2) / s));
    input.mouse.y = Math.max(-1, Math.min(1, (e.clientY - innerHeight / 2) / s));
    if (rightDrag) {
      const dx = e.clientX - mouse.x;
      const dy = e.clientY - mouse.y;
      if (Math.abs(e.clientX - rightDrag.x) + Math.abs(e.clientY - rightDrag.y) > 4) rightDrag.moved = true;
      if (rightDrag.moved) {
        const k = ((rig.fovCockpit / 58) * 2.2) / Math.min(innerWidth, innerHeight);
        rig.look(-dx * k, -dy * k);
      }
    }
    toNdc(e.clientX, e.clientY);
  });
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      if (blocked()) return;
      toNdc(e.clientX, e.clientY);
      const dir = e.deltaY < 0 ? 1 : -1;
      const hit = pickNow();
      if (hit?.kind === 'control' && (hit.def.kind === 'knob' || (hit.def.positions?.length ?? 2) > 2)) act(hit, dir, e.shiftKey ? 10 : 1);
      else rig.zoomBy(-dir);
    },
    { passive: false },
  );

  function pickNow(): Hit | null {
    if (!mouse.inside || rig.mode !== 'cockpit') return null;
    cockpit.camera.updateMatrixWorld();
    return picker.pick(cockpit.camera, mouse.ndcX, mouse.ndcY);
  }

  // ---------------------------------------------------------------------------

  const pose: PoseSnapshot = { position: new Vector3(), orientation: sim.prev.orientation.clone() };
  const sunBody = new Vector3();
  const inv = new Quaternion();
  const corner = new Vector3();
  const clip: { x: number; y: number }[] = [0, 1, 2, 3].map(() => ({ x: 0, y: 0 }));
  let hudData: HudData | undefined;
  let last = performance.now();
  let fpsFrames = 0;
  let fpsStart = last;
  let perf = '';
  let hoverFrame = 0;

  function tick(now: number): void {
    requestAnimationFrame(tick);
    const frameMs = Math.min(now - last, 250);
    last = now;
    const dt = frameMs / 1000;
    const pad = pads.poll();
    input.setGamepad(pad);
    const halted = paused || menu.open || !menu.help.hidden;
    const { alpha } = halted ? { alpha: 1 } : loop.advance(dt);
    sim.interpolate(alpha, pose);
    list.update(root());

    // Keyboard head look.
    const lx = (kb.appHeld('lookLeft') ? 1 : 0) - (kb.appHeld('lookRight') ? 1 : 0);
    const ly = (kb.appHeld('lookUp') ? 1 : 0) - (kb.appHeld('lookDown') ? 1 : 0);
    if (lx || ly) rig.look(lx * LOOK_RATE * dt, ly * LOOK_RATE * dt);

    rig.update(pose, dt, heightAt);
    const inCockpit = rig.mode === 'cockpit';
    world.camera.fov = inCockpit ? rig.fovCockpit : rig.fovChase;
    world.camera.updateProjectionMatrix();
    world.place(rig.world);
    world.camera.quaternion.copy(rig.orientation);
    world.origin.toLocal(pose.position, model.group.position);
    model.group.quaternion.copy(pose.orientation);
    model.group.visible = !inCockpit;
    model.update(sim.aircraft.gear.position, sim.aircraft.chute.inflation);

    const r = world.renderer;
    r.info.reset();
    r.autoClear = true;
    r.render(world.scene, world.camera);
    if (inCockpit) {
      const cam = cockpit.camera;
      cam.fov = rig.fovCockpit;
      cam.updateProjectionMatrix();
      cam.quaternion.copy(rig.head);
      cam.updateMatrixWorld();
      sunBody.copy(SUN).applyQuaternion(inv.copy(pose.orientation).invert());
      const next = ui.highlight ? (list.current?.control ?? null) : null;
      cockpit.update(sim, sunBody, now / 1000, next);
      r.autoClear = false;
      r.clearDepth();
      r.render(cockpit.scene, cam);
      // Tooltip (picking a few times a second is plenty).
      if (++hoverFrame % 4 === 0) {
        hover = mouse.inside && !rightDrag && !blocked() ? pickNow() : null;
        ui.tooltip(hover, mouse.x, mouse.y, sys());
      }
    } else ui.tooltip(null, 0, 0, sys());

    fpsFrames++;
    if (now - fpsStart > 500) {
      perf = `${((fpsFrames * 1000) / (now - fpsStart)).toFixed(0)} fps · ${r.info.render.calls} calls · ${(r.info.render.triangles / 1000).toFixed(0)}k tris${pad.connected ? ' · pad' : ''}`;
      fpsFrames = 0;
      fpsStart = now;
    }
    hudData = hudFromSim(sim, input.mouse.enabled, hudData);
    if (paused) hudData.message = 'PAUSED — P to resume';
    world.camera.updateMatrixWorld();
    // HUD symbology on the combiner glass, projected through the cockpit camera.
    if (inCockpit) {
      cockpit.hudCorners.forEach((c, i) => {
        corner.copy(c).project(cockpit.camera);
        const behind = corner.z > 1;
        clip[i].x = (corner.x * 0.5 + 0.5) * WIDTH;
        clip[i].y = (-corner.y * 0.5 + 0.5) * HEIGHT;
        if (behind) clip[i].x = clip[i].y = -1e4;
      });
    }
    hud.draw(
      hudData,
      { conformal: inCockpit, symbology: !inCockpit || sys().avionics, clip: inCockpit ? clip : null, info: info || !inCockpit, perf },
      world.camera,
      rig.orientation,
    );
    ui.update(sys(), sim.crew.message, sim.time, now);
  }
  requestAnimationFrame((t) => {
    last = t;
    fpsStart = t;
    tick(t);
  });
}
