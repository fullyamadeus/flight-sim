import { Random } from '../core/random';
import { LIGHTNING } from '../data/weather';

export interface Flash {
  /** A bolt to the ground, or light inside the cloud. World position of its foot, m. */
  bolt: boolean; x: number; z: number;
  /** Chooses the shape, 0 .. 1. */
  shape: number;
  /** Times of its strokes, s on the clock of `Lightning`. */
  strokes: number[];
}
export interface Thunder { distance: number; flash: Flash }
/** Height at which the thunder begins, m. ESTIMATED. */
const SOURCE = { bolt: 200, cloud: 1500 } as const;

/**
 * When and where lightning strikes, and when its thunder arrives. Drawn and heard only: the simulation knows
 * nothing of it, and no bolt comes near the aircraft. Repeatable from its seed.
 */
export class Lightning {
  time = 0;
  flash: Flash | null = null;
  private random: Random;
  private next = 0;
  private lastStroke = -Infinity;
  private readonly waves: { flash: Flash; began: number }[] = [];

  constructor(seed: number) {
    this.random = new Random(seed);
    this.next = this.random.between(2, 9);
  }

  /** Brightness now, 0 .. 1: up at once, down smoothly. */
  get level(): number {
    let l = 0;
    for (const t of this.flash?.strokes ?? []) if (this.time >= t) l = Math.max(l, Math.exp(-(this.time - t) / LIGHTNING.decay_s));
    return l < 0.004 ? 0 : l;
  }

  /** `at`: the listener. Returns the thunder that reaches them in this step. */
  step(dt: number, at: { x: number; y: number; z: number }): Thunder[] {
    this.time += dt;
    if (this.time >= this.next) this.strike(at);
    const heard: Thunder[] = [];
    for (let i = this.waves.length - 1; i >= 0; i--) {
      const { flash, began } = this.waves[i]!;
      const distance = Math.hypot(flash.x - at.x, flash.z - at.z, at.y - (flash.bolt ? SOURCE.bolt : SOURCE.cloud));
      if ((this.time - began) * LIGHTNING.soundSpeed_mps < distance) continue;
      this.waves.splice(i, 1);
      heard.push({ distance, flash });
    }
    return heard;
  }

  private strike(at: { x: number; z: number }): void {
    const { random: r } = this, { every_s, strokes, apart_s, bolt, distance_m } = LIGHTNING;
    const isBolt = r.next() < bolt, [near, far] = isBolt ? distance_m.bolt : distance_m.cloud;
    const d = near! + (far! - near!) * r.next() ** 1.4, a = r.between(0, 2 * Math.PI);
    const count = Math.floor(r.between(strokes[0], strokes[1] + 1)), times: number[] = [];
    // Never closer together than `apart_s`, not even across two flashes: at most three in any second.
    let t = Math.max(this.time, this.lastStroke + apart_s);
    for (let i = 0; i < count; i++) { times.push(t); t += apart_s + r.between(0, 0.25); }
    this.lastStroke = times[times.length - 1]!;
    this.flash = { bolt: isBolt, x: at.x + Math.cos(a) * d, z: at.z + Math.sin(a) * d, shape: r.next(), strokes: times };
    this.waves.push({ flash: this.flash, began: times[0]! });
    this.next = this.lastStroke + r.between(every_s[0], every_s[1]);
  }
}
