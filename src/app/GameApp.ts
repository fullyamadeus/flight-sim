import { Vector3 } from 'three';
import blueprintUrl from '../../data/aircraft/mig29a-file/blueprint.svg?url';
import weaponBlueprintUrl from '../../data/weapons/r27r/blueprint.svg?url';
import { preset } from '../Graphics';
import { GameAudio } from '../audio/GameAudio';
import { MIG29A } from '../data/aircraft';
import { MIG29A_FILE } from '../data/aircraftFile';
import { MAP } from '../data/map';
import { R27R, R27R_FILE, R27R_RAW } from '../data/weapon';
import { WeaponLoad } from '../render/WeaponModel';
import { CannonBurst } from '../render/CannonBurst';
import { MissilesInFlight } from '../render/MissilesInFlight';
import { IntruderModel } from '../render/IntruderModel';
import { AircraftModel } from '../render/AircraftModel';
import { ClearanceField } from '../render/ClearanceField';
import { MENU_CAMERA, MenuCamera } from '../render/MenuCamera';
import { atAircraft, standBoxes } from '../render/standScene';
import { CockpitModel } from '../render/cockpit/CockpitModel';
import { mapFile, World } from '../render/World';
import { Settings, type SettingAction } from '../settings';
import { Simulation } from '../sim/Simulation';
import { AirMass } from '../sim/AirMass';
import type { Weather } from '../data/weather';
import { menuWeatherSound } from './weatherSound';
import { standCrew } from '../sim/standCrew';
import { debriefOf } from '../intercept/debrief';
import { NIGHT_INTERCEPT } from '../data/mission';
import { debriefView } from '../ui/menu/DebriefView';
import { aircraftFileView } from '../ui/menu/AircraftFileView';
import { CONTROLS_HTML } from '../ui/menu/controls';
import { CREDITS_HTML } from '../ui/menu/credits';
import { MenuShell, button, element } from '../ui/menu/MenuShell';
import { softwareNotice } from '../ui/menu/softwareNotice';
import { sandboxView } from '../ui/menu/SandboxView';
import { settingsView } from '../ui/menu/SettingsView';
import { loadHeights } from '../world/Landscape';
import { heightAt } from '../world/heightfield';
import { FlightSession } from './FlightSession';
import { FlightView, flightCamera } from './FlightView';
import { drawAircraft } from './drawAircraft';
import { MISSION, TRIALS, loadOptions, menuRails, optionsFromAddress, saveOptions, type FlightOptions } from './sandbox';

/** Names on `window` for the scripts in tools/: in development, and in the production build made to be measured (`vite build --mode measure`). */
const DEBUG_NAMES = import.meta.env.DEV || import.meta.env.MODE === 'measure';

type MainPage = 'main' | 'modes' | 'sandbox' | 'missions' | 'settings' | 'aircraft' | 'file' | 'weapon' | 'credits' | 'controls' | 'loading' | 'debrief';
type PausePage = 'pause' | 'settings' | 'controls' | 'confirm' | 'restart';

/** Set before the page reloads for another graphics preset: open Settings again. */
const RETURN_KEY = 'mig29.returnToSettings';
/** Radians the menu camera turns per pixel of drag, at a window 720 high. */
const TURN_PER_PX = 0.006;
/** Seconds between two drawings of the shadow map in the menu, while the camera moves. */
const SHADOW_EVERY = 0.25;

/** The game: main menu, flights, and back. */
export async function runGame(parent: HTMLElement): Promise<void> {
  const loading = parent.appendChild(element('p', 'load-note', 'Loading…'));
  const settings = new Settings(localStorage);
  /** The choice on the Sandbox screen; the picture behind the menu shows its time of day. */
  let chosen = loadOptions(localStorage);
  const world = new World(parent, preset(settings.get('graphics')));
  await loadHeights(mapFile); // the simulation starts on this ground
  const session = new FlightSession(new Simulation(MIG29A, MAP, heightAt, 'cold'));
  const { sim } = session;
  const [model] = await Promise.all([AircraftModel.load(WeaponLoad.load(R27R, world.preset.weapons)), world.loadAirfield(), world.loadLandscape()]);
  model.group.add(world.exterior.lamps.points);
  world.scene.add(model.group, model.shadow);

  // The parked aircraft, as the menu shows it, and what the camera keeps away from.
  const stand = sim.interpolate(1, { position: sim.prev.position.clone(), orientation: sim.prev.orientation.clone() });
  drawAircraft(world, model, sim, stand, 1, [true, true]); // the camera keeps clear of the missiles, shown or not
  model.group.updateMatrixWorld(true);
  const skin = new ClearanceField(model.group, atAircraft(MAP, stand));
  const menuCamera = new MenuCamera(stand, (p) => skin.at(p), standBoxes(MAP), heightAt);
  world.warmUp(() => model.warmUp(world.renderer, world.scene, world.camera));

  // ---------------------------------------------------------------------------
  // Behind the menu: cockpit and sounds.

  const audio = new GameAudio(settings.sound);
  const rig = flightCamera();
  const progress = { cockpit: 0, sounds: 0 };
  let flight: FlightView | null = null;
  const loadFlight = async (): Promise<FlightView> => {
    const [cockpit, intruder] = await Promise.all([
      CockpitModel.load(model.textures(), rig.fovCockpit, world.camera.aspect, (p) => (progress.cockpit = p)),
      IntruderModel.load(world.preset.intruder, world.preset.render.anisotropy),
      audio.load((p) => (progress.sounds = p)),
    ]);
    cockpit.addRain(world.preset.weather.canopy);
    cockpit.addRadarScreen(world.preset.radarScreen);
    await world.renderer.compileAsync(cockpit.scene, cockpit.camera); // without holding up the menu
    cockpit.warmUp(world.renderer);
    world.scene.add(intruder.group);
    intruder.warmUp(() => world.renderer.compile(intruder.group, world.camera, world.scene));
    const missiles = new MissilesInFlight(model.weapons!.source, world.preset.weapons);
    world.scene.add(missiles.group);
    missiles.warmUp(() => world.renderer.compile(missiles.group, world.camera, world.scene));
    const burst = new CannonBurst(world.preset.weapons.burst);
    world.scene.add(burst.group);
    burst.warmUp(() => world.renderer.compile(burst.group, world.camera, world.scene));
    const view = new FlightView({ parent, world, model, intruder, missiles, burst, cockpit, rig, session, settings, audio });
    view.menuOpen = () => pause.open;
    view.onPauseMenu = () => openPause('pause');
    view.onControls = () => openPause('controls');
    view.onRestart = () => openPause('restart');
    flight = view;
    if (DEBUG_NAMES) Object.assign(window, { cockpit, intruder, missiles, burst, hud: view.hud, flightView: view });
    return view;
  };

  // ---------------------------------------------------------------------------
  // Settings.

  const fps = parent.appendChild(element('div', 'fps'));
  function applySetting(id?: string): void {
    audio.apply(settings.sound);
    world.setBrightness(settings.get('brightness'));
    model.brightness = settings.get('brightness');
    session.input.mouse.enabled = settings.get('mouseStick');
    if (id === 'mouseStick') session.input.centreMouse();
    fps.hidden = !settings.get('fpsCounter');
    if (id && ['master', 'engines', 'cockpit', 'warnings', 'voice', 'weather', 'breathing'].includes(id)) audio.preview();
    if (id === 'graphics') {
      // Antialiasing can only be set when the page starts.
      try {
        sessionStorage.setItem(RETURN_KEY, '1');
      } catch {
        // then the game opens on the main screen
      }
      location.reload();
    }
  }
  settings.onChange(applySetting);
  applySetting();

  function act(a: SettingAction, menu: { go(p: 'controls'): void }): void {
    if (a === 'controls') menu.go('controls');
    else if (a === 'benchmark') location.search = '?bench';
    else void toggleFullscreen();
  }

  async function toggleFullscreen(): Promise<void> {
    if (document.fullscreenElement) return document.exitFullscreen();
    await document.documentElement.requestFullscreen().catch(() => {});
    // Where the browser allows it (Chrome, Edge), Esc then opens the pause menu instead of leaving fullscreen.
    const keyboard = (navigator as { keyboard?: { lock?: (keys: string[]) => Promise<void> } }).keyboard;
    if (document.fullscreenElement) await keyboard?.lock?.(['Escape']).catch(() => {});
  }

  // ---------------------------------------------------------------------------
  // Main menu.

  const list = (...entries: HTMLElement[]): HTMLElement => {
    const e = element('div', 'list');
    e.dataset.entries = '';
    e.append(...entries);
    return e;
  };
  const front = element('div', 'front', '<h1>MiG-29A</h1><p>773rd Fighter Aviation Regiment · Damgarten · 1989–90</p>');
  front.append(button('Start', () => main.go('modes'), { className: 'primary' }));
  let tabStorage: Storage | null = null;
  try { tabStorage = sessionStorage; } catch { /* storage is blocked */ }
  const slow = softwareNotice(world.gpuName(), navigator.webdriver, tabStorage);
  if (slow) front.append(slow);
  /** The paper after the mission; a new one is laid in it each time. */
  const paper = element('div');
  const bar = element('div', 'progress', '<p></p><div><i></i></div>');
  const main: MenuShell<MainPage> = new MenuShell<MainPage>(parent, 'main-menu', {
    main: { el: front },
    modes: {
      title: 'Menu',
      el: list(
        button('Sandbox', () => main.go('sandbox'), { hint: 'Free flight from Damgarten' }),
        button('Missions', () => main.go('missions'), { hint: 'The night intercept, and trial flights for it' }),
        button('Settings', () => main.go('settings')),
        button('Aircraft', () => main.go('aircraft')),
        button('Credits', () => main.go('credits')),
      ),
    },
    sandbox: { title: 'Sandbox', el: sandboxView(chosen, (o) => void fly(o), choice) },
    missions: { title: 'Missions', el: list(...[MISSION, ...TRIALS].map((t) => button(t.label, () => void fly(t.options, false), { hint: t.hint }))) },
    settings: { title: 'Settings', el: settingsView('main', settings, (a) => act(a, main)) },
    aircraft: { title: 'Aircraft', el: list(button(MIG29A_FILE.name, () => main.go('file'), { hint: MIG29A_FILE.summary })) },
    file: { title: `${MIG29A_FILE.name} · ${MIG29A_FILE.title}`, el: aircraftFileView(MIG29A_FILE, { blueprint: blueprintUrl, drawing: 'МиГ-29 (изделие 9-12), общий вид', links: [button('Weapons', () => main.go('weapon'), { hint: R27R_FILE.name })] }), covers: true },
    weapon: { title: `${MIG29A_FILE.name} · ${R27R_FILE.title} · ${R27R_FILE.name}`, el: aircraftFileView(R27R_FILE, { data: R27R_RAW, blueprint: weaponBlueprintUrl, drawing: 'Р-27Р, общий вид', links: [button('Back to the aircraft', () => main.back())] }), covers: true },
    credits: { title: 'Credits', el: element('div', 'text credits', CREDITS_HTML) },
    controls: { title: 'Controls', el: element('div', 'text controls', CONTROLS_HTML) },
    loading: { title: 'Sandbox', el: bar },
    debrief: { title: 'Debrief', el: paper, covers: true, actions: [button('Fly again', () => void fly(MISSION.options, false)), button('Main menu', () => main.back())] },
  });

  const shadowFrom = new Vector3(Infinity, 0, 0);
  let shadowAge = 0;

  /** Another choice on the Sandbox screen: the picture behind it follows at once. */
  function choice(o: FlightOptions): void {
    chosen = o;
    saveOptions(o, localStorage);
    showWeather(o.weather);
    showTime(o.time);
  }

  /** The wind behind the menu, for clouds, rain and sound. */
  let menuAir = new AirMass();
  let shown: Weather | null = null;
  function showWeather(w: Weather, again = false): void {
    if (w === shown && !again) return;
    shown = w;
    world.setWeather(w);
    menuAir = new AirMass(w, MAP.runway.heading_deg, Math.random() * 2 ** 32);
    menuAir.settle(8);
  }

  function showTime(t: FlightOptions['time']): void {
    world.setTime(t);
    model.setTime(world.look);
    flight?.setTime();
    shadowFrom.setX(Infinity);
    shadowAge = Infinity;
  }

  let ready: Promise<FlightView>;
  /** Counts the presses of Fly, so that one taken back while loading does not start a flight. */
  let asked = 0;
  /** The page on which Fly was pressed while the flight was still loading. */
  let loadingFrom: MainPage | null = null;

  async function fly(o: FlightOptions, store = true): Promise<void> {
    if (store) saveOptions(o, localStorage);
    const mine = ++asked;
    if (!flight) {
      loadingFrom = main.current;
      main.go('loading');
      await ready;
      if (mine !== asked || main.current !== 'loading') return;
    }
    const view = flight!;
    main.hide();
    world.camera.clearViewOffset();
    stillShadows(false);
    showWeather(o.weather, true);
    showTime(o.time);
    session.begin(o);
    session.input.mouse.enabled = settings.get('mouseStick');
    view.open();
    audio.start();
    parent.dataset.mode = 'flight';
    view.capture();
  }

  /** In the menu the shadow map is drawn on demand, not every frame. */
  function stillShadows(on: boolean): void {
    world.stillShadows(on);
    shadowFrom.setX(Infinity);
    shadowAge = Infinity;
  }

  function toMainMenu(...pages: MainPage[]): void {
    flight?.close();
    pause.hide();
    session.leave();
    audio.setPaused(false);
    audio.menu();
    menuCamera.reset();
    stillShadows(true);
    showWeather(chosen.weather, true);
    showTime(chosen.time);
    parent.dataset.mode = 'menu';
    main.show(...pages);
  }

  /** The mission is over: what happened, on paper. Fly again, or back to the main menu. */
  function openDebrief(): void {
    const { mission, intercept, weapons } = session;
    if (!mission || !intercept || !weapons || !flight) return;
    paper.replaceChildren(debriefView(debriefOf(mission, intercept, weapons, sim, NIGHT_INTERCEPT.debrief), flight.photos));
    toMainMenu('main', 'debrief');
  }

  // ---------------------------------------------------------------------------
  // Pause menu.

  let pausedAt = 0;
  const pause: MenuShell<PausePage> = new MenuShell<PausePage>(
    parent,
    'pause-menu',
    {
      pause: {
        el: list(
          element('h2', '', 'Paused'),
          button('Resume', () => resume()),
          button('Restart', () => restart(), { hint: 'The same start again' }),
          button('Settings', () => pause.go('settings')),
          button('Main menu', () => pause.go('confirm')),
        ),
      },
      settings: { title: 'Settings', el: settingsView('pause', settings, (a) => act(a, pause)) },
      controls: { title: 'Controls', el: element('div', 'text controls', CONTROLS_HTML) },
      confirm: {
        title: 'Main menu',
        el: list(
          element('p', '', 'End this flight and return to the main menu?'),
          button('End flight', () => toMainMenu('main')),
          button('Cancel', () => pause.back()),
        ),
      },
      restart: {
        title: 'Restart',
        el: list(
          element('p', '', 'Restart from the beginning? This flight will be lost.'),
          button('Keep flying', () => resume()),
          button('Restart', () => restart()),
        ),
      },
    },
    () => resume(),
  );

  function openPause(page: PausePage): void {
    if (!session.flying || pause.open) return;
    pausedAt = performance.now();
    session.clicker.release();
    session.keyboard.releaseAll();
    pause.show(page);
    flight!.freeCursor();
  }

  function restart(): void {
    session.restart();
    flight!.restarted();
    resume();
  }

  function resume(): void {
    pause.hide();
    session.paused = false;
    flight!.capture();
  }

  // ---------------------------------------------------------------------------
  // Keys and mouse. The menus come first; what they take does not reach the flight.

  addEventListener('keydown', (e) => {
    const menu = main.open ? main : pause;
    session.keyboard.enabled = session.flying && !menu.open;
    if (!menu.open) return;
    // Some browsers send the Esc that released the mouse as a key as well: it must not close what it opened.
    const echo = e.code === 'Escape' && menu === pause && performance.now() - pausedAt < 250;
    const closesHelp = e.code === 'KeyH' && menu === pause && pause.current === 'controls' && !e.repeat;
    if (closesHelp) pause.back();
    if (echo || closesHelp || menu.key(e)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  });
  session.keyboard.attach(window);
  for (const type of ['mousedown', 'click', 'keydown']) addEventListener(type, () => audio.unlock(), true);
  // No frames are drawn in a hidden tab; the next one turns the sound on again.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) audio.setPaused(true);
  });

  const canvas = world.renderer.domElement;
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  let drag = -1;
  canvas.addEventListener('pointerdown', (e) => {
    if (!main.open || (e.button !== 0 && e.button !== 2)) return;
    drag = e.button;
    canvas.setPointerCapture(e.pointerId);
  });
  for (const type of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(type, () => (drag = -1));
  canvas.addEventListener('pointermove', (e) => {
    if (!main.open || drag < 0) return;
    const k = TURN_PER_PX * (720 / innerHeight);
    if (drag === 0) menuCamera.turn(-e.movementX * k, e.movementY * k);
    else menuCamera.drag(e.movementX / innerHeight, e.movementY / innerHeight);
  });
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (!main.open) return;
      e.preventDefault();
      menuCamera.zoom((e.deltaMode === 0 ? e.deltaY : e.deltaY * 33) / 100);
    },
    { passive: false },
  );
  addEventListener('resize', () => void world.resize());

  // ---------------------------------------------------------------------------
  // Frames.

  /** The parked aircraft behind the menu. The simulation is not stepped. */
  let aside = 0;
  /** Whether the parked aircraft was last drawn with missiles. */
  let armed = true;
  function menuFrame(dt: number): void {
    if (main.current === 'loading') {
      const part = 0.6 * progress.cockpit + 0.4 * progress.sounds;
      bar.querySelector('p')!.textContent = `Loading cockpit and sounds: ${Math.round(part * 100)} %`;
      bar.querySelector('i')!.style.width = `${part * 100}%`;
    }
    // Weather is heard on every page of the menu.
    audio.setPaused(document.hidden);
    menuAir.step(Math.min(dt, 0.1), stand.position.y, 8, 0);
    if (main.covers) return audio.updateWeather(menuWeatherSound(world.weather, menuAir, 20));
    menuCamera.update(dt);
    standCrew(sim, world.crew);
    world.camera.fov = MENU_CAMERA.fov;
    world.camera.near = menuCamera.near;
    // Beside a page the aircraft stands in the middle of what is left of the picture.
    aside += (main.panelWidth / innerWidth - aside) * (1 - Math.exp(-dt / 0.12));
    const { width, height } = world;
    world.camera.setViewOffset(width, height, (-aside / 2) * width, 0, width, height); // also updates the projection
    world.place(menuCamera.world, 0, { dt, wind: menuAir.velocity, clear: 0.8 });
    if (world.weather.weather !== 'clear') model.setTime(world.look);
    const heard = menuWeatherSound(world.weather, menuAir, menuCamera.world.distanceTo(stand.position));
    audio.updateWeather(heard);
    for (const t of world.weather.heard) audio.thunder(t.distance, 0, heard);
    world.camera.quaternion.copy(menuCamera.orientation);
    const page = main.current === 'loading' ? loadingFrom : main.current, rails = menuRails(page, chosen);
    if (!!rails !== armed) { armed = !!rails; shadowFrom.setX(Infinity); shadowAge = Infinity; } // their shadow too
    drawAircraft(world, model, sim, stand, 1, rails);
    // Nothing moves here, so the shadow map stays valid. Only which trees are drawn in detail depends on the camera.
    shadowAge += dt;
    if (shadowAge > SHADOW_EVERY && !shadowFrom.equals(menuCamera.world)) {
      shadowFrom.copy(menuCamera.world);
      shadowAge = 0;
      world.renderer.shadowMap.needsUpdate = world.look.light.shadow > 0;
    }
    world.renderer.info.reset();
    world.renderer.autoClear = true;
    world.renderer.render(world.scene, world.camera);
  }

  let last = performance.now();
  let frames = 0;
  let since = last;
  let perf = '';
  function tick(now: number): void {
    requestAnimationFrame(tick);
    const dt = Math.max(0, Math.min(now - last, 250)) / 1000;
    last = now;
    if (session.flying) {
      flight!.frame(now, dt, perf);
      if (session.mission?.ended && !pause.open) openDebrief();
    } else menuFrame(dt);
    frames++;
    if (now - since > 500) {
      const { calls, triangles } = world.renderer.info.render;
      const rate = `${((frames * 1000) / (now - since)).toFixed(0)} fps`;
      perf = `${rate} · ${calls} calls · ${(triangles / 1000).toFixed(0)}k tris`;
      if (!fps.hidden) fps.textContent = rate;
      frames = 0;
      since = now;
    }
  }

  // For the photograph script and debugging in the browser console.
  if (DEBUG_NAMES) Object.assign(window, { world, model, sim, session, rig, audio, settings, menuCamera, main, pause, __time: showTime, __weather: (w: Weather, seed?: number) => { showWeather(w, true); if (seed !== undefined) world.setWeather(w, seed); showTime(world.time); } });

  let back = false;
  try {
    back = sessionStorage.getItem(RETURN_KEY) === '1';
    sessionStorage.removeItem(RETURN_KEY);
  } catch {
    // storage is blocked
  }
  toMainMenu(...((back ? ['main', 'modes', 'settings'] : ['main']) as MainPage[]));
  loading.remove();
  requestAnimationFrame((t) => {
    last = since = t;
    tick(t);
    performance.mark('menu');
    // After the first picture, so that nothing here delays it.
    setTimeout(() => {
      ready = loadFlight();
      ready.catch((e: unknown) => {
        console.error(e);
        bar.querySelector('p')!.textContent = `The flight could not be loaded: ${e instanceof Error ? e.message : String(e)}`;
      });
      const direct = optionsFromAddress(location.search);
      if (direct) void fly(direct, false);
    });
  });
}
