import type { ControlDef } from '../data/cockpit';
import type { Shot } from '../audio/mix';
import { FixedStepLoop } from '../core/FixedStepLoop';
import { ControlClicker } from '../input/ControlClicker';
import { Keyboard } from '../input/Keyboard';
import { PilotInput, neutralFrame } from '../input/PilotInput';
import { CHECKLIST, Checklist, MISSION_CHECKLIST, NIGHT_CHECKLIST, NIGHT_SWITCHES, type ProbeRoot } from '../sim/Checklist';
import { TIMES } from '../data/timeOfDay';
import { isGloomy } from '../data/weather';
import type { Simulation, StartKind } from '../sim/Simulation';
import { Sound } from '../sim/Sound';
import { Intercept } from '../intercept/Intercept';
import { Mission } from '../intercept/Mission';
import { NIGHT_INTERCEPT } from '../data/mission';
import { RadioLink } from '../radio/RadioLink';
import { R27R } from '../data/weapon';
import { WeaponSystem, type WeaponTone } from '../weapons/WeaponSystem';
import { DEFAULT_OPTIONS, targetOf, type FlightOptions } from './sandbox';

export const SIM_DT = 1 / 120; // s

const newSeed = (): number => Math.floor(Math.random() * 2 ** 32);

/** Where the kneeboard starts for each kind of start. */
const CHECKLIST_START: Record<StartKind, string | null> = { cold: null, apron: 'chocksOut', runway: 'takeoff', airborne: 'landing' };

/**
 * One flight after another: the simulation and everything that belongs to a
 * flight, from Fly to the return to the menu. Every start resets all of it,
 * so a flight never knows what happened before. No DOM and no drawing.
 *
 * Between flights the simulation holds a cold start, which the menu shows and
 * nobody steps.
 */
export class FlightSession {
  readonly keyboard = new Keyboard();
  readonly input = new PilotInput(this.keyboard);
  readonly checklist = new Checklist();
  readonly sound = new Sound();
  readonly clicker = new ControlClicker(() => this.sim.aircraft.sys.sw);
  /** Ground control and what is said on the radio. */
  radio!: RadioLink;
  /** The target and the command post; null in the Sandbox. */
  intercept: Intercept | null = null;
  /** The script of the night intercept; null in every other flight. */
  mission: Mission | null = null;
  /** Radar and missiles; null in a flight without weapons. */
  weapons: WeaponSystem | null = null;
  options: FlightOptions = { ...DEFAULT_OPTIONS };
  /** A flight is on; false while the main menu is open. */
  flying = false;
  /** Stopped with P. The pause menu stops the flight by itself. */
  paused = false;
  /** A one-off sound starts. */
  onShot: (s: Shot) => void = () => {};
  /** A tone of the radar starts. */
  onTone: (t: WeaponTone) => void = () => {};
  /** A missile leaves its rail. */
  onLaunch: () => void = () => {};
  /** The cannon begins to fire, or stops. */
  onCannon: (on: boolean) => void = () => {};
  /** The sound of a hit, or of a missile that came down, arrives, from this far away, m. */
  onBlast: (distance: number) => void = () => {};
  /** The pilot moved a control; `back`: switched off or turned down. */
  onMove: (id: ControlDef['id'], back: boolean) => void = () => {};
  private firing = false;
  private readonly frame = neutralFrame();
  private readonly loop = new FixedStepLoop(SIM_DT, (dt) => this.step(dt));

  constructor(readonly sim: Simulation) {
    this.reset({ ...DEFAULT_OPTIONS, start: 'cold' });
  }

  /** Fly. `seed`: of the gusts; a new one for each flight unless a test asks for the same. */
  begin(options: FlightOptions, seed = newSeed()): void {
    this.options = { ...options };
    this.reset(options, TIMES[options.time].dark || isGloomy(options.weather), seed);
    this.flying = true;
  }

  /** The same start again. */
  restart(): void {
    this.begin(this.options);
  }

  /** The restart key asks first, so that a slip does not end a long flight. After a crash there is nothing to lose. */
  get asksBeforeRestart(): boolean {
    return this.flying && !this.sim.aircraft.crashed;
  }

  /** Back to the main menu: nothing of this flight stays. */
  leave(): void {
    this.reset({ ...DEFAULT_OPTIONS, start: 'cold' });
    this.flying = false;
  }

  /** Runs the simulation for one drawn frame; returns how far to interpolate. */
  advance(dt: number): number {
    return this.loop.advance(dt).alpha;
  }

  /** One fixed step with the pilot's input as it is now. */
  step(dt: number): void {
    this.input.sample(dt, this.frame);
    this.stepWeapons(dt);
    this.sim.step(dt, this.frame);
    this.intercept?.step(dt, this.radio);
    if (this.intercept && this.intercept.heard !== null) this.onBlast(this.intercept.heard);
    this.mission?.step(dt, this.radio);
    this.radio.step(dt);
    for (const s of this.sound.step(dt, this.sim)) this.onShot(s);
  }

  private stepWeapons(dt: number): void {
    const { weapons: w, intercept: i } = this;
    if (!w) return;
    const target = i && i.phase !== 'waiting' && !i.destroyed ? i.intruder : null;
    for (const t of w.step(dt, this.frame, target, !!i?.cues(this.radio))) this.onTone(t);
    if (i) {
      i.guidance.firing = this.mission ? this.mission.firing : w.radar.transmitting;
      i.guidance.aside = !!this.mission?.aside;
    }
    if (w.cannon.firing !== this.firing) this.onCannon((this.firing = w.cannon.firing));
  }

  /** What the checklist reads. */
  root(): ProbeRoot {
    const { aircraft } = this.sim;
    return { sw: aircraft.sys.sw.pos, sys: aircraft.sys, ac: aircraft, sim: this.sim, gc: this.radio.gc, mission: this.mission };
  }

  /** `dark`: dusk, night, rain or storm; the lights are set as a pilot would have them, and the checklist asks for them. */
  private reset(options: FlightOptions, dark = false, seed = 1): void {
    const { start: kind, weather, weapons, radarOn } = options, intercept = targetOf(options);
    this.clicker.release();
    if (this.firing) this.onCannon((this.firing = false));
    this.weapons = weapons === 'none' ? null : new WeaponSystem(this.sim, R27R, !intercept);
    this.sim.start(kind, weather, seed, this.weapons?.stores());
    if (kind !== 'cold') this.weapons?.setReady(!!radarOn);
    this.intercept = intercept ? new Intercept(this.sim, intercept, seed, options.mission ? NIGHT_INTERCEPT.approach : null) : null;
    if (this.weapons) { this.weapons.onHit = () => this.intercept?.destroy(); this.weapons.onLaunch = () => this.onLaunch(); this.weapons.onThud = (d) => this.onBlast(d); }
    if (dark) Object.assign(this.sim.aircraft.sys.sw.pos, NIGHT_SWITCHES[kind]);
    this.radio = new RadioLink(this.sim, weather);
    this.mission = options.mission && this.intercept && this.weapons ? new Mission(this.sim, this.intercept, this.weapons, NIGHT_INTERCEPT) : null;
    this.radio.desk = this.mission;
    this.sound.reset(this.sim);
    this.sim.aircraft.sys.sw.onMove = (id, back) => this.onMove(id, back);
    this.checklist.reset(this.mission ? MISSION_CHECKLIST : dark ? NIGHT_CHECKLIST : CHECKLIST);
    const at = CHECKLIST_START[kind];
    if (at === 'takeoff' || at === 'landing') this.checklist.jumpTo(at);
    else if (at) this.checklist.jumpToStep(at);
    this.input.reset();
    Object.assign(this.frame, neutralFrame());
    this.loop.reset();
    this.paused = false;
  }
}
