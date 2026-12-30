import { clipsOf, phrase, type Clip, type Phrase } from './phrases';

export interface Line {
  id: string;
  /** Silence before the line, s. */
  pause?: number;
}
export interface Spoken {
  /** Rises with every line that starts, so that a repeated phrase is seen as new. */
  serial: number;
  phrase: Phrase;
  clip: Clip;
  /** All lines of this call of a talk-down, for one subtitle. */
  call?: readonly Phrase[];
}
interface Waiting extends Line { p: Phrase; call?: readonly Phrase[]; group: number; age: number; again?: boolean }

/** Seconds between two lines that do not belong together. */
const GAP_S = 0.35;
/** Priority of a cockpit voice warning. */
const WARNING = 3;

/**
 * One line at a time. Lines of one exchange stay in order. A line of higher priority cuts the
 * current one. What a voice warning cut is said again once, if it is still true; what an urgent
 * call cut is dropped, and the rest of its exchange follows afterwards.
 * Time comes from the clip lengths, so everything works and can be tested without sound.
 */
export class RadioChannel {
  current: Spoken | null = null;
  private queue: Waiting[] = [];
  private active: Waiting | null = null;
  private left = 0;
  private wait = 0;
  private serial = 0;
  private groups = 0;
  private lastTake = new Map<string, number>();

  /** Queues an exchange: its lines follow each other without anything routine in between. */
  say(...lines: Line[]): void {
    const group = ++this.groups;
    const added = lines.map((l) => ({ ...l, p: phrase(l.id), group, age: 0 }));
    if (!added.length) return;
    if (added.every((w) => w.p.live)) for (const w of added) (w as Waiting).call = added.map((x) => x.p);
    const prio = added[0].p.prio;
    let at = this.queue.findIndex((w) => w.p.prio < prio);
    // Never split an exchange of the same or higher priority.
    while (at > 0 && at < this.queue.length && this.queue[at].group === this.queue[at - 1].group && this.queue[at - 1].p.prio >= prio) at++;
    this.queue.splice(at < 0 ? this.queue.length : at, 0, ...added);
    if (this.active && this.active.p.prio < prio) {
      const cut = this.active;
      if (cut.p.live) this.queue = this.queue.filter((w) => !w.p.live); // the rest of that call is out of date as well
      if (prio === WARNING && !cut.again && !cut.p.live) this.queue.splice(added.length, 0, { ...cut, again: true });
      this.current = null;
      this.active = null;
      this.wait = 0.1;
    }
  }

  /** True while the phrase is spoken or waits. */
  has(id: string): boolean {
    return this.active?.id === id || this.queue.some((w) => w.id === id);
  }

  get idle(): boolean {
    return !this.active && this.queue.length === 0;
  }

  /** Removes waiting lines and, if it matches, the current one. */
  drop(match: (p: Phrase) => boolean): void {
    this.queue = this.queue.filter((w) => !match(w.p));
    if (this.active && match(this.active.p)) {
      this.active = null;
      this.current = null;
      this.wait = GAP_S;
    }
  }

  reset(): void {
    this.queue = [];
    this.active = null;
    this.current = null;
    this.left = this.wait = 0;
  }

  step(dt: number): void {
    for (const w of this.queue) w.age += dt;
    if (this.active) {
      this.left -= dt;
      if (this.left > 0) return;
      const done = this.active;
      this.active = null;
      this.current = null;
      const next = this.queue[0];
      this.wait = next?.group === done.group ? 0 : GAP_S;
      for (const w of this.queue) if (w.group === done.group) w.age = 0;
    }
    this.wait -= dt;
    if (this.wait > 0) return;
    while (this.queue.length && this.queue[0].age > this.queue[0].p.maxAge_s + (this.queue[0].pause ?? 0)) this.queue.shift();
    const next = this.queue[0];
    if (!next) return;
    if (next.pause) {
      this.wait = next.pause;
      next.pause = 0;
      return;
    }
    this.queue.shift();
    const takes = clipsOf(next.p);
    const take = ((this.lastTake.get(next.id) ?? -1) + 1) % takes.length;
    this.lastTake.set(next.id, take);
    this.active = next;
    this.left = takes[take].seconds;
    this.current = { serial: ++this.serial, phrase: next.p, clip: takes[take], call: next.call };
  }
}
