/** What the damaged target leaves behind it: smoke of the dead engine, and after a hit flash, fire, smoke and the splash. */
import { Quaternion, Vector3 } from 'three';
import type { SmokeQuality } from '../Graphics';
import type { Intruder } from '../intercept/Intruder';
import type { PoseSnapshot } from '../sim/Simulation';
import { Random } from '../core/random';
import { Smoke } from './Smoke';

/** Model frame, m: nozzle of the dead right engine; where it burns after the hit. */
const DEAD_NOZZLE = new Vector3(4.205, -0.372, 13), FIRES = [new Vector3(4.2, 0, 5), new Vector3(1.5, 0.3, 9), new Vector3(4.2, -0.2, 12)];
/** The part of all puffs that the trail may use at once; the rest is for the bursts. */
const TRAIL_SHARE = 0.75;
/** Looks, ESTIMATED. */
const THIN = { size: 0.5, growth: 1, life_s: 11, opacity: 0.42 }, THICK = { size: 3.5, growth: 5.5, life_s: 38, opacity: 0.9, heat_s: 0.7 };
const FIRE = { size: 6.5, growth: 0, life_s: 1, opacity: 1, heat_s: 1 };
const FLASH = { size: 90, growth: 0, life_s: 0.45, opacity: 1, heat_s: 0.6 };
const CLOUD = { size: 9, growth: 11, life_s: 16, opacity: 0.9, heat_s: 2.2 };
/** Part of the light that the smoke gives back: of the dead engine, and of burning fuel. */
const ALBEDO = { thin: 0.3, thick: 0.1 };

export class TargetSmoke {
  readonly smoke: Smoke;
  private of: Intruder | null = null;
  /** End of the trail so far: when and where. */
  private last = 0;
  private readonly end = new Vector3();
  private burning = false;
  private fallen = false;
  private readonly at = new Vector3();
  private readonly along = new Vector3();
  private readonly mid = new Vector3();
  private readonly move = new Vector3();

  constructor(private readonly q: SmokeQuality) {
    this.smoke = new Smoke(q, FIRES.length);
  }

  /** `time`: of the drawn moment, on the clock of the target. */
  update(t: Intruder, pose: PoseSnapshot, time: number): void {
    const { smoke, q } = this;
    // Another flight, or one that cannot follow from what was drawn last.
    if (t !== this.of || time < smoke.time - 0.05 || time > smoke.time + 5) this.begin(t, pose, time);
    smoke.time = time;
    if (t.struck !== null && !this.burning && time >= t.struck) {
      this.burning = true;
      this.burst(pose.position, t.velocity, q.burst, 45, 1);
    }
    if (t.down !== null) {
      if (!this.fallen) {
        this.fallen = true;
        FIRES.forEach((_, i) => smoke.put(i, { at: pose.position, ...FIRE, opacity: 0 }, time, 0));
        this.burst(pose.position, this.move.set(0, 25, 0), q.burst, 22, 1.6);
      }
      return;
    }
    const kind = this.burning ? THICK : THIN, every = kind.life_s / (q.puffs * TRAIL_SHARE);
    const now = this.nozzle(this.burning ? FIRES[1]! : DEAD_NOZZLE, pose.position, pose.orientation, this.at);
    while (time - this.last >= every) this.lay(kind, every, now, time);
    if (this.burning) FIRES.forEach((f, i) => {
      // It flickers: size and pattern change several times a second.
      const beat = Math.floor(time * 14 + i * 0.37), k = new Random(beat * 7 + i);
      this.nozzle(f, pose.position, pose.orientation, this.mid);
      smoke.put(i, { at: this.mid, along: this.along.copy(t.velocity).multiplyScalar(-0.02 - 0.02 * k.next()), ...FIRE, size: FIRE.size * k.between(0.8, 1.25) }, time - 0.05, k.next());
    });
  }

  /** One more piece of the trail, from its end towards the target. */
  private lay(kind: typeof THIN, every: number, now: Vector3, time: number): void {
    const k = every / (time - this.last), { along, mid, end } = this;
    along.copy(now).sub(end).multiplyScalar(k);
    mid.copy(end).addScaledVector(along, 0.5);
    end.add(along);
    this.last += every;
    this.smoke.add({ at: mid, along: along.multiplyScalar(0.5), ...kind }, this.last - every / 2);
  }

  private nozzle(p: Vector3, position: Vector3, orientation: Quaternion, out: Vector3): Vector3 {
    return out.copy(p).applyQuaternion(orientation).add(position);
  }

  private begin(t: Intruder, pose: PoseSnapshot, time: number): void {
    const { smoke } = this;
    this.of = t;
    smoke.reset(pose.position);
    smoke.time = time;
    // Seen for the first time after the hit or the fall: those moments are over.
    this.burning = t.struck !== null && time > t.struck + 1;
    this.fallen = t.down !== null;
    this.last = time;
    this.nozzle(DEAD_NOZZLE, pose.position, pose.orientation, this.end);
    if (t.struck !== null) return;
    // It has smoked before the player came: the trail is there from the first moment.
    const back = Math.min(THIN.life_s, time);
    const now = this.end.clone();
    this.last -= back;
    this.end.addScaledVector(t.velocity, -back);
    const every = THIN.life_s / (this.q.puffs * TRAIL_SHARE);
    while (time - this.last >= every) this.lay(THIN, every, now, time);
  }

  /** Flash and ball of fire. `carry`: speed that it takes along. */
  private burst(at: Vector3, carry: Vector3, n: number, speed: number, scale: number): void {
    const { smoke, move } = this, r = new Random(n), v = carry.clone();
    smoke.add({ at, velocity: v, ...FLASH, size: FLASH.size * scale });
    for (let i = 0; i < n; i++) {
      const up = r.between(-1, 1), a = r.between(0, 2 * Math.PI), flat = Math.sqrt(1 - up * up), s = speed * r.between(0.3, 1);
      move.set(Math.cos(a) * flat, up, Math.sin(a) * flat).multiplyScalar(s).add(v);
      smoke.add({ at, velocity: move, ...CLOUD, size: CLOUD.size * scale * r.between(0.7, 1.3), life_s: CLOUD.life_s * r.between(0.6, 1), heat_s: CLOUD.heat_s * r.between(0.5, 1.2) });
    }
  }

  get albedo(): number { return this.burning ? ALBEDO.thick : ALBEDO.thin; }
}
