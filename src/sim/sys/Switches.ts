import type { ControlDef } from '../../data/cockpit';

/**
 * Positions of every cockpit control, by id. The mouse, the keyboard and the
 * tests all move controls through this class, so they share one path.
 *
 * - `pos[id]`: position index (toggle, lever, guard, throttle latch) or value (knob)
 * - `held`: buttons held down now
 * - `pressed`: buttons pressed since the last systems step (edges)
 * - `canSet`: interlocks (gear lever on the ground, throttle idle latch, guards)
 */
export class Switches {
  readonly pos: Record<string, number> = {};
  readonly held = new Set<string>();
  readonly pressed = new Set<string>();
  readonly defs = new Map<string, ControlDef>();
  /** Interlock hook: return false to refuse a move. */
  canSet: (id: string, value: number) => boolean = () => true;
  /** Called after every accepted change or press (event log). */
  onEvent: (name: string) => void = () => {};
  /** The pilot moved a control (not: blocked, or moved by the aircraft). `back` = turned down or off. */
  onMove: (id: string, back: boolean) => void = () => {};

  /** An ALL ON frame is moving its group: one movement, not one per switch. */
  private framed = false;

  constructor(defs: readonly ControlDef[]) {
    for (const d of defs) {
      this.defs.set(d.id, d);
      this.pos[d.id] = d.cold;
    }
  }

  init(which: 'cold' | 'ready'): void {
    for (const d of this.defs.values()) this.pos[d.id] = d[which];
    this.held.clear();
    this.pressed.clear();
  }

  get(id: string): number {
    return this.pos[id] ?? 0;
  }

  on(id: string): boolean {
    return this.get(id) > 0;
  }

  def(id: string): ControlDef {
    const d = this.defs.get(id);
    if (!d) throw new Error(`unknown control '${id}'`);
    return d;
  }

  /** Number of positions of a toggle-like control. */
  count(id: string): number {
    const d = this.def(id);
    return d.positions?.length ?? 2;
  }

  /** Sets a position or value. Returns false if an interlock or guard refused it. */
  set(id: string, value: number, force = false): boolean {
    const d = this.def(id);
    let v = value;
    if (d.kind === 'knob' && d.range) {
      const [lo, hi] = d.range;
      if (d.wrap) v = ((((v - lo) % (hi - lo)) + (hi - lo)) % (hi - lo)) + lo;
      else v = Math.min(hi, Math.max(lo, v));
    } else {
      v = Math.max(0, Math.min(this.count(id) - 1, Math.round(v)));
    }
    if (v === this.pos[id]) return true;
    if (!force) {
      if (d.guard && this.get(d.guard) === 0) return false;
      if (!this.canSet(id, v)) return false;
    }
    let delta = v - this.pos[id];
    if (d.wrap && d.range) {
      const span = d.range[1] - d.range[0];
      if (Math.abs(delta) > span / 2) delta = -delta; // across the seam
    }
    this.pos[id] = v;
    // Closing a guard pushes the guarded switch back to its first position.
    if (d.kind === 'guard' && v === 0 && d.guards) this.pos[d.guards] = 0;
    this.onEvent(`${id}=${+v.toFixed(3)}`);
    if (!force && !this.framed) this.onMove(id, delta < 0);
    return true;
  }

  /**
   * One click: a two-position control flips; others move one position in
   * `dir` (+1 / −1); a knob moves one step (`mult` steps).
   */
  step(id: string, dir: 1 | -1, mult = 1): boolean {
    const d = this.def(id);
    if (d.kind === 'button' || d.kind === 'lampButton') {
      this.tap(id);
      return true;
    }
    if (d.kind === 'frame') {
      this.tap(id);
      return true;
    }
    if (d.kind === 'knob' && d.range) return this.set(id, this.get(id) + dir * d.range[2] * mult);
    const n = this.count(id);
    if (n === 2) return this.set(id, 1 - this.get(id));
    return this.set(id, this.get(id) + dir);
  }

  press(id: string): void {
    const d = this.def(id);
    const fresh = !this.held.has(id);
    let back = false;
    if (fresh) this.pressed.add(id);
    this.held.add(id);
    if (d.kind === 'frame' && d.group) {
      const allOn = d.group.every((g) => this.get(g) > 0);
      this.framed = true;
      for (const g of d.group) this.set(g, allOn ? 0 : 1);
      this.framed = false;
      back = allOn;
    }
    this.onEvent(id);
    if (fresh) this.onMove(id, back);
  }

  release(id: string): void {
    this.held.delete(id);
  }

  /** Press and release; the press edge stays until the next systems step. */
  tap(id: string): void {
    this.press(id);
    this.release(id);
  }

  isHeld(id: string): boolean {
    return this.held.has(id);
  }

  wasPressed(id: string): boolean {
    return this.pressed.has(id);
  }

  /** End of a systems step: edges are consumed. */
  endStep(): void {
    this.pressed.clear();
  }
}
