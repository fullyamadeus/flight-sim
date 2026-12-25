import type { ControlDef } from '../data/cockpit';
import type { Switches } from '../sim/sys/Switches';

/** Held-knob repeat (ESTIMATED: chosen for feel). */
const REPEAT_DELAY = 0.35; // s before a held click starts repeating
const REPEAT_SLOW = 10; // steps/s at first, for fine setting
const REPEAT_FAST = 60; // steps/s at most
const REPEAT_RAMP = 2; // s from slow to fast
const FULL_RANGE_TIME = 6; // s; the fast rate never sweeps a knob quicker than this

/**
 * Mouse buttons on cockpit controls. Left: next position, or press (held
 * while the button is down). Right: previous position. Knobs turn one step
 * per click and repeat, faster and faster, while the button is held.
 */
export class ControlClicker {
  private button: string | null = null;
  private knob: { id: string; dir: 1 | -1; mult: number; fast: number; t: number; steps: number } | null = null;

  /** `sw` is read on every use: a restart replaces the aircraft and its switches. */
  constructor(private readonly sw: () => Switches) {}

  press(d: ControlDef, dir: 1 | -1, mult = 1): void {
    this.release();
    const sw = this.sw();
    switch (d.kind) {
      case 'button':
      case 'lampButton':
        if (dir < 0) return;
        sw.press(d.id);
        this.button = d.id;
        break;
      case 'frame':
        if (dir > 0) sw.tap(d.id);
        break;
      case 'knob': {
        sw.step(d.id, dir, mult);
        const [lo, hi, step] = d.range ?? [0, 1, 1];
        const fast = Math.min(REPEAT_FAST, (hi - lo) / step / FULL_RANGE_TIME);
        this.knob = { id: d.id, dir, mult, fast, t: 0, steps: 0 };
        break;
      }
      default:
        sw.step(d.id, dir);
    }
  }

  /** Mouse button up, cursor released, menu opened. */
  release(): void {
    if (this.button) this.sw().release(this.button);
    this.button = null;
    this.knob = null;
  }

  /** Once per rendered frame, dt in s. */
  update(dt: number): void {
    const k = this.knob;
    if (!k) return;
    const before = Math.max(0, k.t - REPEAT_DELAY);
    k.t += dt;
    const t = k.t - REPEAT_DELAY;
    if (t <= 0) return;
    const slow = Math.min(REPEAT_SLOW, k.fast);
    k.steps += (slow + (k.fast - slow) * Math.min(1, t / REPEAT_RAMP)) * (t - before);
    const n = Math.floor(k.steps);
    if (n < 1) return;
    k.steps -= n;
    this.sw().step(k.id, k.dir, n * k.mult);
  }
}
