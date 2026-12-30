/** Flies the night intercept by its script: the cues, the orders he hears, the radio menu and the weapon keys. Nothing else tells him what to do. */
import { NIGHT_INTERCEPT } from '../../src/data/mission';
import { R27R } from '../../src/data/weapon';
import type { Approach } from '../../src/intercept/Intruder';
import { Mission, type Stage } from '../../src/intercept/Mission';
import type { ReportId } from '../../src/radio/GroundControl';
import type { Simulation } from '../../src/sim/Simulation';
import { WeaponSystem } from '../../src/weapons/WeaponSystem';
import { CuePilot } from './CuePilot';
import type { KeyboardPilot } from './KeyboardPilot';

const DT = 1 / 120;
/** Seconds from an enabled row of the radio menu to the report. */
const REPORT_AFTER = 3;

export class MissionPilot extends CuePilot {
  readonly weapons: WeaponSystem;
  readonly mission: Mission;
  /** When each stage began, seconds in this pilot's flight, and how far the target was. */
  readonly stages: { stage: Stage; t: number; distance: number; inside: boolean }[] = [];
  /** Which orders he does not follow. */
  ignore: (stage: Stage) => boolean = () => false;
  private ready = 0;
  private rock = 0;
  private beside = 0;
  private lockWait = 0;
  private last: Stage = 'alert';

  /** `sim` must have been started with the weapons of `load`. */
  constructor(sim: Simulation, weapons: WeaponSystem, seed: number, approach: Approach = NIGHT_INTERCEPT.approach) {
    super(sim, 'storm', 'full', seed, 0, approach);
    this.weapons = weapons;
    this.mission = new Mission(sim, this.intercept, weapons, NIGHT_INTERCEPT);
    weapons.onHit = () => this.intercept.destroy();
    this.radio.desk = this.mission;
  }

  static begin(sim: Simulation, seed: number, approach?: Approach): MissionPilot {
    const w = new WeaponSystem(sim, R27R);
    sim.start('runway', 'storm', seed, w.stores());
    w.setReady(false);
    return new MissionPilot(sim, w, seed, approach);
  }

  /** Until the stage `end` begins. */
  until(end: Stage, maxSeconds = 2400): this {
    const stop = new Error('stop');
    try {
      this.chase(maxSeconds, Infinity, () => {
        this.act();
        if (this.mission.stage === end) throw stop;
      });
    } catch (e) { if (e !== stop) throw e; }
    return this;
  }

  private act(): void {
    const { mission: m, weapons: w, radio, intercept: i } = this, { stage } = m, follow = !this.ignore(stage);
    const c = { radar: false, radarLock: false, fire: false, cannon: false }, target = i.phase === 'waiting' || i.destroyed ? null : i.intruder;
    // What the radio menu offers, he says.
    const row = radio.menu().find((r) => r.group === 'command' && r.enabled);
    this.ready = row && follow ? this.ready + DT : 0;
    if (this.ready > REPORT_AFTER) { this.ready = 0; radio.request(row!.id as ReportId); }
    this.rock = stage === 'signal' && follow && !m.did.rocked && this.said('c.signal') ? this.rock + DT : 0;
    // The burst: once he is well out to the side and sees the target clear of his nose, for half a second.
    if (stage === 'warning' && follow && !m.did.burst && this.said('c.warn') && (this.beside < 45 || this.beside > 45.01 || this.clear)) this.beside += DT;
    c.cannon = this.beside > 45.01 && this.beside < 45.5;
    if (follow && this.said('c.lock') && stage === 'lock') {
      if (!w.radar.transmitting && (this.lockWait += DT) > 2) { c.radar = true; this.lockWait = 0; }
      if (w.radar.state === 'search' && w.radar.contact && (this.lockWait += DT) > 1) { c.radarLock = true; this.lockWait = 0; }
    }
    c.fire = stage === 'fire' && follow && w.permitted && (this.said('c.fire') || this.said('c.again'));
    w.step(DT, c, target, !!i.cues(radio));
    i.guidance.firing = m.firing;
    i.guidance.aside = m.aside;
    m.step(DT, radio);
    if (m.stage !== this.last) this.stages.push({ stage: (this.last = m.stage), t: this.t, distance: this.sim.aircraft.position.distanceTo(i.intruder.position), inside: i.inside });
  }

  /** The target is more than 6° from the nose. */
  private get clear(): boolean {
    const a = this.sim.aircraft, to = this.intercept.intruder.position.clone().sub(a.position);
    return to.angleTo(to.clone().set(0, 0, -1).applyQuaternion(a.orientation)) > 0.105;
  }

  /** He has heard it in this flight. */
  said(id: string): boolean {
    return this.heard.some((h) => h.id === id);
  }

  when(stage: Stage): number {
    return this.stages.find((s) => s.stage === stage)?.t ?? Infinity;
  }

  protected override flyByVoice(s: ReturnType<KeyboardPilot['state']>): { pitch: number; roll: number } {
    const by = super.flyByVoice(s);
    return this.rock > 0 ? { pitch: by.pitch, roll: this.bankTo(this.rock % 5 < 2.5 ? 28 : -28, s) } : by;
  }
}
