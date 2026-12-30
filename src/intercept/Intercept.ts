import type { Vector3 } from 'three';
import { INTERCEPT } from '../data/intercept';
import type { RadioLink } from '../radio/RadioLink';
import { atmosphere } from '../sim/atmosphere';
import type { Simulation } from '../sim/Simulation';
import { DEG, KMH } from '../sim/units';
import { Guidance, type Cues, type OwnTrack } from './Guidance';
import { Intruder, type Approach } from './Intruder';

/** full: from the ground, the target sets out at the take-off. near: already in the air behind it. */
export type InterceptStart = 'full' | 'near';

const { guidance: G, nearStart: NEAR } = INTERCEPT;
const wrap180 = (d: number): number => ((((d + 180) % 360) + 360) % 360) - 180;
/** Seconds between two looks at the map, and how long the target must be outside before it counts. */
const LOOK_S = 0.5, GONE_S = 3;

/** Turning by so much the way he was told, the pilot follows. */
const FOLLOWS_DEG = 10;

/** One cue that the pilot may be ignoring: how far off he is, and since when that has not got better. */
class Neglect {
  private best = Infinity;
  private since = 0;
  /** `off`: 1 = the limit. True once it has been above it for too long. */
  step(dt: number, off: number): boolean {
    if (off < 1) { this.forget(); return false; }
    if (off < this.best - 0.15) { this.best = off; this.since = 0; }
    this.since += dt;
    return this.since > G.remind.after_s;
  }
  forget(): void { this.best = Infinity; this.since = 0; }
}

/**
 * The target and the command post of one flight. Stepped after the simulation, which it only reads; the Sandbox has none.
 * The command post takes over by voice after take-off and is silent from then on, unless its cues are ignored.
 */
export class Intercept {
  readonly intruder: Intruder;
  readonly guidance = new Guidance();
  /** waiting: not in the air yet. handover: the tower still has him. guiding. over: the target has left East German airspace, or was destroyed. */
  phase: 'waiting' | 'handover' | 'guiding' | 'over' = 'waiting';
  /** The target has been in East German airspace. */
  entered = false;
  /** The target is there now. */
  inside = false;
  /** The target was hit. */
  destroyed = false;
  /** The sound of the hit reaches the player in this step: how far away it was, m. */
  heard: number | null = null;
  /** The sound of the hit on its way: where it began, and how far it has come. */
  private blast: { at: Vector3; reach: number } | null = null;
  private airborne = 0;
  private look = 0;
  private outside = 0;
  private sinceVoice = Infinity;
  private ordered = 0;
  /** How far he has turned the way he was told, degrees, and the heading before. */
  private turned = 0;
  private nose = 0;
  private readonly neglect = { heading: new Neglect(), altitude: new Neglect(), speed: new Neglect() };

  constructor(private readonly sim: Simulation, start: InterceptStart, private readonly seed: number, private readonly approach: Approach | null = null) {
    this.intruder = new Intruder(seed, approach);
    if (start === 'near') this.beginNear();
  }

  private beginNear(): void {
    const { intruder: t, sim } = this;
    for (let i = 0; i < NEAR.targetTime_s * 120; i++) t.step(1 / 120);
    this.entered = true;
    const s = Math.sin(t.heading), c = Math.cos(t.heading), p = t.position.clone();
    p.x += -s * NEAR.behind_m + c * NEAR.right_m;
    p.z += c * NEAR.behind_m + s * NEAR.right_m;
    p.y -= G.below_m;
    sim.place(p, t.heading, NEAR.mach * atmosphere(p.y).speedOfSound);
  }

  /** What the HUD shows; null without a working link, during a talk-down, and before and after the guidance. */
  cues(radio: RadioLink): Cues | null {
    return this.phase === 'guiding' && radio.powered && !radio.gc.talkDown.active ? this.guidance.cues : null;
  }

  /** A missile has hit the target. That ends the guidance; the target falls. */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.phase = 'over';
    this.guidance.reset();
    this.intruder.hit();
    this.blast = { at: this.intruder.position.clone(), reach: 0 };
  }

  /** The mission has failed: the cues end. The target flies on. */
  breakOff(): void {
    this.phase = 'over';
    this.guidance.reset();
  }

  /** When the target leaves, or would have left, East German airspace for good, on its own clock. Flies the route once more, in big steps. */
  leavesAt(): number {
    const t = new Intruder(this.seed, this.approach), { airspace } = this.sim.map;
    for (let entered = false, out = 0; t.time < 7200; ) {
      t.step(0.25);
      if (airspace.at(t.position.x, t.position.z)?.id === 'GDR') { entered = true; out = 0; }
      else if (entered && (out += 0.25) >= GONE_S) return t.time - GONE_S;
    }
    return Infinity;
  }

  private own(): OwnTrack {
    const a = this.sim.aircraft;
    return { x: a.position.x, z: a.position.z, altitude: a.position.y, vx: a.velocity.x, vz: a.velocity.z, tas: a.tas, heading_deg: a.heading() / DEG };
  }

  step(dt: number, radio: RadioLink): void {
    const { sim, intruder: t } = this, a = sim.aircraft, { channel, talkDown } = radio.gc;
    this.heard = null;
    if (a.crashed) return;
    if (this.phase === 'waiting') {
      if (a.weightOnWheels || a.heightAboveGround < 5) return;
      this.phase = 'handover';
    }
    t.step(dt, sim.groundHeight);
    this.listen(dt);
    this.airborne += dt;
    this.watch(dt, radio);
    if (this.phase === 'handover' && this.airborne > G.takeOver_s && radio.powered && channel.idle && !talkDown.active) {
      this.phase = 'guiding';
      channel.say({ id: 'c.takeover' }, { id: 'p.par.rb', pause: 0.4 });
    }
    if (this.phase !== 'guiding') return;
    const own = this.own();
    const cues = this.guidance.step(dt, own, { x: t.position.x, z: t.position.z, altitude: t.position.y, vx: t.velocity.x, vz: t.velocity.z });
    if (radio.powered && !talkDown.active) this.remind(dt, own, cues, radio);
  }

  /** Light arrives at once, sound later. */
  private listen(dt: number): void {
    const { blast: b, sim } = this;
    if (!b) return;
    b.reach += atmosphere(b.at.y).speedOfSound * dt;
    const d = sim.aircraft.position.distanceTo(b.at);
    if (b.reach < d) return;
    this.heard = d;
    this.blast = null;
  }

  /** The target leaves: that ends the intercept. */
  private watch(dt: number, radio: RadioLink): void {
    if (this.phase === 'over' || (this.look -= dt) > 0) return;
    this.look = LOOK_S;
    const { position: p } = this.intruder;
    this.inside = this.sim.map.airspace.at(p.x, p.z)?.id === 'GDR'; // Poland is friendly as well
    if (this.inside) { this.entered = true; this.outside = 0; return; }
    if (!this.entered || (this.outside += LOOK_S) < GONE_S) return;
    this.phase = 'over';
    this.guidance.reset();
    if (radio.powered) radio.gc.channel.say({ id: 'c.gone' }, { id: 'p.par.rb', pause: 0.4 });
  }

  private remind(dt: number, own: OwnTrack, cues: Cues, radio: RadioLink): void {
    const { remind: R } = G, a = this.sim.aircraft, n = this.neglect;
    this.sinceVoice += dt;
    // Another heading is another order: he gets his time for it.
    const ordered = own.heading_deg + this.guidance.left;
    if (Math.abs(wrap180(ordered - this.ordered)) > R.heading_deg) n.heading.forget();
    this.ordered = ordered;
    // The order may move on while he turns: turning the right way is following it.
    this.turned += wrap180(own.heading_deg - this.nose) * Math.sign(this.guidance.left);
    this.nose = own.heading_deg;
    if (this.turned > FOLLOWS_DEG) { this.turned = 0; n.heading.forget(); }
    else if (this.turned < 0) this.turned = 0;
    const off = {
      // All that is left of the turn, not only the part that is shown.
      heading: (cues.turn ? Math.abs(this.guidance.left) : 0) / R.heading_deg,
      altitude: Math.abs(own.altitude - cues.altitude_m) / R.altitude_m,
      speed: Math.abs(a.ias / KMH / cues.ias_kmh - 1) / R.speedShare,
    };
    for (const k of ['heading', 'altitude', 'speed'] as const) {
      if (!n[k].step(dt, off[k]) || this.sinceVoice < R.again_s) continue;
      this.sinceVoice = 0;
      n[k].forget();
      radio.gc.channel.say({ id: `c.${k}` });
      return;
    }
  }
}
