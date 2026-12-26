import { Quaternion, Vector3 } from 'three';
import { loadPresetName, preset, savePresetName } from '../Graphics';
import { FixedStepLoop } from '../core/FixedStepLoop';
import { MIG29A } from '../data/aircraft';
import { COCKPIT } from '../data/cockpit';
import { EXTERIOR } from '../data/exterior';
import { MAP } from '../data/map';
import { Keyboard } from '../input/Keyboard';
import { GamepadReader } from '../input/Gamepad';
import { ControlClicker } from '../input/ControlClicker';
import { PilotInput, neutralFrame } from '../input/PilotInput';
import { GameAudio } from '../audio/GameAudio';
import { Sound, type Listener } from '../sim/Sound';
import { Simulation, PoseSnapshot, type StartKind } from '../sim/Simulation';
import { exteriorRest } from '../sim/Exterior';
import { standCrew } from '../sim/standCrew';
import { Checklist, type ProbeRoot } from '../sim/Checklist';
import { mapFile, SUN, World } from '../render/World';
import { loadHeights } from '../world/Landscape';
import { AircraftModel } from '../render/AircraftModel';
import { CameraRig } from '../render/CameraRig';
import { CockpitModel, EYE } from '../render/cockpit/CockpitModel';
import type { Spot } from '../render/cockpit/spots';
import { Hud, HudData } from '../render/Hud';
import { hudFromSim } from './hudData';
import { Menu } from '../ui/Menu';
import { CockpitUI } from '../ui/CockpitUI';
import { loadSound } from '../audio/settings';
import { DEG } from '../sim/units';
import { heightAt } from '../world/heightfield';

export const SIM_DT = 1 / 120; // s
const LOOK_RATE = 1.6; // rad/s with the arrow keys
const LOOK_PER_PX = 0.002; // rad per pixel of mouse movement, at normal zoom and sensitivity 1

/** Where the kneeboard starts for each kind of start. */
const CHECKLIST_START: Record<StartKind, string | null> = { cold: null, apron: 'chocksOut', runway: 'takeoff', airborne: 'landing' };

/** The game: from a cold cockpit, a quick start, the runway or the air. */
export async function runFlight(parent: HTMLElement): Promise<void> {
  const audio = new GameAudio(loadSound());
  const soundReady = audio.load();
  const presetName = loadPresetName();
  const world = new World(parent, preset(presetName));
  const initial: StartKind = (localStorage.getItem('mig29.start') as StartKind) ?? 'cold';
  await loadHeights(mapFile); // the simulation starts on this ground
  const sim = new Simulation(MIG29A, MAP, heightAt, initial);
  const [model] = await Promise.all([AircraftModel.load(), world.loadAirfield(), world.loadLandscape(), soundReady]);
  world.scene.add(model.group, model.shadow);
  model.warmUp(world.renderer, world.scene, world.camera);
  // The cockpit shares the exterior model's frame, so one offset places both.
  const [ox, oy, oz] = EXTERIOR.offset;
  const rig = new CameraRig([EYE.x + ox, EYE.y + oy, EYE.z + oz]);
  const cockpit = await CockpitModel.load(model.textures(), rig.fovCockpit, world.camera.aspect);
  cockpit.warmUp(world.renderer);
  const hud = new Hud(parent, world.width, world.height);
  addEventListener('resize', () => {
    if (!world.resize()) return;
    cockpit.camera.aspect = world.camera.aspect;
    cockpit.camera.updateProjectionMatrix();
    hud.resize(world.width, world.height);
  });
  const list = new Checklist();
  const ui = new CockpitUI(parent, list);
  const sys = () => sim.aircraft.sys;
  const corner = new Vector3();
  const sound = new Sound();
  const listener: Listener = { interior: true, camDist: 0, camFront: 0 };
  if (import.meta.env.DEV) Object.assign(window, { sim, rig, world, model, cockpit, hud, audio, sound }); // for debugging in the browser console
  const root = (): ProbeRoot => ({ sw: sys().sw.pos, sys: sys(), ac: sim.aircraft, sim });

  const kb = new Keyboard();
  const pads = new GamepadReader();
  const input = new PilotInput(kb);
  const frame = neutralFrame();
  const clicker = new ControlClicker(() => sys().sw);
  let paused = false;
  let info = false;

  const loop = new FixedStepLoop(SIM_DT, (dt) => {
    input.sample(dt, frame);
    sim.step(dt, frame);
    for (const s of sound.step(dt, sim)) audio.shot(s);
  });

  const menu = new Menu(
    parent,
    {
      resume: () => {
        menu.show(false);
        capture();
      },
      cold: () => startFromMenu('cold'),
      apron: () => startFromMenu('apron'),
      runway: () => startFromMenu('runway'),
      airborne: () => startFromMenu('airborne'),
      controls: () => menu.toggleHelp(true),
      benchmark: () => (location.search = '?bench'),
      credits: () => menu.toggleCredits(true),
      sound: () => audio.apply(menu.sound),
      // Antialiasing can only be set when the page starts.
      graphics: (name) => {
        if (savePresetName(name)) location.reload();
      },
    },
    { cold: MAP.starts.cold.label, apron: MAP.starts.apron.label, runway: MAP.starts.runway.label, airborne: MAP.starts.airborne.label },
    presetName,
  );

  function startChecklist(kind: StartKind): void {
    list.reset();
    const at = CHECKLIST_START[kind];
    if (at === 'takeoff' || at === 'landing') list.jumpTo(at);
    else if (at) list.jumpToStep(at);
  }

  /** A new flight has a new aircraft: listen to its controls, forget the sound state of the last one. */
  function connectSound(): void {
    sound.reset(sim);
    sys().sw.onMove = (id, back) => audio.click(COCKPIT.controls.find((c) => c.id === id)?.click ?? 'toggle', panOf(id), back);
  }

  /** Where a control sits across the view, −1 left .. 1 right. Things that are not in the cockpit model: centre. */
  function panOf(id: string): number {
    const spot = cockpit.spots.find(id);
    if (!spot || rig.mode !== 'cockpit') return 0;
    const cam = cockpit.camera;
    const p = cockpit.spots.boxOf(spot).getCenter(corner).applyMatrix4(cam.matrixWorldInverse);
    const half = Math.tan((cam.fov / 2) * DEG) * cam.aspect;
    return p.z < 0 ? Math.max(-1, Math.min(1, p.x / (-p.z * half))) : Math.sign(p.x);
  }

  function startFromMenu(kind: StartKind): void {
    restart(kind);
    capture();
  }

  function restart(kind: StartKind | null): void {
    clicker.release();
    if (kind) {
      sim.start(kind);
      localStorage.setItem('mig29.start', kind);
    } else sim.reset();
    connectSound();
    startChecklist(sim.startKind);
    input.reset();
    loop.reset();
    rig.snap();
    rig.centre();
    menu.show(false);
    paused = false;
  }
  startChecklist(initial);
  connectSound();

  ui.onCrew = (a) => sim.crew.request(a, sim.aircraft);
  ui.onSkip = () => list.skip();
  ui.onPhase = (p) => list.jumpTo(p);
  ui.onMenu = () => menu.show(true);
  ui.onVoice = () => audio.warning();

  kb.onAppAction = (a) => {
    switch (a) {
      case 'camera':
        rig.toggle();
        rig.snap();
        break;
      case 'mouseStick':
        input.mouse.enabled = !input.mouse.enabled;
        input.centreMouse();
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
        if (!menu.credits.hidden) menu.toggleCredits(false);
        else if (!menu.help.hidden) menu.toggleHelp(false);
        else if (captured()) freeCursor(); // the browser does this itself; the first Esc never opens the menu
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
      case 'hideStick':
        cockpit.setStickVisible(!cockpit.stickVisible);
        break;
      case 'freeCursor':
        if (captured()) freeCursor();
        else capture();
        break;
    }
  };
  kb.attach(window);

  // ---------------------------------------------------------------------------
  // Mouse. Captured (Pointer Lock): movement looks around, or flies with the
  // mouse as stick; the dot at the screen centre is the pointer. Free: an
  // ordinary cursor for the kneeboard and menus; a click in the view captures.

  const canvas = world.renderer.domElement;
  let hover: Spot | null = null;
  /** The menu took the cursor from a captured view: give it back when the menu closes. */
  let recapture = false;

  const captured = (): boolean => document.pointerLockElement === canvas;
  const menuOpen = (): boolean => menu.open || !menu.help.hidden || !menu.credits.hidden;

  function capture(): void {
    if (captured() || menuOpen()) return;
    // Browsers refuse for about a second after Esc; the hint stays up and the next click works.
    const p = canvas.requestPointerLock() as Promise<void> | undefined;
    p?.catch(() => {});
  }

  function freeCursor(): void {
    if (captured()) document.exitPointerLock();
  }

  document.addEventListener('pointerlockchange', () => {
    clicker.release();
    input.centreMouse();
  });
  addEventListener('blur', () => clicker.release());
  for (const type of ['mousedown', 'click', 'keydown']) addEventListener(type, () => audio.unlock(), true);
  // No frames are drawn in a hidden tab; the next one turns the sound on again.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) audio.setPaused(true);
  });

  canvas.addEventListener('mousedown', (e) => {
    e.preventDefault();
    if (menuOpen()) return;
    if (!captured()) {
      if (e.button === 0) capture();
      return;
    }
    if (e.button === 1) freeCursor();
    else if (e.button === 0 || e.button === 2) {
      const hit = pickNow();
      if (hit?.kind === 'control') clicker.press(hit.def, e.button === 0 ? 1 : -1, e.shiftKey ? 10 : 1);
    }
  });
  addEventListener('mouseup', () => clicker.release());
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('mousemove', (e) => {
    if (!captured()) return;
    const sens = menu.mouseSensitivity;
    if (input.mouse.enabled && !kb.appHeld('mouseLook')) {
      const k = sens / (0.35 * Math.min(innerWidth, innerHeight));
      input.moveMouse(e.movementX * k, e.movementY * k);
    } else if (rig.mode === 'cockpit') {
      // Slower when zoomed in, so the dot moves over the panel at the same pace on screen.
      const k = LOOK_PER_PX * sens * (rig.fovCockpit / rig.fovNormal);
      rig.look(-e.movementX * k, -e.movementY * k);
    }
  });
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      if (menuOpen() || rig.mode !== 'cockpit') return;
      const px = e.deltaMode === 0 ? e.deltaY : e.deltaY * 33; // lines (Firefox) to pixels
      rig.zoomBy(px / 100);
    },
    { passive: false },
  );

  /** What is under the dot. */
  function pickNow(): Spot | null {
    return rig.mode === 'cockpit' ? cockpit.pick() : null;
  }

  /** Corner brackets around a spot, if it is in view. */
  function bracket(spot: Spot, color: string, alpha: number): void {
    const b = cockpit.spots.boxOf(spot);
    let l = Infinity;
    let t = Infinity;
    let r = -Infinity;
    let d = -Infinity;
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(cockpit.camera.matrixWorldInverse);
      if (corner.z > -cockpit.camera.near) return; // beside or behind the head
      corner.applyMatrix4(cockpit.camera.projectionMatrix);
      const x = (corner.x * 0.5 + 0.5) * hud.width;
      const y = (-corner.y * 0.5 + 0.5) * hud.height;
      l = Math.min(l, x);
      r = Math.max(r, x);
      t = Math.min(t, y);
      d = Math.max(d, y);
    }
    if (r > 0 && l < hud.width && d > 0 && t < hud.height) hud.brackets([l, t, r, d], color, alpha);
  }

  // ---------------------------------------------------------------------------

  const pose: PoseSnapshot = { position: new Vector3(), orientation: sim.prev.orientation.clone() };
  const exterior = exteriorRest();
  const sunBody = new Vector3();
  const inv = new Quaternion();
  const toCamera = new Vector3();
  const nose = new Vector3();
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
    const halted = paused || menuOpen();
    if (menuOpen()) {
      if (captured()) {
        recapture = true;
        freeCursor();
      }
    } else if (recapture) {
      recapture = false;
      capture();
    }
    clicker.update(dt);
    const { alpha } = halted ? { alpha: 1 } : loop.advance(dt);
    sim.interpolate(alpha, pose);
    list.update(root());

    // Keyboard head look.
    const lx = (kb.appHeld('lookLeft') ? 1 : 0) - (kb.appHeld('lookRight') ? 1 : 0);
    const ly = (kb.appHeld('lookUp') ? 1 : 0) - (kb.appHeld('lookDown') ? 1 : 0);
    if (lx || ly) rig.look(lx * LOOK_RATE * dt, ly * LOOK_RATE * dt);

    rig.update(pose, dt, heightAt, world.insideBuilding);
    const inCockpit = rig.mode === 'cockpit';
    toCamera.copy(rig.world).sub(pose.position);
    listener.interior = inCockpit;
    listener.camDist = toCamera.length();
    listener.camFront = toCamera.normalize().dot(nose.set(0, 0, -1).applyQuaternion(pose.orientation));
    audio.setPaused(halted || document.hidden);
    audio.update(sound.frame(alpha, listener, menu.sound.breathing));
    world.camera.fov = inCockpit ? rig.fovCockpit : rig.fovChase;
    world.camera.updateProjectionMatrix();
    standCrew(sim, world.crew);
    world.place(rig.world, sim.time);
    world.camera.quaternion.copy(rig.orientation);
    world.origin.toLocal(pose.position, model.group.position);
    model.group.quaternion.copy(pose.orientation);
    model.show(!inCockpit);
    if (!inCockpit) {
      model.update(sim.exterior.interpolate(alpha, exterior), sim.time);
      if (world.sunShadow) model.shadow.visible = false;
      else {
        const under = model.originWorld(pose);
        const ground = sim.ground.surface(under.x, under.z).height;
        model.updateShadow(pose, ground, pose.position.y + MIG29A.gear.left[1] - ground, world.origin);
      }
    }
    world.sunShadow?.update(inCockpit ? world.camera.position : model.group.position, SUN);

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
      cockpit.update(sim, sunBody, now / 1000, dt);
      r.autoClear = false;
      r.clearDepth();
      r.render(cockpit.scene, cam);
      // Tooltip (picking a few times a second is plenty).
      if (++hoverFrame % 4 === 0) {
        hover = captured() && !menuOpen() ? pickNow() : null;
        ui.tooltip(hover, innerWidth / 2, innerHeight / 2, sys());
      }
    } else {
      hover = null;
      ui.tooltip(null, 0, 0, sys());
    }
    const next = inCockpit && ui.highlight && list.current?.control ? cockpit.spots.find(list.current.control) : undefined;
    ui.pointer({
      dot: inCockpit && captured(),
      onControl: hover?.kind === 'control',
      stick: input.mouse.enabled && captured() ? input.mouse : null,
      free: !captured() && !menuOpen(),
    });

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
        clip[i].x = (corner.x * 0.5 + 0.5) * hud.width;
        clip[i].y = (-corner.y * 0.5 + 0.5) * hud.height;
        if (behind) clip[i].x = clip[i].y = -1e4;
      });
    }
    hud.draw(
      hudData,
      { conformal: inCockpit, symbology: !inCockpit || sys().avionics, clip: inCockpit ? clip : null, info: info || !inCockpit, perf },
      world.camera,
      rig.orientation,
    );
    if (hover?.kind === 'control' && hover !== next) bracket(hover, '#fff1d6', 1);
    if (next) bracket(next, '#ffb43a', 0.6 + 0.4 * Math.sin((now / 1000) * 2 * Math.PI)); // one pulse per second
    ui.update(sys(), sim.crew.message, sim.airspace.message, now);
  }
  requestAnimationFrame((t) => {
    last = t;
    fpsStart = t;
    tick(t);
  });
}
