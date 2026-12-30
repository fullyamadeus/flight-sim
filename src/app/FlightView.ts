import { Color, Quaternion, Vector3 } from 'three';
import { EXTERIOR } from '../data/exterior';
import type { GameAudio } from '../audio/GameAudio';
import { COCKPIT } from '../data/cockpit';
import { GamepadReader } from '../input/Gamepad';
import type { AppAction } from '../input/bindings';
import { CameraRig } from '../render/CameraRig';
import { CockpitModel, EYE } from '../render/cockpit/CockpitModel';
import type { Spot } from '../render/cockpit/spots';
import { Hud, HudData } from '../render/Hud';
import type { MissilesInFlight } from '../render/MissilesInFlight';
import type { CannonBurst } from '../render/CannonBurst';
import { GunCamera } from '../render/GunCamera';
import type { IntruderModel } from '../render/IntruderModel';
import type { AircraftModel } from '../render/AircraftModel';
import type { World } from '../render/World';
import type { Settings } from '../settings';
import type { PoseSnapshot } from '../sim/Simulation';
import type { Listener } from '../sim/Sound';
import { standCrew } from '../sim/standCrew';
import { outsideLights } from '../sim/lights';
import { DEG } from '../sim/units';
import { R27R } from '../data/weapon';
import { WEATHERS } from '../data/weather';
import { CockpitUI } from '../ui/CockpitUI';
import { heightAt } from '../world/heightfield';
import { NIGHT_INTERCEPT } from '../data/mission';
import type { Photo } from '../ui/menu/DebriefView';
import type { FlightSession } from './FlightSession';
import { drawAircraft } from './drawAircraft';
import { hudFromSim } from './hudData';
import { weatherSound } from './weatherSound';
import { smoothstep } from '../weather/look';

const LOOK_RATE = 1.6; // rad/s with the arrow keys
const LOOK_PER_PX = 0.002; // rad per pixel of mouse movement, at normal zoom and sensitivity 1
/** Browsers refuse to capture the mouse again for about a second after Esc: then one more try, ms. */
const CAPTURE_RETRY = 1300;

/** What the flight needs of the rest of the game. */
export interface FlightViewParts {
  parent: HTMLElement;
  world: World;
  model: AircraftModel;
  intruder: IntruderModel;
  missiles: MissilesInFlight;
  burst: CannonBurst;
  cockpit: CockpitModel;
  rig: CameraRig;
  session: FlightSession;
  settings: Settings;
  audio: GameAudio;
}

/** The camera of the flight, with the eye where the cockpit model has it. */
export function flightCamera(): CameraRig {
  const [x, y, z] = EXTERIOR.offset;
  return new CameraRig([EYE.x + x, EYE.y + y, EYE.z + z]);
}

/**
 * The flight as the player sees and controls it: cockpit and chase view, HUD,
 * kneeboard, and the mouse. Captured (Pointer Lock), it looks around or flies
 * as the stick, and the dot at the screen centre is the pointer. Free, it is
 * an ordinary cursor for the kneeboard and the radio menu; a click in the view
 * captures it. `active` is false in the main menu, where nothing here acts.
 */
export class FlightView {
  active = false;
  /** Esc, the Menu button or a mouse released by the browser: open the pause menu. */
  onPauseMenu: () => void = () => {};
  /** H. */
  onControls: () => void = () => {};
  /** The restart key in a flight that still goes on. */
  onRestart: () => void = () => {};
  /** A menu covers the flight: it stands still, and the mouse belongs to the menu. */
  menuOpen: () => boolean = () => false;
  readonly ui: CockpitUI;
  readonly hud: Hud;
  /** Photographs of this flight, for the debrief. */
  photos: Photo[] = [];
  private readonly gunCamera: GunCamera;
  private readonly pads = new GamepadReader();
  private readonly canvas: HTMLCanvasElement;
  private readonly listener: Listener = { interior: true, camDist: 0, camFront: 0 };
  private hover: Spot | null = null;
  private hoverFrame = 0;
  private info = false;
  private hudData: HudData | undefined;
  /** The mouse is being released on purpose, by U, the middle button or a menu. */
  private releasing = false;
  private retry = 0;
  private readonly pose: PoseSnapshot = { position: new Vector3(), orientation: new Quaternion() };
  private readonly corner = new Vector3();
  private readonly sunBody = new Vector3();
  private readonly inv = new Quaternion();
  private readonly toCamera = new Vector3();
  private readonly nose = new Vector3();
  private readonly local = new Vector3();
  private readonly drops = { sky: new Color(), ground: new Color(), lamp: 0, flash: 0 };
  private readonly clip: { x: number; y: number }[] = [0, 1, 2, 3].map(() => ({ x: 0, y: 0 }));

  constructor(private readonly parts: FlightViewParts) {
    const { parent, world, session, audio, cockpit, rig } = parts;
    this.canvas = world.renderer.domElement;
    this.gunCamera = new GunCamera(world, world.preset.photo);
    this.hud = new Hud(parent, world.width, world.height);
    this.ui = new CockpitUI(parent, session.checklist);
    this.ui.onRadio = (id) => session.radio.request(id);
    this.ui.onSkip = () => session.checklist.skip();
    this.ui.onPhase = (p) => session.checklist.jumpTo(p);
    this.ui.onMenu = () => this.onPauseMenu();
    this.ui.onVoice = () => audio.warning();
    this.ui.reset(); // nothing shows until a flight begins
    session.onShot = (s) => audio.shot(s);
    session.onTone = (t) => audio.radar(t);
    session.onLaunch = () => audio.launch(R27R.show, rig.mode === 'cockpit');
    session.onCannon = (on) => audio.cannon(on, rig.mode === 'cockpit');
    session.onBlast = (d) => audio.blast(d, rig.mode === 'cockpit');
    session.onMove = (id, back) => audio.click(COCKPIT.controls.find((c) => c.id === id)?.click ?? 'toggle', this.panOf(id), back);
    session.keyboard.onAppAction = (a) => this.appAction(a);
    addEventListener('resize', () => {
      cockpit.camera.aspect = world.camera.aspect;
      cockpit.camera.updateProjectionMatrix();
      this.hud.resize(world.width, world.height);
    });
    this.listenToMouse();
  }

  /** A new flight from the menu: the view as the game first shows it. */
  open(): void {
    const { rig, cockpit } = this.parts;
    rig.reset();
    cockpit.setStickVisible(true);
    this.info = false;
    this.restarted();
    this.active = true;
  }

  /** The time of day of the world was changed. */
  setTime(): void {
    const { world, cockpit } = this.parts;
    cockpit.setTime(world.look);
    this.hud.level = world.look.hud;
  }

  /** The flight began again: nothing said or shown before counts. The camera mode stays. */
  restarted(): void {
    const { rig } = this.parts;
    this.parts.audio.quietLaunch();
    this.photos = [];
    rig.snap();
    rig.centre();
    this.parts.cockpit.rain?.settle(WEATHERS[this.parts.session.options.weather].look.rain * (this.parts.session.options.start === 'airborne' ? 0.4 : 1));
    this.hover = null;
    this.ui.reset();
  }

  /** Back to the main menu. */
  close(): void {
    this.parts.intruder.hide();
    this.parts.missiles.hide();
    this.parts.burst.hide();
    this.active = false;
    this.freeCursor();
    this.ui.reset();
  }

  private restart(): void {
    this.parts.session.restart();
    this.restarted();
  }

  private appAction(a: AppAction): void {
    const { rig, session, cockpit, settings } = this.parts;
    switch (a) {
      case 'camera':
        rig.toggle();
        rig.snap();
        break;
      case 'mouseStick':
        settings.set('mouseStick', !settings.get('mouseStick'));
        break;
      case 'pause':
        session.paused = !session.paused;
        break;
      case 'reset':
        if (this.parts.session.asksBeforeRestart) this.onRestart();
        else this.restart();
        break;
      case 'help':
        this.onControls();
        break;
      case 'menu':
        this.onPauseMenu();
        break;
      case 'kneeboard':
        this.ui.toggleKneeboard();
        break;
      case 'crew':
        this.ui.toggleRadio();
        break;
      case 'info':
        this.info = !this.info;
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
        if (this.captured) this.freeCursor();
        else this.capture();
        break;
    }
  }

  // ---------------------------------------------------------------------------
  // Mouse.

  get captured(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  capture(again = true): void {
    clearTimeout(this.retry);
    if (this.captured || !this.active || this.menuOpen()) return;
    const p = this.canvas.requestPointerLock() as Promise<void> | undefined;
    // Refused: the hint stays up, and the next click works as well.
    p?.catch(() => {
      if (again) this.retry = window.setTimeout(() => this.capture(false), CAPTURE_RETRY);
    });
  }

  freeCursor(): void {
    clearTimeout(this.retry);
    if (!this.captured) return;
    this.releasing = true;
    document.exitPointerLock();
  }

  private listenToMouse(): void {
    const { session, rig, settings } = this.parts;
    const { canvas } = this;
    document.addEventListener('pointerlockchange', () => {
      session.clicker.release();
      session.input.centreMouse();
      if (this.captured) return;
      // The browser keeps the Esc key for itself while the mouse is captured: the release is the message.
      const asked = this.releasing;
      this.releasing = false;
      if (!asked && this.active && !this.menuOpen()) this.onPauseMenu();
    });
    addEventListener('blur', () => session.clicker.release());
    addEventListener('mouseup', () => session.clicker.release());
    canvas.addEventListener('mousedown', (e) => {
      if (!this.active) return;
      e.preventDefault();
      if (this.menuOpen()) return;
      if (!this.captured) {
        if (e.button === 0) this.capture();
        return;
      }
      if (e.button === 1) this.freeCursor();
      else if (e.button === 0 || e.button === 2) {
        const hit = this.pickNow();
        if (hit?.kind === 'control') session.clicker.press(hit.def, e.button === 0 ? 1 : -1, e.shiftKey ? 10 : 1);
      }
    });
    addEventListener('mousemove', (e) => {
      if (!this.captured) return;
      const sens = settings.get('mouseSensitivity');
      if (session.input.mouse.enabled && !session.keyboard.appHeld('mouseLook')) {
        const k = sens / (0.35 * Math.min(innerWidth, innerHeight));
        session.input.moveMouse(e.movementX * k, e.movementY * k);
      } else if (rig.mode === 'cockpit') {
        // Slower when zoomed in, so the dot moves over the panel at the same pace on screen.
        const k = LOOK_PER_PX * sens * (rig.fovCockpit / rig.fovNormal);
        rig.look(-e.movementX * k, -e.movementY * k);
      }
    });
    canvas.addEventListener(
      'wheel',
      (e) => {
        if (!this.active) return;
        e.preventDefault();
        if (this.menuOpen() || rig.mode !== 'cockpit') return;
        const px = e.deltaMode === 0 ? e.deltaY : e.deltaY * 33; // lines (Firefox) to pixels
        rig.zoomBy(px / 100);
      },
      { passive: false },
    );
  }

  /** Where a control sits across the view, −1 left .. 1 right. Things that are not in the cockpit model: centre. */
  private panOf(id: string): number {
    const { cockpit, rig } = this.parts;
    const spot = cockpit.spots.find(id);
    if (!spot || rig.mode !== 'cockpit') return 0;
    const cam = cockpit.camera;
    const p = cockpit.spots.boxOf(spot).getCenter(this.corner).applyMatrix4(cam.matrixWorldInverse);
    const half = Math.tan((cam.fov / 2) * DEG) * cam.aspect;
    return p.z < 0 ? Math.max(-1, Math.min(1, p.x / (-p.z * half))) : Math.sign(p.x);
  }

  /** What is under the dot. */
  private pickNow(): Spot | null {
    const { cockpit, rig } = this.parts;
    return rig.mode === 'cockpit' ? cockpit.pick() : null;
  }

  /** Corner brackets around a spot, if it is in view. */
  private bracket(spot: Spot, color: string, alpha: number): void {
    const { cockpit } = this.parts;
    const { hud, corner } = this;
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

  /** Takes the photograph that is due, if there is one. The aircraft itself is not in it. */
  private photograph(alpha: number): void {
    const { world, model, intruder, session, settings, burst } = this.parts, due = session.mission?.photos.shift(), target = session.intercept?.intruder;
    if (!due || !target) return;
    const hidden = [model.group, model.shadow, burst.group], seen = hidden.map((o) => o.visible);
    for (const o of hidden) o.visible = false;
    const [x, y, z] = EXTERIOR.offset, eye = this.corner.set(EYE.x + x, EYE.y + y, EYE.z + z).applyQuaternion(this.pose.orientation).add(this.pose.position);
    const at = target.interpolate(alpha, { position: new Vector3(), orientation: new Quaternion() }).position;
    const picture = this.gunCamera.take(eye, this.pose, at, NIGHT_INTERCEPT.photos[due.id].subject_m, (c) => intruder.update(world, target, alpha, c, settings.get('brightness')));
    this.photos.push({ ...due, picture });
    hidden.forEach((o, i) => (o.visible = seen[i]!));
  }

  /** One frame of the flight. `now` in ms, `dt` in s; `perf`: the performance line of the overlay. */
  frame(now: number, dt: number, perf: string): void {
    const { world, model, cockpit, rig, session, audio, settings } = this.parts;
    const { sim, input, keyboard: kb, clicker } = session;
    const { pose, listener, ui, hud, corner, clip } = this;
    const sys = sim.aircraft.sys;
    const menu = this.menuOpen();
    const pad = this.pads.poll();
    if (!menu) input.setGamepad(pad);
    if (menu) this.freeCursor();
    clicker.update(dt);
    const halted = session.paused || menu;
    const alpha = halted ? 1 : session.advance(dt);
    sim.interpolate(alpha, pose);
    session.checklist.update(session.root());

    // Keyboard head look.
    const lx = (kb.appHeld('lookLeft') ? 1 : 0) - (kb.appHeld('lookRight') ? 1 : 0);
    const ly = (kb.appHeld('lookUp') ? 1 : 0) - (kb.appHeld('lookDown') ? 1 : 0);
    if (lx || ly) rig.look(lx * LOOK_RATE * dt, ly * LOOK_RATE * dt);

    rig.update(pose, dt, heightAt, world.insideBuilding);
    const inCockpit = rig.mode === 'cockpit';
    const toCamera = this.toCamera.copy(rig.world).sub(pose.position);
    listener.interior = inCockpit;
    listener.camDist = toCamera.length();
    listener.camFront = toCamera.normalize().dot(this.nose.set(0, 0, -1).applyQuaternion(pose.orientation));
    audio.setPaused((halted && !audio.previewing()) || document.hidden);
    const heard = session.sound.frame(alpha, listener, settings.get('breathing')), { canopy } = sys;
    audio.update(heard);
    audio.updateRadio(session.radio.speaking);
    world.camera.fov = inCockpit ? rig.fovCockpit : rig.fovChase;
    world.camera.near = 1;
    world.camera.updateProjectionMatrix();
    standCrew(sim, world.crew);
    // Closed in the cockpit no streak is nearer than the glass; beside the open canopy they fall past the pilot's head.
    const open = canopy.lost ? 1 : 1 - canopy.position;
    world.place(rig.world, sim.time, { dt: halted ? 0 : dt, wind: sim.aircraft.weather.velocity, clear: inCockpit ? 2.4 - 1.7 * Math.min(1, open * 2) : 1.2 });
    if (world.weather.weather !== 'clear') {
      this.setTime();
      model.setTime(world.look);
      const sounds = weatherSound(world.weather, sim.aircraft.weather, heard, canopy.lost, sim.ground.onPaved);
      audio.updateWeather(sounds);
      for (const t of world.weather.heard) audio.thunder(t.distance, world.weather.above, sounds);
    } else audio.updateWeather(weatherSound(world.weather, sim.aircraft.weather, heard, false, true));
    world.camera.quaternion.copy(rig.orientation);
    if (inCockpit) {
      model.show(false);
      world.exterior.setBeam(outsideLights(sim.aircraft, sim.time), world.origin.toLocal(pose.position, this.local), pose.orientation);
      cockpit.setSpill(world.floodAt(pose.position).k);
      world.sunShadow?.update(world.camera.position, world.look.toLight);
    } else drawAircraft(world, model, sim, pose, alpha, session.weapons?.rails ?? null);
    this.photograph(alpha);
    if (session.intercept) this.parts.intruder.update(world, session.intercept.intruder, alpha, world.camera, settings.get('brightness'));
    else this.parts.intruder.hide();
    if (session.weapons) {
      this.parts.missiles.update(world, session.weapons, alpha, world.camera);
      this.parts.burst.update(world, session.weapons, pose, alpha, world.camera);
    } else { this.parts.missiles.hide(); this.parts.burst.hide(); }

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
      this.sunBody.copy(world.look.toLight).applyQuaternion(this.inv.copy(pose.orientation).invert());
      cockpit.update(sim, this.sunBody, now / 1000, dt);
      cockpit.radarScreen?.update(session.weapons?.picture() ?? null, world.look.hud, now / 1000);
      if (cockpit.rain) {
        const { drops } = this, { look, weather } = world;
        drops.sky.copy(look.horizon); drops.ground.copy(look.hemisphere.ground).multiplyScalar(look.hemisphere.intensity * 0.12);
        drops.lamp = world.floodAt(pose.position).k + 0.1 * smoothstep(0, 1, look.lamps) * (look.dark ? 1 : 0); drops.flash = weather.flash;
        cockpit.rain.update(halted ? 0 : dt, sys.canopy.lost ? 0 : weather.rainHere, heard.ias, drops);
        cockpit.rain.grab(r);
      }
      r.autoClear = false;
      r.clearDepth();
      r.render(cockpit.scene, cam);
      // Tooltip (picking a few times a second is plenty).
      if (++this.hoverFrame % 4 === 0) {
        this.hover = this.captured && !menu ? this.pickNow() : null;
        ui.tooltip(this.hover, innerWidth / 2, innerHeight / 2, sys);
      }
    } else {
      this.hover = null;
      ui.tooltip(null, 0, 0, sys);
    }
    const { hover } = this;
    const control = session.checklist.current?.control;
    const next = inCockpit && ui.highlight && control ? cockpit.spots.find(control) : undefined;
    ui.pointer({
      dot: inCockpit && this.captured,
      onControl: hover?.kind === 'control',
      stick: input.mouse.enabled && this.captured ? input.mouse : null,
      free: !this.captured && !menu,
    });

    const data = (this.hudData = hudFromSim(sim, input.mouse.enabled, this.hudData, session.intercept?.cues(session.radio) ?? null));
    data.radar = session.weapons?.picture() ?? null;
    if (data.radar?.launchZone && session.intercept) data.target.copy(session.intercept.intruder.position).sub(sim.aircraft.position).normalize();
    if (session.paused) data.message = 'PAUSED — P to resume';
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
      data,
      { conformal: inCockpit, symbology: !inCockpit || sys.avionics, clip: inCockpit ? clip : null, info: this.info || !inCockpit, perf: perf + (pad.connected ? ' · pad' : '') },
      world.camera,
      rig.orientation,
    );
    if (hover?.kind === 'control' && hover !== next) this.bracket(hover, '#fff1d6', 1);
    if (next) this.bracket(next, '#ffb43a', 0.6 + 0.4 * Math.sin((now / 1000) * 2 * Math.PI)); // one pulse per second
    ui.update(sys, session.radio, sim.airspace.message, settings.get('subtitles'));
  }
}
