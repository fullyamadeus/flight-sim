/**
 * Runs checklist steps the way a player would: cockpit controls through the
 * switch panel (as mouse clicks do), the throttle, brakes and trim through
 * Keyboard → PilotInput, and the ground crew through their menu. It never
 * writes aircraft state directly.
 */
import { Keyboard } from '../../src/input/Keyboard';
import { PilotInput, neutralFrame } from '../../src/input/PilotInput';
import { CHECKLIST, Checklist, actionValue, holds, type ChecklistData, type ProbeRoot, type StepAction, type StepDef } from '../../src/sim/Checklist';
import { Simulation } from '../../src/sim/Simulation';
import { RadioLink } from '../../src/radio/RadioLink';
import { MIG29A } from '../../src/data/aircraft';
import { MAP } from '../../src/data/map';
import { heightAt } from '../../src/world/heightfield';

export const DT = 1 / 120;

export interface StepResult {
  id: string;
  done: boolean;
  t: number;
}

export class ProcedurePilot {
  readonly kb = new Keyboard();
  readonly input = new PilotInput(this.kb);
  readonly frame = neutralFrame();
  readonly sim: Simulation;
  readonly radio: RadioLink;
  readonly list: Checklist;
  /** Sampled every step for test assertions. */
  onStep: ((p: ProcedurePilot) => void) | null = null;

  constructor(start: 'cold' | 'apron' | 'runway' = 'cold', steps: ChecklistData = CHECKLIST) {
    this.list = new Checklist(steps);
    this.sim = new Simulation(MIG29A, MAP, heightAt, start);
    this.radio = new RadioLink(this.sim, 'clear');
  }

  get ac() {
    return this.sim.aircraft;
  }

  get sys() {
    return this.sim.aircraft.sys;
  }

  get sw() {
    return this.sim.aircraft.sys.sw;
  }

  root(): ProbeRoot {
    return { sw: this.sys.sw.pos, sys: this.sys, ac: this.ac, sim: this.sim, gc: this.radio.gc };
  }

  /** Simulates `s` seconds, or until `until` returns true. Returns true if `until` was met. */
  run(s: number, until?: () => boolean): boolean {
    const n = Math.round(s / DT);
    for (let i = 0; i < n; i++) {
      this.input.sample(DT, this.frame);
      this.sim.step(DT, this.frame);
      this.radio.step(DT);
      this.onStep?.(this);
      if (i % 12 === 0) this.list.update(this.root());
      if (until && i % 12 === 0 && until()) return true;
    }
    return until ? until() : true;
  }

  key(code: string, down: boolean): void {
    if (down) this.kb.keyDown(code);
    else this.kb.keyUp(code);
  }

  exec(a: StepAction): void {
    const sw = this.sw;
    if ('set' in a) sw.set(a.set[0], actionValue(this.root(), a.set[1]));
    else if ('press' in a) {
      sw.tap(a.press);
      this.run(DT);
    } else if ('hold' in a) {
      sw.press(a.hold[0]);
      this.run(a.hold[1]);
      sw.release(a.hold[0]);
      this.run(DT);
    } else if ('crew' in a || 'tower' in a) this.radio.request('crew' in a ? a.crew : a.tower);
    else if ('wait' in a) this.run(a.wait);
    else if ('lever' in a) {
      const [target, hold] = a.lever;
      const t = this.ac.throttle;
      const code = t.dry < target ? 'KeyR' : 'KeyF';
      this.key(code, true);
      this.run(5, () => Math.abs(t.dry - target) < 0.03 || (code === 'KeyF' && t.dry <= 0));
      this.key(code, false);
      this.run(hold);
    } else if ('brake' in a) {
      this.key('Space', true);
      this.run(a.brake);
      this.key('Space', false);
      this.run(0.5);
    } else if ('trim' in a) {
      const tol = MIG29A.avionics.trimNeutral_deg * (Math.PI / 180) * 0.5;
      const ac = this.ac;
      for (let i = 0; i < 2000 && Math.abs(ac.trim) > tol; i++) {
        const code = ac.trim < 0 ? 'BracketLeft' : 'BracketRight';
        this.key(code, true);
        this.run(DT);
        this.key(code, false);
      }
    }
  }

  /** Performs one step's actions (if it is not already done) and waits for it to be done. */
  doStep(step: StepDef): StepResult {
    const root = this.root();
    const done = (): boolean => step.done.every((c) => holds(root, c));
    const t0 = this.sim.time;
    if (!done()) for (const a of step.do) this.exec(a);
    const ok = this.run(step.timeout ?? 10, done);
    return { id: step.id, done: ok, t: this.sim.time - t0 };
  }

  /** Runs every step of the given phases in order; stops at the first step that does not complete. */
  runPhases(phases: readonly string[]): StepResult[] {
    const out: StepResult[] = [];
    for (const s of this.list.data.steps) {
      if (!phases.includes(s.phase)) continue;
      const r = this.doStep(s);
      out.push(r);
      if (!r.done) break;
    }
    this.list.update(this.root());
    return out;
  }

  /** Red TLP lamps lit now. */
  redLamps(): string[] {
    const red = this.sys.cockpit.tlp.filter((l) => l.color === 'red').map((l) => l.id);
    return red.filter((id) => this.sys.lamp(id).on);
  }
}
