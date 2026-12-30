import type { MissionData } from '../data/mission';
import type { MenuItem, ReportId } from '../radio/GroundControl';
import type { RadioLink } from '../radio/RadioLink';
import type { Simulation } from '../sim/Simulation';
import { DEG } from '../sim/units';
import type { WeaponSystem } from '../weapons/WeaponSystem';
import type { Intercept } from './Intercept';

/** The stages of the script in docs/PLAN.md (M6.4), in order. Briefing and debrief are screens and belong to M6.5 and M6.4c. */
export const STAGES = ['alert', 'start', 'climb', 'identify', 'signal', 'answer', 'warning', 'fallBack', 'lock', 'fire', 'hit', 'home', 'done'] as const;
export type Stage = (typeof STAGES)[number];

/** What the player did without an order. The debrief (M6.4c) judges it. */
export type Remark = 'radarEarly' | 'burstEarly' | 'burstAtTarget' | 'launchEarly';

/** What ground control says when a stage begins, and again if it is not followed. */
const ORDER: Partial<Record<Stage, string>> = {
  alert: 'g.alert', identify: 'c.identify', signal: 'c.signal', warning: 'c.warn', fallBack: 'c.back', lock: 'c.lock', fire: 'c.fire',
};
/** Given only while the target is in East German airspace: the orders to shoot, and the call that tells it where it is. */
const INSIDE: readonly Stage[] = ['signal', 'warning', 'fire'];

const REPORTS: readonly { id: ReportId; line: string; ru: string; en: string }[] = [
  { id: 'identified', line: 'p.int.identified', ru: 'Цель опознал', en: 'Report: target identified' },
  { id: 'call', line: 'p.int.call', ru: 'Вызвать цель на 121,5', en: 'Call the aircraft on 121.5' },
  { id: 'silent', line: 'p.int.silent', ru: 'Цель не отвечает', en: 'Report: no answer' },
  { id: 'burst', line: 'p.int.burst', ru: 'Очередь выполнил', en: 'Report: warning burst fired' },
];

const at = (s: Stage): number => STAGES.indexOf(s);

/**
 * The course of the night intercept: which stage it is in, what ground control orders, and what leads on.
 * Stepped after the intercept. It only reads the flight and speaks on the radio; the target never reacts to anything.
 */
export class Mission {
  stage: Stage = 'alert';
  /** How the intercept ended; null: not yet. */
  outcome: 'destroyed' | 'gone' | null = null;
  readonly remarks = new Set<Remark>();
  /** Stages left behind, for the checklist. A mission that ends early leaves all up to the way home behind. */
  readonly past = Object.fromEntries(STAGES.map((s) => [s, false])) as Record<Stage, boolean>;
  /** Parts of a stage that are done, for the checklist. */
  readonly did = { seen: false, rocked: false, called: false, burst: false };
  /** When each stage began, s after the alert. */
  readonly began: Partial<Record<Stage, number>> = { alert: 0 };
  private time = 0;
  /** The order of this stage: how often it was given, and how long ago. */
  private given = 0;
  private since = 0;
  private missed = false;
  private looked = 0;
  private quiet = 0;
  private swings: { side: number; t: number }[] = [];
  /** Bursts fired before the order for one. */
  private burstsBefore = 0;
  private missiles: number;
  private scolded = { times: 0, wait: 0 };

  constructor(private readonly sim: Simulation, private readonly intercept: Intercept, private readonly weapons: WeaponSystem, private readonly d: MissionData) {
    this.missiles = weapons.missiles;
  }

  /** The cues hold the player at the distance of the shot. The orders lead them, not the radar switch. */
  get firing(): boolean {
    return at(this.stage) >= at('fallBack') && at(this.stage) <= at('hit');
  }

  /** The cues lead the player out beside the target, so that a burst straight ahead passes it. */
  get aside(): boolean {
    return this.stage === 'warning';
  }

  step(dt: number, radio: RadioLink): void {
    const { sim, intercept: i, weapons: w } = this, a = sim.aircraft;
    if (a.crashed) return;
    this.time += dt;
    this.watchWeapons();
    if (at(this.stage) < at('home')) {
      if (i.destroyed) this.destroyed(radio);
      else if (i.phase === 'over') { this.outcome = 'gone'; this.go('home'); } // Intercept has said so
    }
    this.lead(dt, radio);
    this.order(dt, radio);
    this.scold(dt, radio, w.radar.transmitting);
  }

  private lead(dt: number, radio: RadioLink): void {
    const { sim, intercept: i, weapons: w, d } = this, a = sim.aircraft, distance = this.distance;
    switch (this.stage) {
      case 'alert':
        if (this.given || sim.startKind !== 'cold') this.go('start');
        return;
      case 'start':
        if (i.phase !== 'waiting') this.go('climb');
        return;
      case 'climb':
        if (i.phase === 'guiding' && distance < d.contact_m && this.behind) this.go('identify');
        return;
      case 'identify':
        this.looked = distance < d.identify.within_m ? this.looked + dt : 0;
        if (this.looked >= d.identify.look_s) this.did.seen = true;
        return;
      case 'signal':
        if (!this.given) return;
        this.watchWings(a.bank() / DEG, distance);
        if (!this.did.rocked || !this.did.called || !radio.gc.channel.idle) return;
        if ((this.quiet += dt) >= d.signal.silence_s) this.go('answer');
        return;
      case 'warning': {
        const { bursts, firing } = w.cannon;
        if (!this.given) this.burstsBefore = bursts.length;
        else if (!firing && bursts.slice(this.burstsBefore).some((b) => !b.atTarget)) this.did.burst = true;
        return;
      }
      case 'fallBack':
        if (this.given && distance > d.fallBack_m) this.go('lock');
        return;
      case 'lock':
        if (!this.given || w.radar.state !== 'lock') return;
        if (radio.powered) radio.gc.channel.say({ id: 'p.int.lock' });
        this.go('fire');
        return;
      case 'hit':
        // The time to impact has run down without a hit. Without another missile it stays here until the target has left.
        if (w.impact === null && w.missiles > 0) { this.missed = true; this.go('fire'); }
        return;
      case 'home':
        if (sim.onStand && a.engines.every((e) => e.state !== 'running')) this.go('done');
    }
  }

  private get distance(): number {
    return this.sim.aircraft.position.distanceTo(this.intercept.intruder.position);
  }

  private get behind(): boolean {
    const t = this.intercept.intruder;
    return this.sim.aircraft.position.clone().sub(t.position).dot(t.velocity) < 0;
  }

  private go(stage: Stage): void {
    const n = at(stage);
    for (const s of STAGES) if (at(s) < n) this.past[s] = true;
    if (n > at('identify')) this.did.seen = true;
    if (n > at('signal')) this.did.rocked = this.did.called = true;
    if (n > at('warning')) this.did.burst = true;
    this.stage = stage;
    this.began[stage] ??= this.time;
    this.given = this.since = 0;
  }

  private destroyed(radio: RadioLink): void {
    this.outcome = 'destroyed';
    const ordered = this.stage === 'hit';
    this.go('home');
    // Without an order there is nothing to praise; what is said then belongs to M6.4c.
    if (radio.powered) radio.gc.channel.say({ id: 'p.int.destroyed', pause: 2 }, ...(ordered ? [{ id: 'c.home', pause: 1 }] : []));
  }

  /** Launches and bursts, with and without an order. */
  private watchWeapons(): void {
    const { weapons: w, remarks: r } = this;
    if (w.missiles < this.missiles) {
      this.missiles = w.missiles;
      if (this.stage === 'fire' && this.given) this.go('hit');
      else if (this.stage !== 'hit' && !this.past.fire) r.add('launchEarly');
    }
    if (w.cannon.firing && !this.past.warning && !(this.stage === 'warning' && this.given)) r.add('burstEarly');
    if (w.cannon.bursts.some((b) => b.atTarget)) r.add('burstAtTarget');
  }

  /** Rocking the wings: far enough to one side, then to the other, and so on, quickly enough. */
  private watchWings(bank_deg: number, distance: number): void {
    const { signal: S } = this.d, side = Math.abs(bank_deg) < S.bank_deg ? 0 : Math.sign(bank_deg);
    if (!side || distance > S.within_m || this.swings.at(-1)?.side === side) return;
    this.swings.push({ side, t: this.time });
    this.swings = this.swings.slice(-S.swings);
    if (this.swings.length === S.swings && this.time - this.swings[0]!.t <= S.swings_s) this.did.rocked = true;
  }

  /** Gives the order of this stage once the radio is free, and again if it is not followed. */
  private order(dt: number, radio: RadioLink): void {
    const id = this.missed && this.stage === 'fire' ? 'c.again' : ORDER[this.stage], { times, after_s } = this.d.repeat;
    if (!id || !this.free(radio, this.stage === 'alert') || (this.stage === 'alert' && this.sim.startKind !== 'cold')) return;
    if (INSIDE.includes(this.stage) && !this.intercept.inside) return;
    if (this.given) {
      this.since += dt;
      if (this.given > times || this.since < (after_s[this.stage] ?? Infinity) || this.obeyed) return;
    }
    this.given++;
    this.since = 0;
    radio.gc.channel.say({ id, pause: 0.7 });
  }

  /** The order was followed, only the report or the silence after it is still missing. */
  private get obeyed(): boolean {
    const { did } = this;
    return this.stage === 'signal' && did.rocked && did.called;
  }

  /** The radar may be on the air only after the order for it. */
  private scold(dt: number, radio: RadioLink, transmitting: boolean): void {
    const s = this.scolded, { times, radarOff_s } = this.d.repeat;
    if (!transmitting || at(this.stage) < at('climb') || at(this.stage) >= at('lock')) return;
    this.remarks.add('radarEarly');
    if ((s.wait -= dt) > 0 || s.times >= times || !this.free(radio)) return;
    s.wait = radarOff_s;
    s.times++;
    radio.gc.channel.say({ id: 'c.radarOff' });
  }

  /** Nobody speaks and the line works. The line at the stand needs no power. */
  private free(radio: RadioLink, atStand = false): boolean {
    return (atStand || radio.powered) && radio.gc.channel.idle && !radio.gc.talkDown.active;
  }

  /** The report that is due now. */
  get due(): ReportId | null {
    if (this.stage === 'answer') return 'silent';
    if (!this.given) return null;
    if (this.stage === 'identify' && this.did.seen) return 'identified';
    if (this.stage === 'signal' && !this.did.called) return 'call';
    return this.stage === 'warning' && this.did.burst ? 'burst' : null;
  }

  /** The player's reports on the radio menu, from the contact to the warning burst. */
  menu(powered: boolean): MenuItem[] {
    if (this.sim.aircraft.crashed || at(this.stage) < at('identify') || at(this.stage) > at('warning')) return [];
    return REPORTS.map(({ id, ru, en }) => ({ id, group: 'command', ru, en, enabled: powered && this.due === id }));
  }

  /** The player reports. False: this is not the moment for it. */
  report(id: ReportId, radio: RadioLink): boolean {
    if (this.due !== id || !radio.powered) return false;
    radio.gc.channel.say({ id: REPORTS.find((r) => r.id === id)!.line });
    if (id === 'call') this.did.called = true;
    else this.go(id === 'identified' ? 'signal' : id === 'silent' ? 'warning' : 'fallBack');
    return true;
  }
}
