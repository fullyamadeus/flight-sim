/** The simulation as the sound hears it: loops and one-off sounds over whole procedures. */
import { describe, expect, it } from 'vitest';
import { LOOPS, mixFor, type LoopId, type Shot, type ShotId } from '../../src/audio/mix';
import { MIG29A } from '../../src/data/aircraft';
import { MAP } from '../../src/data/map';
import { neutralFrame, type ControlFrame } from '../../src/input/PilotInput';
import { Sound } from '../../src/sim/Sound';
import { Simulation, type StartKind } from '../../src/sim/Simulation';
import { KMH } from '../../src/sim/units';
import { heightAt } from '../../src/world/heightfield';
import { KeyboardPilot } from './KeyboardPilot';
import { ProcedurePilot } from './ProcedurePilot';

const DT = 1 / 120;
const INSIDE = { interior: true, camDist: 0, camFront: 0 };

function listen(sim: Simulation) {
  const sound = new Sound();
  sound.reset(sim);
  const shots: Shot[] = [];
  return { sound, shots, step: () => void shots.push(...sound.step(DT, sim)), count: (id: ShotId) => shots.filter((s) => s.id === id).length };
}

function fly(kind: StartKind, seconds: number, control: (t: number) => Partial<ControlFrame> = () => ({})) {
  const sim = new Simulation(MIG29A, MAP, heightAt, kind);
  const ear = listen(sim);
  const go = (s: number, c = control): void => {
    for (let t = 0; t < s; t += DT) {
      sim.step(DT, { ...neutralFrame(), ...c(t) });
      ear.step();
    }
  };
  go(seconds);
  return { sim, ear, go };
}

describe('sound of the simulation', () => {
  it('is silent in a cold aircraft except for breathing', () => {
    const { ear } = fly('cold', 2);
    const m = mixFor(ear.sound.frame(0.5, INSIDE, true));
    for (const id of Object.keys(LOOPS) as LoopId[]) {
      if (id === 'breathing') expect(m.loops[id].gain).toBeGreaterThan(0);
      else expect(m.loops[id].gain, id).toBeLessThan(1e-3); // −60 dB: the parked aircraft still creeps by micrometres per second
    }
    expect(mixFor(ear.sound.frame(1, INSIDE, false)).loops.breathing.gain).toBe(0);
    expect(ear.shots).toEqual([]);
  });

  it('plays nothing at any start or after a reset', () => {
    for (const kind of ['cold', 'apron', 'runway', 'airborne'] as const) expect(fly(kind, 1).ear.shots, kind).toEqual([]);
    const { sim, ear, go } = fly('airborne', 2);
    for (const kind of ['runway', 'airborne', 'cold'] as const) {
      sim.start(kind);
      ear.sound.reset(sim);
      go(1);
      expect(ear.shots, kind).toEqual([]);
    }
  });

  it('lights off exactly twice in the scripted cold start, after the starter has run up', () => {
    const p = new ProcedurePilot('cold');
    const ear = listen(p.sim);
    let gtdeAtLight = -1;
    p.onStep = () => {
      const before = ear.count('light-off');
      ear.step();
      if (before === 0 && ear.count('light-off') === 1) gtdeAtLight = ear.sound.curr.gtde;
    };
    expect(p.runPhases(['prep', 'start', 'afterStart']).every((r) => r.done)).toBe(true);
    expect(ear.count('light-off')).toBe(2);
    expect(ear.shots.filter((s) => s.id === 'light-off').map((s) => Math.sign(s.pan))).toEqual([1, -1]); // right first
    expect(gtdeAtLight).toBe(1);
    expect(ear.sound.curr.gtde).toBe(0);
    expect(ear.sound.curr.hydraulic).toBeGreaterThan(0.95);
    expect(ear.count('ab-light') + ear.count('touchdown') + ear.count('crash')).toBe(0);
  });

  it('follows gear, touchdown and chute through a circuit', () => {
    const sim = new Simulation(MIG29A, MAP, heightAt);
    const ear = listen(sim);
    const down = new Map<number, number>();
    const pilot = new KeyboardPilot(sim);
    const r = pilot.fly(900, (p) => {
      const n = ear.shots.length;
      ear.step();
      if (p.phase === 'flare' || p.phase === 'landing-roll') {
        for (const s of ear.shots.slice(n)) if (s.id === 'touchdown') down.set(s.pan, (down.get(s.pan) ?? 0) + 1);
      }
    });
    expect(r.ok).toBe(true);
    expect([...down.keys()].sort()).toEqual([-0.35, 0, 0.35].sort()); // every wheel; bounces may add
    for (const n of down.values()) expect(n).toBeLessThan(4);
    // Up after take-off and down for landing: three legs each time.
    expect(ear.count('gear-unlock')).toBe(6);
    expect(ear.count('gear-lock')).toBe(6);
    expect(ear.count('chute')).toBe(1);
    expect(ear.count('light-off') + ear.count('crash')).toBe(0);
  });

  it('has no touchdown when a wheel lifts and drops back in a taxi turn', () => {
    const { sim, ear, go } = fly('runway', 0.1);
    const a = sim.aircraft;
    const g = sim.ground;
    a.velocity.copy(sim.runwayFrame().dir).multiplyScalar(30 * KMH);
    let lifted = false;
    for (let t = 0; t < 5 && !lifted; t += DT) {
      go(DT, () => ({ throttleDown: 1, yaw: 1 }));
      lifted = g.load[1] === 0 || g.load[2] === 0;
    }
    expect(lifted).toBe(true);
    go(5, () => ({ throttleDown: 1 }));
    expect(g.load[1] > 0 && g.load[2] > 0).toBe(true);
    expect(ear.count('touchdown')).toBe(0);
  });

  it('plays the crash once, then stops the engines and the airflow', () => {
    const { sim, ear, go } = fly('airborne', 1);
    go(30, () => ({ pitch: -1 }));
    expect(sim.aircraft.crashed).not.toBeNull();
    expect(ear.count('crash')).toBe(1);
    const s = ear.sound.frame(1, INSIDE, true);
    expect([s.left.n, s.right.n, s.ias, s.groundSpeed]).toEqual([0, 0, 0, 0]);
    expect(mixFor(s).loops.windIn.gain).toBe(0);
  });

  it('shows hydraulic flow while something moves, and settles', () => {
    const { ear, go } = fly('apron', 3);
    expect(ear.sound.curr.hydFlow).toBeLessThan(0.02);
    go(DT, () => ({ flaps: true }));
    go(0.5);
    expect(ear.sound.curr.hydFlow).toBeGreaterThan(0.9);
    go(8);
    expect(ear.sound.curr.hydFlow).toBeLessThan(0.02);
  });

  it('clicks for flight keys that move a control, not for a blocked gear lever', () => {
    const { sim, go } = fly('runway', 1);
    const heard: string[] = [];
    sim.aircraft.sys.sw.onMove = (id) => heard.push(id);
    const key = (c: Partial<ControlFrame>): void => go(DT, () => c);
    key({ gear: true }); // weight on wheels: blocked
    expect(heard).toEqual([]);
    key({ flaps: true });
    key({ airbrake: true });
    key({ canopy: true });
    key({ lights: true });
    key({ idleLatch: true });
    key({ idleLatch: true });
    go(1, () => ({ throttleUp: 1, pitch: 1, trim: 1, brake: 1 })); // no clicks
    expect(heard).toEqual(['flapsLdg', 'airbrake', 'canopy', 'landLights', 'throttleStop', 'throttleStop']);
  });
});
