import { Vector3 } from 'three';
import type { Spoken } from './RadioChannel';
import { GroundControl, type ForeignZone, type MenuItem, type RadioState, type ReportId, type RequestId, type TowerRequest } from './GroundControl';
import type { CrewAction } from '../sim/GroundCrew';
import type { Simulation } from '../sim/Simulation';
import type { Weather } from '../data/weather';
import { DEG } from '../sim/units';
import { toRunway } from '../data/map';
import { TALKDOWN, type RadarFix } from './TalkDown';
import type { Zone } from '../world/Airspace';

/** Seconds of flight the controller looks ahead for a border, and between two looks. ESTIMATED. */
const AHEAD_S = 60;
const LOOK_EVERY_S = 0.5;
/** Where an aircraft counts as on final for 07. ESTIMATED. */
const FINAL = { heading_deg: 30, aside_m: 1_500 };
/** Slower than this nobody is told that a border is ahead, m/s. */
const SLOW = 50;

const REPORTS: readonly string[] = ['identified', 'call', 'silent', 'burst'];
const CREW_ACTIONS: readonly string[] = ['powerOn', 'powerOff', 'chocksIn', 'chocksOut'];
const foreign = (z: Zone | null): ForeignZone | null => (z && !z.friendly ? (z.id as ForeignZone) : null);

/**
 * Joins ground control to one flight. Reads the simulation after each fixed step and never changes
 * it, except that a request to the ground crew is passed on to them at once, as before M5.
 * A new flight gets a new one.
 */
export class RadioLink {
  readonly gc: GroundControl;
  /** Who takes the player's reports to the command post: the mission, if there is one. */
  desk: { menu(powered: boolean): MenuItem[]; report(id: ReportId, radio: RadioLink): boolean } | null = null;
  private heardCrew: object | null;
  private heardVoice: number;
  private ahead: ForeignZone | null = null;
  private lookIn = 0;
  private readonly nose = new Vector3();

  constructor(private readonly sim: Simulation, private readonly weather: Weather) {
    this.gc = new GroundControl(sim.startKind, sim.map.runway.heading_deg);
    this.heardCrew = sim.crew.message;
    this.heardVoice = sim.aircraft.sys.voice.serial;
    this.gc.step(0, this.state(0)); // the menu can be used at once
  }

  get powered(): boolean {
    const { sys } = this.sim.aircraft;
    return sys.dc && sys.sw.get('radio') === 1;
  }

  get speaking(): Spoken | null {
    return this.gc.channel.current;
  }

  /** The rows of the radio menu. Those of the command post come last, so that the others keep their numbers. */
  menu(): MenuItem[] {
    return [...this.gc.menu(), ...(this.desk?.menu(this.powered) ?? [])];
  }

  step(dt: number): void {
    const { crew, aircraft } = this.sim;
    if (crew.message !== this.heardCrew) {
      this.heardCrew = crew.message;
      if (crew.message) this.gc.crewReports(crew.message.key);
    }
    const { voice } = aircraft.sys;
    if (voice.serial !== this.heardVoice) {
      this.heardVoice = voice.serial;
      if (voice.current) this.gc.warn(voice.current.id.replace(/(-repeat)+$/, ''));
    }
    this.gc.step(dt, this.state(dt));
  }

  /** A row of the radio menu, or the scripted pilot. Returns false if nothing was asked or the crew refuse. */
  request(id: RequestId): boolean {
    if (this.gc.asking) return false;
    if (REPORTS.includes(id)) return this.desk?.report(id as ReportId, this) ?? false;
    if (!CREW_ACTIONS.includes(id)) {
      if (!this.powered) return false;
      this.gc.requestTower(id as TowerRequest);
      return true;
    }
    const { crew, aircraft } = this.sim;
    const taken = crew.request(id as CrewAction, aircraft);
    this.heardCrew = crew.message; // the answer to this, not a report of its own
    this.gc.askedCrew(id as CrewAction, crew.message!.key);
    return taken;
  }

  /** The aircraft on the landing radar of runway 07. */
  get radar(): RadarFix {
    const a = this.sim.aircraft, { map } = this.sim, v = a.velocity;
    const { along, right } = toRunway(a.position.x, a.position.z, map);
    const nose = this.nose.set(0, 0, -1).applyQuaternion(a.orientation); // Aircraft.heading() writes to its workspace
    const heading_deg = Math.atan2(nose.x, -nose.z) / DEG;
    return {
      toAim_m: TALKDOWN.aimPastThreshold_m - map.runway.length / 2 - along,
      right_m: right,
      height_m: a.position.y + a.data.gear.left[1] - a.sys.fieldElevation,
      verticalSpeed_mps: v.y,
      heading_deg,
      track_deg: Math.hypot(v.x, v.z) > 1 ? Math.atan2(v.x, -v.z) / DEG : heading_deg,
    };
  }

  private state(dt: number): RadioState {
    const { sim } = this;
    const a = sim.aircraft;
    const { x, z } = a.position;
    const { x: vx, y: vy, z: vz } = a.velocity;
    const speed = Math.hypot(vx, vz);
    const { map } = sim;
    if ((this.lookIn -= dt) <= 0) {
      this.lookIn = LOOK_EVERY_S;
      this.ahead = speed > SLOW ? foreign(map.airspace.at(x + vx * AHEAD_S, z + vz * AHEAD_S)) : null;
    }
    const { along, right } = toRunway(x, z, map);
    const track = Math.atan2(vx, -vz) / DEG;
    const off = Math.abs(((((track - map.runway.heading_deg) % 360) + 540) % 360) - 180);
    return {
      weather: this.weather,
      radioPowered: this.powered,
      starting: a.sys.starter.started || a.engines.some((e) => e.lit),
      enginesRunning: a.engines.filter((e) => e.state === 'running').length,
      chocksIn: a.sys.ext.chocks,
      onGround: a.weightOnWheels,
      onRunway: sim.onRunway,
      onStand: sim.onStand,
      gearDown: a.gear.downLocked,
      groundSpeed_mps: speed,
      verticalSpeed_mps: vy,
      heightAboveGround_m: a.heightAboveGround,
      distanceToAirfield_m: Math.hypot(along, right),
      onFinal: along < -map.runway.length / 2 && Math.abs(right) < FINAL.aside_m && off < FINAL.heading_deg,
      zone: foreign(sim.airspace.current),
      zoneAhead: this.ahead,
      crashed: a.crashed !== null,
      radar: this.radar,
    };
  }
}
