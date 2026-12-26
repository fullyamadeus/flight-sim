/**
 * The touchdown message: one per landing, none for wheels that lift and drop
 * back while taxiing or on the take-off roll.
 */
import { describe, expect, it } from 'vitest';
import { MIG29A } from '../../src/data/aircraft';
import { MAP } from '../../src/data/map';
import { Simulation } from '../../src/sim/Simulation';
import { neutralFrame, type ControlFrame } from '../../src/input/PilotInput';
import { heightAt } from '../../src/world/heightfield';
import { KMH, KT } from '../../src/sim/units';
import { atmosphere, tasFromCas } from '../../src/sim/atmosphere';
import { trimLevel } from '../../src/sim/trim';
import { hudFromSim } from '../../src/app/hudData';
import { KeyboardPilot } from './KeyboardPilot';

const DT = 1 / 120;
const newSim = () => new Simulation(MIG29A, MAP, heightAt);
const shown = (sim: Simulation): boolean => hudFromSim(sim, false).warnings.some((w) => w.startsWith('TOUCHDOWN'));
const gs = (sim: Simulation): number => Math.hypot(sim.aircraft.velocity.x, sim.aircraft.velocity.z);
const idle = (): ControlFrame => ({ ...neutralFrame(), throttleDown: 1 });

/** Descending onto the runway from `height` m (wheels) at `sink` m/s. */
function approach(height: number, sink: number): Simulation {
  const sim = newSim();
  sim.start('airborne');
  const a = sim.aircraft;
  const { threshold, dir, elevation } = sim.runwayFrame();
  a.position.copy(threshold).addScaledVector(dir, 300);
  a.position.y = elevation + height - MIG29A.gear.left[1];
  a.gear.setDown(true);
  a.flaps.setImmediate('landing');
  a.heightAboveGround = height;
  trimLevel(a, tasFromCas(140 * KT, atmosphere(a.position.y)));
  a.velocity.y = -sink;
  return sim;
}

/** Steps until `until` holds; returns the time taken, or fails. */
function stepUntil(sim: Simulation, until: () => boolean, max = 10, frame = idle): number {
  for (let t = 0; t < max; t += DT) {
    if (until()) return t;
    sim.step(DT, frame());
  }
  throw new Error('condition not reached');
}

describe('touchdown message', () => {
  it('does not appear when the inner wheel lifts and drops back in a taxi turn at 30 km/h', () => {
    const sim = newSim();
    const a = sim.aircraft;
    const g = sim.ground;
    a.velocity.copy(sim.runwayFrame().dir).multiplyScalar(30 * KMH);
    // Full pedal until a main wheel leaves the ground, then centre it.
    const lifted = () => g.load[1] === 0 || g.load[2] === 0;
    stepUntil(sim, lifted, 5, () => ({ ...idle(), yaw: 1 }));
    expect(gs(sim) / KMH).toBeGreaterThan(20);
    let dropped = false;
    for (let t = 0; t < 5; t += DT) {
      sim.step(DT, idle());
      if (!lifted()) dropped = true;
      expect(shown(sim)).toBe(false);
    }
    expect(dropped).toBe(true); // the contact that used to raise the message
    expect(a.crashed).toBeNull();
    expect(g.touchdowns).toBe(0);
  });

  it('does not appear when the wheels skip on the take-off roll', () => {
    const sim = newSim();
    const a = sim.aircraft;
    a.velocity.copy(sim.runwayFrame().dir).multiplyScalar(220 * KMH);
    let skips = 0;
    let air = false;
    for (let i = 0; i < 6 / DT; i++) {
      if (i % 240 === 60) a.velocity.y = 1.2; // a bump throws the aircraft up briefly
      sim.step(DT, neutralFrame());
      const off = !a.weightOnWheels;
      if (air && !off) skips++;
      air = off;
      expect(shown(sim)).toBe(false);
    }
    expect(skips).toBeGreaterThan(0);
    expect(a.crashed).toBeNull();
    expect(gs(sim)).toBeGreaterThan(150 * KMH);
  });

  it('appears once on a normal landing and is gone after 4 s', () => {
    const sim = approach(3, 1.5);
    expect(shown(sim)).toBe(false);
    stepUntil(sim, () => sim.aircraft.weightOnWheels);
    expect(shown(sim)).toBe(true);
    expect(sim.ground.touchdowns).toBe(1);
    expect(sim.ground.lastTouchdownSink).toBeGreaterThan(0.5);
    for (let t = 0; t < 3.9; t += DT) {
      sim.step(DT, idle());
      expect(shown(sim)).toBe(true);
    }
    for (let t = 0; t < 10; t += DT) {
      sim.step(DT, idle());
      if (t > 0.2) expect(shown(sim)).toBe(false);
    }
    expect(sim.ground.touchdowns).toBe(1);
  });

  it('is not repeated by a bounce longer than 1 s, but is by a new landing', () => {
    const sim = approach(3, 1.5);
    const a = sim.aircraft;
    const g = sim.ground;
    stepUntil(sim, () => a.weightOnWheels);
    a.velocity.y = 3;
    let air = 0;
    stepUntil(sim, () => {
      air = Math.max(air, g.airTime);
      return air > 1 && a.weightOnWheels;
    });
    expect(a.crashed).toBeNull();
    expect(gs(sim)).toBeGreaterThan(150 * KMH);
    expect(g.touchdowns).toBe(1);
    // A go-around above the bounce height, then a second landing.
    a.position.y += 20;
    a.velocity.y = 0;
    sim.step(DT, idle());
    a.position.y -= 18;
    a.velocity.y = -0.5;
    stepUntil(sim, () => a.weightOnWheels);
    expect(g.touchdowns).toBe(2);
    expect(shown(sim)).toBe(true);
  });

  it('is cleared by a reset', () => {
    const sim = approach(3, 1.5);
    stepUntil(sim, () => sim.aircraft.weightOnWheels);
    expect(shown(sim)).toBe(true);
    sim.reset();
    expect(shown(sim)).toBe(false);
    expect(sim.ground.touchdowns).toBe(0);
  });

  it('appears exactly once in a full circuit flown with the keyboard', () => {
    const sim = newSim();
    let appearances = 0;
    let before = false;
    let time = 0;
    const r = new KeyboardPilot(sim).fly(900, () => {
      const now = sim.ground.sinceTouchdown < 60 && shown(sim);
      if (now && !before) appearances++;
      if (now) time += DT;
      before = now;
    });
    expect(r.ok).toBe(true);
    expect(appearances).toBe(1);
    expect(time).toBeCloseTo(4, 1);
  });
});
