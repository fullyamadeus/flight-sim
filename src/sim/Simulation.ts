import { Quaternion, Vector3 } from 'three';
import type { AircraftData } from '../data/aircraft';
import type { MapData } from '../data/map';
import type { ControlFrame } from '../input/PilotInput';
import { Aircraft } from './Aircraft';
import { DEG, KMH } from './units';
import { atmosphere, tasFromCas } from './atmosphere';
import { trimLevel } from './trim';
import { GearGround } from './GroundModel';
import { neutralFrame } from '../input/PilotInput';

export type StartKind = 'runway' | 'airborne';

/** Render snapshot, interpolated between fixed steps. */
export interface PoseSnapshot {
  position: Vector3;
  orientation: Quaternion;
}

/** World + aircraft, stepped at a fixed rate. Pure logic: no DOM, no rendering. */
export class Simulation {
  aircraft!: Aircraft;
  ground!: GearGround;
  readonly prev: PoseSnapshot = { position: new Vector3(), orientation: new Quaternion() };
  time = 0;
  startKind: StartKind = 'runway';

  constructor(
    readonly data: AircraftData,
    readonly map: MapData,
    readonly groundHeight: (x: number, z: number) => number,
  ) {
    this.start('runway');
  }

  /** Runway threshold position and unit direction of the runway heading (world x/z). */
  runwayFrame(): { threshold: Vector3; dir: Vector3; elevation: number } {
    const r = this.map.runway;
    const h = r.heading_deg * DEG;
    const dir = new Vector3(Math.sin(h), 0, -Math.cos(h)); // heading 0 = north = −z
    const elevation = this.groundHeight(r.centre[0], r.centre[1]) + r.surfaceOffset;
    const threshold = new Vector3(r.centre[0], elevation, r.centre[1]).addScaledVector(dir, -r.length / 2);
    return { threshold, dir, elevation };
  }

  start(kind: StartKind): void {
    this.startKind = kind;
    this.aircraft = new Aircraft(this.data);
    this.ground = new GearGround(this.map, this.groundHeight);
    const a = this.aircraft;
    const { threshold, dir, elevation } = this.runwayFrame();
    if (kind === 'runway') {
      const s = this.map.starts.runway;
      a.position.copy(threshold).addScaledVector(dir, s.distanceFromThreshold);
      a.position.y = elevation - this.data.gear.left[1];
      a.orientation.setFromAxisAngle(new Vector3(0, 1, 0), -s.heading_deg * DEG);
      a.flaps.setImmediate(s.flaps);
      // Let the struts settle under the aircraft's weight, brakes on, before handing over.
      const f = neutralFrame();
      f.brake = 1;
      for (let i = 0; i < 240; i++) a.step(1 / 120, f, this.ground);
      a.velocity.set(0, 0, 0);
      a.rates.set(0, 0, 0);
      this.ground.touchdowns = 0;
    } else {
      const s = this.map.starts.airborne;
      const centre = new Vector3(this.map.runway.centre[0], elevation, this.map.runway.centre[1]);
      a.position.copy(centre).addScaledVector(dir, s.alongTrack);
      a.position.y = elevation + s.heightAboveField;
      a.orientation.setFromAxisAngle(new Vector3(0, 1, 0), -s.heading_deg * DEG);
      a.gear.setDown(false);
      a.flaps.setImmediate(s.flaps);
      a.heightAboveGround = s.heightAboveField;
      trimLevel(a, tasFromCas(s.ias_kmh * KMH, atmosphere(a.position.y)));
    }
    a.updateAirData(0);
    this.time = 0;
    this.snapshot();
  }

  reset(): void {
    this.start(this.startKind);
  }

  private snapshot(): void {
    this.prev.position.copy(this.aircraft.position);
    this.prev.orientation.copy(this.aircraft.orientation);
  }

  step(dt: number, c: ControlFrame): void {
    this.snapshot();
    const a = this.aircraft;
    if (a.crashed) {
      a.velocity.set(0, 0, 0);
      a.rates.set(0, 0, 0);
      return;
    }
    a.step(dt, c, this.ground);
    this.time += dt;
  }

  interpolate(alpha: number, out: PoseSnapshot): PoseSnapshot {
    out.position.lerpVectors(this.prev.position, this.aircraft.position, alpha);
    out.orientation.slerpQuaternions(this.prev.orientation, this.aircraft.orientation, alpha);
    return out;
  }
}
