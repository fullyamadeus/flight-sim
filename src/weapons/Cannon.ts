import type { CannonData } from '../data/cannon';

/**
 * The cannon, only as far as a warning burst needs it: it counts its rounds while the key is held. No sight, no
 * ballistics, no damage, and nothing of it acts on the flight.
 */
export class Cannon {
  rounds: number;
  /** A burst is on. */
  firing = false;
  /** Seconds until the next round may leave. */
  private wait = 0;

  constructor(private readonly d: CannonData) {
    this.rounds = d.rounds;
  }

  /** One fixed step. `held`: the key; `ready`: switched on, powered and off the ground. */
  step(dt: number, held: boolean, ready: boolean): void {
    this.wait = Math.max(this.wait - dt, -dt);
    this.firing = held && ready && this.rounds > 0;
    if (!this.firing || this.wait > 0) return;
    this.wait += 60 / this.d.rate_rpm;
    this.rounds--;
  }
}
