import { describe, expect, it } from 'vitest';
import { atmosphere, casFromTas, tasFromCas } from '../../src/sim/atmosphere';

// Reference values: ISO 2533:1975 tables.
describe('ISA atmosphere', () => {
  it('matches the standard at sea level, 5 km and 11 km', () => {
    const a0 = atmosphere(0);
    expect(a0.temperature).toBeCloseTo(288.15, 2);
    expect(a0.pressure).toBeCloseTo(101325, 0);
    expect(a0.density).toBeCloseTo(1.225, 3);
    expect(a0.speedOfSound).toBeCloseTo(340.29, 1);
    const a5 = atmosphere(5000);
    expect(a5.temperature).toBeCloseTo(255.65, 2);
    expect(a5.pressure / 54019.9).toBeCloseTo(1, 3);
    expect(a5.density / 0.736116).toBeCloseTo(1, 3);
    const a11 = atmosphere(11000);
    expect(a11.temperature).toBeCloseTo(216.65, 2);
    expect(a11.pressure / 22632).toBeCloseTo(1, 3);
    expect(atmosphere(15000).temperature).toBeCloseTo(216.65, 2);
    expect(atmosphere(15000).pressure / 12045).toBeCloseTo(1, 2);
  });

  it('CAS equals TAS at sea level and is lower at altitude; inverse round-trips', () => {
    expect(casFromTas(150, atmosphere(0))).toBeCloseTo(150, 3);
    const a = atmosphere(10000);
    const cas = casFromTas(250, a);
    expect(cas).toBeLessThan(170);
    expect(tasFromCas(cas, a)).toBeCloseTo(250, 1);
    expect(casFromTas(600, atmosphere(11000))).toBeGreaterThan(340); // supersonic branch continuous enough
  });
});
