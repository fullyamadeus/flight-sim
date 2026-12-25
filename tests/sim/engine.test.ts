import { describe, expect, it } from 'vitest';
import { MIG29A } from '../../src/data/aircraft';
import { Engine, idleDrive } from '../../src/sim/Engine';

const DT = 1 / 120;
const run = (e: Engine, s: number, lever: number, ab: boolean, abLever = 1, fuel = true) => {
  for (let t = 0; t < s; t += DT) e.step(DT, { ...idleDrive(), lever, abSelected: ab, abLever, fuel });
};

describe('RD-33 engine', () => {
  it('idles inside the DCS ground-idle band (58-72 %) and gives cited static thrust at MIL and full AB', () => {
    const e = new Engine(MIG29A);
    run(e, 5, 0, false);
    expect(e.rpm * 100).toBeGreaterThanOrEqual(58);
    expect(e.rpm * 100).toBeLessThanOrEqual(72);
    run(e, 10, 1, false);
    expect(e.thrust).toBeCloseTo(49420, -2); // WP / Gordon 2006: 49.42 kN
    run(e, 5, 1, true, 1);
    expect(e.state).toBe('afterburner');
    expect(e.thrust).toBeCloseTo(81580, -2); // WP / Gordon 2006: 81.58 kN
  });

  it('spools from idle to MIL in a few seconds, not instantly', () => {
    const e = new Engine(MIG29A);
    run(e, 1, 1, false);
    expect(e.rpm).toBeLessThan(0.85);
    run(e, 4, 1, false);
    expect(e.rpm).toBeGreaterThan(0.98);
  });

  it('lights the afterburner only near MIL RPM and after the light-off delay', () => {
    const e = new Engine(MIG29A);
    run(e, 0.5, 0, true); // AB selected from idle: lever forced to MIL, RPM must rise first
    expect(e.state).toBe('running');
    run(e, 6, 1, true, 0);
    expect(e.state).toBe('afterburner');
    const minAb = e.thrust;
    run(e, 3, 1, true, 1);
    expect(e.thrust).toBeGreaterThan(minAb * 1.3);
    run(e, DT, 1, false);
    expect(e.state).toBe('running');
  });

  it('burns more fuel in afterburner and stops without fuel', () => {
    const e = new Engine(MIG29A);
    run(e, 6, 1, false);
    const dry = e.fuelFlow;
    run(e, 6, 1, true, 1);
    expect(e.fuelFlow).toBeGreaterThan(dry * 3);
    run(e, 0.1, 1, false, 0, false);
    expect(e.thrust).toBe(0);
  });

  it('loses thrust with altitude', () => {
    const e = new Engine(MIG29A);
    e.settle(1, false);
    e.computeThrust(0.8, 0);
    const sl = e.thrust;
    e.computeThrust(0.8, 11000);
    expect(e.thrust).toBeLessThan(sl * 0.5);
  });
});
