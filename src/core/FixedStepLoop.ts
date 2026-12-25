/**
 * Fixed-step simulation clock, decoupled from rendering.
 *
 * Each rendered frame calls advance() with the real elapsed time. The loop runs
 * as many fixed steps as fit, carries the remainder, and returns the
 * interpolation factor alpha in [0, 1) between the previous and current state.
 */
export interface AdvanceResult {
  steps: number;
  alpha: number;
  /** True when the step cap was hit and simulated time was dropped. */
  dropped: boolean;
}

export class FixedStepLoop {
  private accumulator = 0;
  private simTime = 0;

  constructor(
    readonly dt: number,
    private readonly step: (dt: number, simTime: number) => void,
    readonly maxStepsPerFrame = 10,
  ) {
    if (!(dt > 0)) throw new Error('dt must be positive');
    if (maxStepsPerFrame < 1) throw new Error('maxStepsPerFrame must be >= 1');
  }

  get time(): number {
    return this.simTime;
  }

  advance(frameSeconds: number): AdvanceResult {
    // Ignore negative/NaN deltas (tab switches, clock glitches).
    if (!(frameSeconds > 0)) return { steps: 0, alpha: this.accumulator / this.dt, dropped: false };

    this.accumulator += frameSeconds;
    let steps = 0;
    while (this.accumulator >= this.dt && steps < this.maxStepsPerFrame) {
      this.simTime += this.dt;
      this.step(this.dt, this.simTime);
      this.accumulator -= this.dt;
      steps++;
    }

    let dropped = false;
    if (this.accumulator >= this.dt) {
      // Spiral-of-death guard: keep only the fractional remainder.
      this.accumulator %= this.dt;
      dropped = true;
    }
    return { steps, alpha: this.accumulator / this.dt, dropped };
  }

  reset(): void {
    this.accumulator = 0;
    this.simTime = 0;
  }
}
