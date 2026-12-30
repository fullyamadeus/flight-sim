import raw from '../../data/procedures/mig29a-checklist.json';
import night from '../../data/procedures/mig29a-night.json';
import type { TowerRequest, ReportId } from '../radio/GroundControl';
import intercept from '../../data/procedures/mig29a-intercept.json';
import type { Bilingual } from '../data/cockpit';

export type Condition = [string, string, unknown];

export type StepAction =
  | { set: [string, number | string] }
  | { press: string }
  | { hold: [string, number] }
  | { crew: 'powerOn' | 'powerOff' | 'chocksIn' | 'chocksOut' }
  | { tower: TowerRequest | ReportId }
  | { wait: number }
  | { lever: [number, number] }
  | { brake: number }
  | { trim: 'neutral' };

export interface StepDef extends Bilingual {
  id: string;
  phase: string;
  ref: string;
  control: string | null;
  do: StepAction[];
  done: Condition[];
  timeout?: number;
}

export interface ChecklistData {
  phases: ({ id: string } & Bilingual)[];
  steps: StepDef[];
}

export const CHECKLIST = raw as unknown as ChecklistData;

/** The same list with the steps for the lights, for dusk and night. */
export const NIGHT_CHECKLIST: ChecklistData = (() => {
  const steps = [...CHECKLIST.steps];
  for (const { after, ...step } of night.steps as unknown as (StepDef & { after: string })[]) {
    const i = steps.findIndex((s) => s.id === after);
    if (i < 0) throw new Error(`night step '${step.id}': no step '${after}'`);
    steps.splice(i + 1, 0, step);
  }
  return { ...CHECKLIST, steps };
})();

/** For the mission: the night list with the phase of the intercept between take-off and landing. */
export const MISSION_CHECKLIST: ChecklistData = (() => {
  const { phases, steps } = NIGHT_CHECKLIST, { phase, steps: own } = intercept as unknown as { phase: ChecklistData['phases'][number]; steps: StepDef[] };
  const p = phases.findIndex((x) => x.id === 'landing'), s = steps.findIndex((x) => x.phase === 'landing');
  return { phases: [...phases.slice(0, p), phase, ...phases.slice(p)], steps: [...steps.slice(0, s), ...own, ...steps.slice(s)] };
})();

/** Switch positions at dusk and night, by kind of start. A cold start has none: everything is off. */
export const NIGHT_SWITCHES: Partial<Record<string, Record<string, number>>> = night.starts;

/** What checklist paths are read from. */
export interface ProbeRoot {
  sw: Record<string, number>;
  sys: { events: ReadonlyMap<string, number> } & object;
  ac: object;
  sim: object;
  /** Ground control: what has been said (`gc.did`). */
  gc: object;
  /** The mission, if this flight is one. */
  mission?: object | null;
}

/** Reads a dotted path ("sys.elec.dcVolts", "ac.engines.0.rpm"); getters work. */
export function resolve(root: object, path: string): unknown {
  let v: unknown = root;
  for (const k of path.split('.')) {
    if (v === null || v === undefined) return undefined;
    v = (v as Record<string, unknown>)[k];
  }
  return v;
}

/** A value in an action: a number, or "$path" / "$-path" read from the simulation. */
export function actionValue(root: object, v: number | string): number {
  if (typeof v === 'number') return v;
  const neg = v.startsWith('$-');
  const x = Number(resolve(root, v.slice(neg ? 2 : 1)));
  return neg ? -x : x;
}

export function holds(root: ProbeRoot, c: Condition): boolean {
  const [a, op, b] = c;
  if (a === 'event') return root.sys.events.has(op);
  const v = resolve(root, a);
  switch (op) {
    case '==':
      return v === b;
    case '!=':
      return v !== b;
    case '>=':
      return (v as number) >= (b as number);
    case '<=':
      return (v as number) <= (b as number);
    case '>':
      return (v as number) > (b as number);
    case '<':
      return (v as number) < (b as number);
    case 'abs<':
      return Math.abs(v as number) < (b as number);
    default:
      throw new Error(`unknown operator '${op}'`);
  }
}

/**
 * Kneeboard progress: the first step whose conditions do not all hold is
 * the current one. A step that is done stays done (the list moves on), so a
 * later change, such as switching ground power off, does not undo it.
 * The player may skip the current step.
 */
export class Checklist {
  index = 0;
  state: ('todo' | 'done' | 'skipped')[];

  constructor(public data: ChecklistData = CHECKLIST) {
    this.state = data.steps.map(() => 'todo');
  }

  /** Starts again, with another list if given. */
  reset(data: ChecklistData = this.data): void {
    this.data = data;
    this.index = 0;
    this.state = data.steps.map(() => 'todo');
  }

  get current(): StepDef | null {
    return this.data.steps[this.index] ?? null;
  }

  stepDone(root: ProbeRoot, i: number): boolean {
    return this.data.steps[i].done.every((c) => holds(root, c));
  }

  update(root: ProbeRoot): void {
    while (this.index < this.data.steps.length && this.stepDone(root, this.index)) {
      this.state[this.index] = 'done';
      this.index++;
    }
  }

  skip(): void {
    if (this.index >= this.data.steps.length) return;
    this.state[this.index] = 'skipped';
    this.index++;
  }

  /** Jumps to a step by id (steps before it are marked skipped if not done). */
  jumpToStep(id: string): void {
    const i = this.data.steps.findIndex((s) => s.id === id);
    if (i < 0) return;
    this.jumpTo(this.data.steps[i].phase);
    for (let k = this.index; k < i; k++) this.state[k] = 'skipped';
    this.index = i;
  }

  /** Jumps to the first step of a phase (steps before it are marked skipped if not done). */
  jumpTo(phase: string): void {
    const i = this.data.steps.findIndex((s) => s.phase === phase);
    if (i < 0) return;
    for (let k = 0; k < this.data.steps.length; k++) {
      if (k < i && this.state[k] === 'todo') this.state[k] = 'skipped';
      if (k >= i) this.state[k] = 'todo';
    }
    this.index = i;
  }
}
