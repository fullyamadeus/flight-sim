/** Two scripted flights in clear weather, as exact numbers: every bit of the result counts. */
import { MIG29A } from '../../src/data/aircraft';
import { MAP } from '../../src/data/map';
import { Simulation } from '../../src/sim/Simulation';
import { heightAt } from '../../src/world/heightfield';
import { CHECKLIST } from '../../src/sim/Checklist';
import { KeyboardPilot } from './KeyboardPilot';
import { ProcedurePilot } from './ProcedurePilot';

/** Once per 5 s: place, speed, attitude, rates, engines and fuel, written so that no digit is lost. */
function line(sim: Simulation): string {
  const a = sim.aircraft;
  return [...a.position.toArray(), ...a.velocity.toArray(), ...a.orientation.toArray(), ...a.rates.toArray(), a.fuel, a.ias, a.alpha, a.beta, a.nz, a.engines[0]!.rpm, a.engines[1]!.rpm, ...sim.ground.load, ...sim.ground.compression].map(String).join(' ');
}
const EVERY = 600;

export function circuitTrace(): string[] {
  const sim = new Simulation(MIG29A, MAP, heightAt), out: string[] = [];
  let n = 0;
  new KeyboardPilot(sim).fly(900, () => { if (n++ % EVERY === 0) out.push(line(sim)); });
  return [...out, line(sim)];
}

/** Without the calls to ground control (M5): waiting for the answers would only shift everything in time. */
const SILENT = { ...CHECKLIST, steps: CHECKLIST.steps.filter((s) => !s.do.some((a) => 'tower' in a)) };

export function coldStartTrace(): string[] {
  const p = new ProcedurePilot('cold', SILENT), out: string[] = [];
  let n = 0;
  p.onStep = () => { if (n++ % EVERY === 0) out.push(line(p.sim)); };
  p.runPhases(['prep', 'start', 'afterStart']);
  return [...out, line(p.sim)];
}
