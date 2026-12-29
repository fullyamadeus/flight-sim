import { Quaternion, Vector3 } from 'three';
import type { AircraftData } from '../data/aircraft';
import { EXTERIOR } from '../data/exterior';
import type { MapData } from '../data/map';
import type { ControlFrame } from '../input/PilotInput';
import { Aircraft } from './Aircraft';
import { Exterior } from './Exterior';
import { DEG, KMH } from './units';
import { atmosphere, tasFromCas } from './atmosphere';
import { trimLevel } from './trim';
import { GearGround } from './GroundModel';
import { neutralFrame } from '../input/PilotInput';
import { GroundCrew } from './GroundCrew';
import { Obstacles } from './Obstacles';
import { AirspaceWatch } from '../world/Airspace';
import { AirMass } from './AirMass';
import type { Weather } from '../data/weather';

/**
 * - cold: on the apron stand, cold and dark, chocks in: the full procedure
 * - apron: quick start, same stand, engines running, chocks out
 * - runway: lined up, engines running (M2)
 * - airborne: on the extended centreline (M2)
 */
export type StartKind = 'cold' | 'apron' | 'runway' | 'airborne';

/** Render snapshot, interpolated between fixed steps. */
export interface PoseSnapshot {
  position: Vector3;
  orientation: Quaternion;
}

/** World + aircraft, stepped at a fixed rate. Pure logic: no DOM, no rendering. */
export class Simulation {
  aircraft!: Aircraft;
  ground!: GearGround;
  readonly crew: GroundCrew;
  readonly obstacles: Obstacles;
  /** Says when the aircraft enters or leaves foreign airspace. It only informs. */
  readonly airspace: AirspaceWatch;
  /** Visible positions of the moving parts, for the chase view. */
  readonly exterior = new Exterior(EXTERIOR);
  readonly prev: PoseSnapshot = { position: new Vector3(), orientation: new Quaternion() };
  time = 0;
  startKind: StartKind = 'runway';
  private startWeather: Weather = 'clear';
  private seed = 0;
  private stores = { mass: 0, cdA: 0 };

  constructor(
    readonly data: AircraftData,
    readonly map: MapData,
    readonly groundHeight: (x: number, z: number) => number,
    initial: StartKind = 'runway',
  ) {
    this.crew = new GroundCrew(map.groundCrew);
    this.obstacles = new Obstacles(map.airfield);
    this.airspace = new AirspaceWatch(map.airspace);
    this.start(initial);
  }

  /** Runway threshold position and unit direction of the runway heading (world x/z). */
  runwayFrame(): { threshold: Vector3; dir: Vector3; elevation: number } {
    const r = this.map.runway;
    const h = r.heading_deg * DEG;
    const dir = new Vector3(Math.sin(h), 0, -Math.cos(h)); // heading 0 = north = −z
    const elevation = this.groundHeight(r.centre[0], r.centre[1]);
    const threshold = new Vector3(r.centre[0], elevation, r.centre[1]).addScaledVector(dir, -r.length / 2);
    return { threshold, dir, elevation };
  }

  /** `seed`: of gusts and turbulence; the same seed gives the same flight. `stores`: see `Aircraft.stores`. */
  start(kind: StartKind, weather: Weather = 'clear', seed = 1, stores = { mass: 0, cdA: 0 }): void {
    this.stores = stores;
    this.startKind = kind;
    this.startWeather = weather;
    this.seed = weather === 'clear' ? 0 : seed;
    this.aircraft = new Aircraft(this.data);
    this.aircraft.stores = { ...stores };
    const air = new AirMass(weather, this.map.runway.heading_deg, seed);
    this.ground = new GearGround(this.map, this.groundHeight);
    const a = this.aircraft;
    const { dir, elevation } = this.runwayFrame();
    this.crew.reset();
    this.idleTime = 0;
    a.sys.fieldElevation = elevation;
    a.sys.runwayHeadingDeg = this.map.runway.heading_deg % 360;
    if (kind === 'cold' || kind === 'apron') {
      const s = this.map.starts[kind];
      a.position.set(s.position[0], 0, s.position[1]);
      a.position.y = this.ground.surface(s.position[0], s.position[1]).height - this.data.gear.left[1];
      a.orientation.setFromAxisAngle(new Vector3(0, 1, 0), -s.heading_deg * DEG);
      a.updateAirData(0);
      if (kind === 'cold') a.sys.setColdAndDark();
      else {
        // Quick start: engines running, flaps set; chocks still in until the crew is asked to remove them.
        a.flaps.setImmediate('takeoff');
        a.sys.ext.chocks = true;
      }
      this.settle();
    } else if (kind === 'runway') {
      const s = this.map.starts.runway;
      a.position.set(s.position[0], elevation - this.data.gear.left[1], s.position[1]);
      a.orientation.setFromAxisAngle(new Vector3(0, 1, 0), -s.heading_deg * DEG);
      a.flaps.setImmediate(s.flaps);
      this.settle();
    } else {
      const s = this.map.starts.airborne;
      const centre = new Vector3(this.map.runway.centre[0], elevation, this.map.runway.centre[1]);
      a.position.copy(centre).addScaledVector(dir, s.alongTrack);
      a.position.y = elevation + s.heightAboveField;
      a.orientation.setFromAxisAngle(new Vector3(0, 1, 0), -s.heading_deg * DEG);
      a.gear.setDown(false);
      a.flaps.setImmediate(s.flaps);
      a.heightAboveGround = s.heightAboveField;
      a.weather = air;
      air.settle(a.heightAboveGround);
      this.ground.airTime = Infinity; // already in flight
      trimLevel(a, tasFromCas(s.ias_kmh * KMH, atmosphere(a.position.y)));
    }
    // The struts have settled in still air; now the wind blows.
    a.weather = air;
    air.settle(a.heightAboveGround);
    a.sys.sw.pos['hsiCourse'] = a.sys.runwayHeadingDeg; // the course arrow starts along runway 07
    a.updateAirData(0);
    this.time = 0;
    this.airspace.reset(a.position.x, a.position.z);
    this.exterior.reset(a, this.ground);
    this.snapshot();
  }

  /** Puts the aircraft somewhere else in the air, clean and trimmed in level flight. `heading` in rad, `tas` in m/s. Only right after `start('airborne')`. */
  place(position: Vector3, heading: number, tas: number): void {
    const a = this.aircraft;
    a.position.copy(position);
    a.orientation.setFromAxisAngle(new Vector3(0, 1, 0), -heading);
    a.heightAboveGround = position.y - this.groundHeight(position.x, position.z);
    a.weather.settle(a.heightAboveGround);
    trimLevel(a, tas);
    this.airspace.reset(position.x, position.z);
    this.exterior.reset(a, this.ground);
    this.snapshot();
  }

  /** Lets the struts settle under the aircraft's weight, brakes on, before handing over. */
  private settle(): void {
    const a = this.aircraft;
    const f = neutralFrame();
    f.brake = 1;
    for (let i = 0; i < 240; i++) a.step(1 / 120, f, this.ground);
    a.velocity.set(0, 0, 0);
    a.rates.set(0, 0, 0);
    a.sys.pneu.brake.fill(0);
    a.sys.time = 0;
    a.sys.events.clear();
  }

  /** Seconds with both engines at idle, stopped on the ground (shutdown checklist). */
  idleTime = 0;

  /** The aircraft (CG) is over the runway surface. */
  get onRunway(): boolean {
    return this.ground.onRunway(this.aircraft.position.x, this.aircraft.position.z);
  }

  /** On the runway, within 5° of its heading, near the centreline, stopped. */
  get linedUp(): boolean {
    const a = this.aircraft;
    const { across } = this.ground.runwayCoords(a.position.x, a.position.z);
    const dh = ((((a.heading() / DEG - this.map.runway.heading_deg) % 360) + 540) % 360) - 180;
    return this.onRunway && Math.abs(across) < 6 && Math.abs(dh) < 5 && Math.hypot(a.velocity.x, a.velocity.z) < 1;
  }

  /** Stopped within 40 m of the stand. */
  get onStand(): boolean {
    const a = this.aircraft;
    const p = this.map.starts.cold.position;
    return Math.hypot(a.position.x - p[0], a.position.z - p[1]) < 40 && Math.hypot(a.velocity.x, a.velocity.z) < 0.5;
  }

  reset(): void {
    this.start(this.startKind, this.startWeather, this.seed, this.stores);
  }

  private snapshot(): void {
    this.prev.position.copy(this.aircraft.position);
    this.prev.orientation.copy(this.aircraft.orientation);
    this.exterior.snapshot();
  }

  step(dt: number, c: ControlFrame): void {
    this.snapshot();
    const a = this.aircraft;
    if (a.crashed) {
      this.airspace.message = null; // time stands still now, so it would stay beside the crash message
      a.velocity.set(0, 0, 0);
      a.rates.set(0, 0, 0);
      return;
    }
    a.weather.step(dt, a.position.y, a.heightAboveGround, a.tas);
    a.step(dt, c, this.ground);
    // What stands still hits nothing.
    if (!a.crashed && a.velocity.lengthSq() > 0.01) a.crashed = this.obstacles.crash(a.position, a.orientation);
    this.exterior.step(dt, a, this.ground);
    this.crew.step(dt, a);
    const idle = a.weightOnWheels && a.throttle.dry <= 0.01 && a.engines.every((e) => e.lit) && Math.hypot(a.velocity.x, a.velocity.z) < 0.5;
    this.idleTime = idle ? this.idleTime + dt : 0;
    this.time += dt;
    this.airspace.step(this.time, a.position.x, a.position.z);
  }

  interpolate(alpha: number, out: PoseSnapshot): PoseSnapshot {
    out.position.lerpVectors(this.prev.position, this.aircraft.position, alpha);
    out.orientation.slerpQuaternions(this.prev.orientation, this.aircraft.orientation, alpha);
    return out;
  }
}
