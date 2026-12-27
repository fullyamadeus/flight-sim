/** Take-off, circuit and landing with the keyboard in rain: 8 m/s across the runway, gusts, wet concrete. */
import { describe, expect, it } from 'vitest';
import { MIG29A } from '../../src/data/aircraft';
import { MAP } from '../../src/data/map';
import { Simulation } from '../../src/sim/Simulation';
import { heightAt } from '../../src/world/heightfield';
import { KeyboardPilot } from './KeyboardPilot';

describe('scripted pilot in rain', () => {
  it.each([1, 2, 3, 4, 5, 6])('flies a circuit and lands, seed %i', (seed) => {
    const sim = new Simulation(MIG29A, MAP, heightAt);
    sim.start('runway', 'rain', seed);
    const r = new KeyboardPilot(sim).fly(900), rw = MAP.runway;
    expect(r.crashed).toBeNull();
    expect(r.ok).toBe(true);
    expect(Math.abs(r.touchdownAcross)).toBeLessThan(rw.width / 2);
    expect(r.touchdownSink).toBeLessThan(MIG29A.gear.maxSinkRate);
    expect(Math.abs(r.stopAlong)).toBeLessThan(rw.length / 2);
    expect(Math.abs(r.stopAcross)).toBeLessThan(rw.width / 2);
  }, 30_000);
});
