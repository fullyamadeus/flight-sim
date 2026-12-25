import type { Bilingual, WarningDef } from '../../data/cockpit';

/**
 * Annunciator panel (TLP) logic: a red lamp that comes on flashes, with the
 * MASTER CAUTION lamp, until MASTER CAUTION is pressed; it then stays
 * steady until its condition clears (DCS manual, TLP).
 */
export class Annunciators {
  readonly active = new Set<string>();
  readonly unacked = new Set<string>();

  constructor(private readonly red: ReadonlySet<string>) {}

  reset(): void {
    this.active.clear();
    this.unacked.clear();
  }

  get masterCaution(): boolean {
    return this.unacked.size > 0;
  }

  /** Returns the conditions that became active this step. */
  update(cond: ReadonlyMap<string, boolean>, powered: boolean, acknowledge: boolean): string[] {
    const risen: string[] = [];
    for (const [id, on] of cond) {
      const now = on && powered;
      if (now && !this.active.has(id)) {
        this.active.add(id);
        risen.push(id);
        if (this.red.has(id)) this.unacked.add(id);
      } else if (!now && this.active.has(id)) {
        this.active.delete(id);
        this.unacked.delete(id);
      }
    }
    if (acknowledge) this.unacked.clear();
    return risen;
  }

  /** Lamp drive: lit, and flashing if unacknowledged. */
  lamp(id: string): { on: boolean; flash: boolean } {
    return { on: this.active.has(id), flash: this.unacked.has(id) };
  }
}

/**
 * AEKRAN: text messages with a queue and a memory.
 *
 * - standby: powered, not tested. AEKRAN CALL (with BAT and NAVIGATION on)
 *   runs the 15 s self-test: SELFTEST, then AEKRAN READY.
 * - GND START switches it to monitoring if the self-test passed, or to
 *   failed if it was never run (DCS: "If self-test is not performed before
 *   starting the engine, AEKRAN will fail").
 * - monitoring: a warning that comes on (after having been off since
 *   monitoring began) or a one-shot event is queued by priority; CALL moves
 *   the shown message to memory; with the queue empty, CALL shows memory.
 */
export type AekranState = 'off' | 'standby' | 'testing' | 'ready' | 'monitoring' | 'failed';

export class Aekran {
  state: AekranState = 'off';
  /** State to return to when power comes back. */
  private base: 'standby' | 'ready' | 'monitoring' | 'failed' = 'standby';
  timer = 0;
  readonly queue: string[] = [];
  readonly memory: string[] = [];
  private memIndex = -1;
  private readonly armed = new Set<string>();
  /** Messages added this step (for the voice system). */
  readonly added: string[] = [];

  constructor(
    private readonly defs: ReadonlyMap<string, WarningDef>,
    private readonly testTime: number,
    private readonly text: Record<'selfTest' | 'ready', Bilingual>,
  ) {}

  setCold(): void {
    this.state = 'off';
    this.base = 'standby';
    this.reset();
  }

  setReady(): void {
    this.state = 'monitoring';
    this.base = 'monitoring';
    this.reset();
  }

  private reset(): void {
    this.timer = 0;
    this.queue.length = 0;
    this.memory.length = 0;
    this.memIndex = -1;
    this.armed.clear();
  }

  get failLamp(): boolean {
    return this.state === 'failed';
  }

  get queueLamp(): boolean {
    return this.state === 'monitoring' && this.queue.length > 1;
  }

  get memoryLamp(): boolean {
    return this.state === 'monitoring' && this.queue.length === 0 && this.memory.length > 0;
  }

  /** Text on the display, or null if blank. */
  display(): Bilingual | null {
    switch (this.state) {
      case 'testing':
        return this.text.selfTest;
      case 'ready':
        return this.text.ready;
      case 'monitoring': {
        const id = this.queue[0] ?? (this.memIndex >= 0 ? this.memory[this.memIndex] : undefined);
        return id ? (this.defs.get(id)?.aekran ?? null) : null;
      }
      default:
        return null;
    }
  }

  step(
    dt: number,
    x: { powered: boolean; testAllowed: boolean; call: boolean; gndStart: boolean; active: ReadonlySet<string>; events: readonly string[] },
  ): void {
    this.added.length = 0;
    if (!x.powered) {
      if (this.state !== 'off') this.base = this.state === 'testing' ? 'standby' : (this.state as typeof this.base);
      this.state = 'off';
      return;
    }
    if (this.state === 'off') this.state = this.base;

    if (x.gndStart && this.state !== 'monitoring' && this.state !== 'failed') {
      this.state = this.base = this.state === 'ready' ? 'monitoring' : 'failed';
      for (const id of x.active) this.armed.delete(id);
      for (const id of this.defs.keys()) if (!x.active.has(id)) this.armed.add(id);
    }

    switch (this.state) {
      case 'standby':
        if (x.call && x.testAllowed) {
          this.state = 'testing';
          this.timer = 0;
        }
        break;
      case 'testing':
        this.timer += dt;
        if (this.timer >= this.testTime) this.state = this.base = 'ready';
        break;
      case 'monitoring':
        for (const id of this.defs.keys()) {
          if (!this.defs.get(id)!.aekran) continue;
          if (x.active.has(id)) {
            if (this.armed.has(id)) {
              this.armed.delete(id);
              this.push(id);
            }
          } else this.armed.add(id);
        }
        for (const e of x.events) if (this.defs.get(e)?.aekran) this.push(e);
        if (x.call) {
          if (this.queue.length > 0) {
            this.memory.push(this.queue.shift()!);
            this.memIndex = -1;
          } else if (this.memory.length > 0) this.memIndex = (this.memIndex + 1) % this.memory.length;
        }
        break;
    }
  }

  private push(id: string): void {
    if (this.queue.includes(id)) return;
    const pr = (k: string): number => this.defs.get(k)?.priority ?? 1;
    this.queue.push(id);
    this.queue.sort((a, b) => pr(b) - pr(a));
    this.memIndex = -1;
    this.added.push(id);
  }
}

/**
 * Voice information and warning system (VIWAS / RI). Powered with the DC
 * bus. Phrases play one at a time by priority; a more urgent one interrupts.
 * Urgent warnings (priority ≥ 9) repeat while active. Output is text with a
 * tone in M3; recorded voice comes with the M5 voice pipeline.
 */
export interface Phrase {
  id: string;
  text: Bilingual;
  priority: number;
}

export const PHRASE_TIME = 2.2; // s per phrase (ESTIMATED)
const REPEAT_TIME = 6; // s between repeats of an urgent warning (ESTIMATED)

export class VoiceWarning {
  current: Phrase | null = null;
  private left = 0;
  private readonly queue: Phrase[] = [];
  last: Phrase | null = null;
  private readonly repeat = new Map<string, number>();
  /** Incremented each time a phrase starts (for the sound). */
  serial = 0;

  reset(): void {
    this.current = null;
    this.queue.length = 0;
    this.last = null;
    this.repeat.clear();
  }

  say(p: Phrase): void {
    if (this.current?.id === p.id || this.queue.some((q) => q.id === p.id)) return;
    if (this.current && p.priority > this.current.priority) {
      this.queue.unshift(this.current);
      this.start(p);
      return;
    }
    this.queue.push(p);
    this.queue.sort((a, b) => b.priority - a.priority);
  }

  private start(p: Phrase): void {
    this.current = p;
    this.left = PHRASE_TIME;
    this.last = p;
    this.serial++;
  }

  step(dt: number, powered: boolean, urgentActive: readonly Phrase[]): void {
    if (!powered) {
      this.reset();
      return;
    }
    for (const p of urgentActive) {
      const t = (this.repeat.get(p.id) ?? 0) - dt;
      if (t <= 0) {
        this.say(p);
        this.repeat.set(p.id, REPEAT_TIME);
      } else this.repeat.set(p.id, t);
    }
    for (const id of [...this.repeat.keys()]) if (!urgentActive.some((p) => p.id === id)) this.repeat.delete(id);
    if (this.current) {
      this.left -= dt;
      if (this.left <= 0) this.current = null;
    }
    if (!this.current && this.queue.length > 0) this.start(this.queue.shift()!);
  }
}
