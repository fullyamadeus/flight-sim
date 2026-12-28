import { Vector3 } from 'three';
import type { GroundCrewData } from '../data/map';
import type { Aircraft } from './Aircraft';

export type CrewAction = 'powerOn' | 'powerOff' | 'chocksIn' | 'chocksOut';
/** What the crew has to say: request taken, done, or why not. Ground control puts it into words (src/radio). */
export type CrewReport = CrewAction | 'ack' | 'already' | 'moving' | 'engines' | 'torn' | 'busy';

/**
 * Ground crew: connects ground power and places or removes the chocks on
 * request, after a delay. They will not approach a moving aircraft or one
 * with the engines above idle. Taxiing away with the cable connected tears
 * it off and the ground power is lost.
 *
 * States: idle, or working on one request (`pending`) until `t` reaches 0.
 */
export class GroundCrew {
  pending: { action: CrewAction; t: number } | null = null;
  /** Latest report and when it was made. Every report is a new object. */
  message: { key: CrewReport; time: number } | null = null;
  private readonly anchor = new Vector3();
  time = 0;

  constructor(private readonly d: GroundCrewData) {}

  reset(): void {
    this.pending = null;
    this.message = null;
    this.anchor.set(0, 0, 0);
    this.time = 0;
  }

  private say(key: CrewReport): void {
    this.message = { key, time: this.time };
  }

  /** Ground speed, m/s. */
  private static gs(ac: Aircraft): number {
    return Math.hypot(ac.velocity.x, ac.velocity.z);
  }

  /** Asks the crew to do something. Returns false if they refuse. */
  request(action: CrewAction, ac: Aircraft): boolean {
    const ext = ac.sys.ext;
    if (this.pending) {
      this.say('busy');
      return false;
    }
    const done = { powerOn: ext.groundPower, powerOff: !ext.groundPower, chocksIn: ext.chocks, chocksOut: !ext.chocks }[action];
    if (done) {
      this.say('already');
      return false;
    }
    if (!ac.weightOnWheels || GroundCrew.gs(ac) > 0.5) {
      this.say('moving');
      return false;
    }
    if (ac.engines.some((e) => e.rpm > this.d.maxApproachRpm)) {
      this.say('engines');
      return false;
    }
    const t = action === 'powerOn' ? this.d.connectTime : action === 'powerOff' ? this.d.disconnectTime : this.d.chockTime;
    this.pending = { action, t };
    this.say('ack');
    return true;
  }

  step(dt: number, ac: Aircraft): void {
    this.time += dt;
    const ext = ac.sys.ext;
    if (this.pending) {
      // The crew stop working if the aircraft moves off.
      if (GroundCrew.gs(ac) > 0.5) {
        this.pending = null;
        this.say('moving');
      } else if ((this.pending.t -= dt) <= 0) {
        const a = this.pending.action;
        this.pending = null;
        if (a === 'powerOn') {
          ext.groundPower = true;
          this.anchor.copy(ac.position);
        } else if (a === 'powerOff') ext.groundPower = false;
        else ext.chocks = a === 'chocksIn';
        this.say(a);
        ac.sys.event(`crew:${a}`);
      }
    }
    if (ext.groundPower && Math.hypot(ac.position.x - this.anchor.x, ac.position.z - this.anchor.z) > this.d.cableSlack) {
      ext.groundPower = false;
      this.say('torn');
      ac.sys.event('cableTorn');
    }
  }

  /** Ground power connected where the aircraft stands now (starts that begin on ground power). */
  connectHere(ac: Aircraft): void {
    ac.sys.ext.groundPower = true;
    this.anchor.copy(ac.position);
  }
}
