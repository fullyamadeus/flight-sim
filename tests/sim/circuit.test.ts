/**
 * End-to-end: a take-off, left-hand circuit and landing flown only by
 * pressing keys, through the same Keyboard → PilotInput → Simulation path a
 * player uses. Checks against the DCS procedure figures in the data file.
 */
import { describe, expect, it } from 'vitest';
import { MIG29A } from '../../src/data/aircraft';
import { MAP } from '../../src/data/map';
import { Simulation } from '../../src/sim/Simulation';
import { neutralFrame } from '../../src/input/PilotInput';
import { heightAt } from '../../src/world/heightfield';
import { KT, FT } from '../../src/sim/units';
import { KeyboardPilot, CircuitResult } from './KeyboardPilot';

const REF = MIG29A.reference as Record<string, number & number[]>;
const kmh = (knots: number) => knots * KT * 3.6;

describe('take-off, circuit and landing with the keyboard', () => {
  let r: CircuitResult;
  const sim = new Simulation(MIG29A, MAP, heightAt);
  it('completes without a crash and comes to a stop', () => {
    r = new KeyboardPilot(sim).fly(900);
    if (!r.ok) console.log(r.crashed, r.phases, r.log.slice(-10));
    expect(r.crashed).toBeNull();
    expect(r.ok).toBe(true);
    expect(r.phases).toEqual(['lineup', 'roll', 'rotate', 'climbout', 'upwind', 'crosswind', 'downwind', 'base', 'final', 'flare', 'landing-roll', 'stopped']);
  });

  it('rotates and lifts off at the DCS speeds and attitude', () => {
    const [rLo, rHi] = REF.rotateIas_kt;
    expect(r.rotateIas).toBeGreaterThanOrEqual(kmh(rLo) - 1);
    expect(r.rotateIas).toBeLessThanOrEqual(kmh(rHi));
    const [lo, hi] = REF.liftoffIas_kt;
    expect(r.liftoffIas).toBeGreaterThanOrEqual(kmh(lo) - 2);
    expect(r.liftoffIas).toBeLessThanOrEqual(kmh(hi) + 2);
    const [pLo, pHi] = REF.takeoffPitch_deg;
    expect(r.liftoffPitch).toBeGreaterThan(pLo - 1);
    expect(r.liftoffPitch).toBeLessThan(pHi + 1);
    expect(r.gearUpHeight).toBeGreaterThanOrEqual(REF.gearUpHeight_ft[0] * FT);
    expect(r.gearUpHeight).toBeLessThanOrEqual(REF.gearUpHeight_ft[1] * FT);
    expect(r.flapsUpHeight).toBeGreaterThanOrEqual(REF.flapsUpHeight_ft * FT);
    expect(r.maxTailScrape).toBe(false);
  });

  it('touches down on the runway near 140 kt, below 13° AOA, with a normal sink rate', () => {
    const rw = MAP.runway;
    expect(r.touchdownAlong).toBeGreaterThan(-rw.length / 2); // past the threshold
    expect(r.touchdownAlong).toBeLessThan(-rw.length / 2 + 900); // in the touchdown zone
    expect(Math.abs(r.touchdownAcross)).toBeLessThan(rw.width / 2 - 5);
    // DCS: ~140 kt, +5-10 kt at heavy weight.
    expect(r.touchdownIas).toBeGreaterThan(kmh(REF.touchdownIas_kt - 10));
    expect(r.touchdownIas).toBeLessThan(kmh(REF.touchdownIas_kt + 12));
    expect(r.touchdownAoa).toBeLessThan(REF.touchdownAoaMax_deg);
    expect(r.touchdownSink).toBeLessThan(3);
  });

  it('stops on the runway with chute and brakes', () => {
    const rw = MAP.runway;
    expect(Math.abs(r.stopAlong)).toBeLessThan(rw.length / 2);
    expect(Math.abs(r.stopAcross)).toBeLessThan(rw.width / 2);
    expect(r.rollout).toBeGreaterThan(300);
    expect(r.rollout).toBeLessThan(1500);
    expect(sim.aircraft.chute.state).toBe('deployed');
  });
});

describe('airborne start, as the player gets it', () => {
  it('flies hands off and trimmed for a minute without diverging', () => {
    const sim = new Simulation(MIG29A, MAP, heightAt);
    sim.start('airborne');
    const a = sim.aircraft;
    const h0 = a.position.y;
    const v0 = a.ias;
    const f = neutralFrame();
    for (let i = 0; i < 120 * 60; i++) sim.step(1 / 120, f);
    expect(a.crashed).toBeNull();
    expect(Math.abs(a.position.y - h0)).toBeLessThan(30);
    expect(Math.abs(a.ias - v0) * 3.6).toBeLessThan(10);
    expect(Math.abs(a.bank())).toBeLessThan(0.01);
  });
});
