import { describe, expect, it } from 'vitest';
import { neutralFrame } from '../../src/input/PilotInput';
import { atmosphere, tasFromCas } from '../../src/sim/atmosphere';
import { makeAircraft, trimLevel } from './perf';

const DT = 1 / 120;
const CASES = [
  { alt: 600, ias: 450, flaps: 'up', gear: false, mass: 14500 },
  { alt: 3000, ias: 700, flaps: 'up', gear: false, mass: 14000 },
  { alt: 9000, ias: 600, flaps: 'up', gear: false, mass: 13500 },
  { alt: 400, ias: 340, flaps: 'landing', gear: true, mass: 13000 },
] as const;

describe('trimmed, hands off', () => {
  for (const c of CASES) {
    it(`holds level flight at ${c.alt} m, ${c.ias} km/h, flaps ${c.flaps}`, () => {
      const a = makeAircraft(c.alt, c.mass, { flaps: c.flaps, gear: c.gear });
      const r = trimLevel(a, tasFromCas(c.ias / 3.6, atmosphere(c.alt)));
      expect(r.ok).toBe(true);
      const f = neutralFrame();
      let maxDh = 0;
      let maxBank = 0;
      for (let i = 0; i < 120 * 60; i++) {
        a.step(DT, f, null);
        maxDh = Math.max(maxDh, Math.abs(a.position.y - c.alt));
        maxBank = Math.max(maxBank, Math.abs(a.bank()));
      }
      // Fuel burn lightens the aircraft slowly, so a small climb is expected.
      expect(maxDh).toBeLessThan(60);
      expect(maxBank).toBeLessThan(0.01);
      expect(Math.abs(a.rates.y)).toBeLessThan(0.005);
    });

    it(`recovers from pitch and roll upsets without diverging at ${c.alt} m, ${c.ias} km/h`, () => {
      const a = makeAircraft(c.alt, c.mass, { flaps: c.flaps, gear: c.gear });
      trimLevel(a, tasFromCas(c.ias / 3.6, atmosphere(c.alt)));
      const f = neutralFrame();
      const qAmp: number[] = [];
      let peakQ = 0;
      const hs: number[] = [];
      const banks: number[] = [];
      for (let i = 0; i < 120 * 180; i++) {
        const t = i * DT;
        f.pitch = t > 1 && t < 1.3 ? 0.4 : 0;
        f.roll = t > 1 && t < 1.3 ? 0.4 : 0;
        a.step(DT, f, null);
        if (t > 1.3 && t < 6) peakQ = Math.max(peakQ, Math.abs(a.rates.y));
        if (t > 8 && t < 12) qAmp.push(Math.abs(a.rates.y));
        hs.push(a.position.y);
        banks.push(Math.abs(a.bank()));
      }
      // Short period: pitch rate dies out within seconds.
      expect(Math.max(...qAmp)).toBeLessThan(0.25 * peakQ + 0.01);
      // Phugoid: altitude swings shrink from the first to the last minute.
      const swing = (from: number, to: number) => {
        const s = hs.slice(from * 120, to * 120);
        return Math.max(...s) - Math.min(...s);
      };
      expect(swing(120, 180)).toBeLessThan(swing(0, 60));
      // Spiral mode: bank decays instead of growing.
      expect(banks[banks.length - 1]).toBeLessThan(Math.max(...banks.slice(0, 120 * 10)));
    });
  }
});
