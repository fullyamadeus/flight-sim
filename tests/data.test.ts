import { describe, expect, it } from 'vitest';
import { MIG29A, MIG29A_RAW } from '../src/data/aircraft';
import { checkSources } from '../src/data/sourced';

describe('aircraft data file', () => {
  it('gives every number a known source or ESTIMATED/DERIVED', () => {
    expect(checkSources(MIG29A_RAW)).toEqual([]);
  });

  it('flags bare numbers and unknown sources', () => {
    const bad = { sources: { A: 'a' }, x: 3, y: { v: 1, src: 'B' }, z: { v: 2, src: 'DERIVED' } };
    expect(checkSources(bad)).toHaveLength(3);
  });

  it('unwraps to plain numbers', () => {
    expect(MIG29A.geometry.wingArea).toBe(38);
    expect(MIG29A.engine.lapseMil).toHaveLength(MIG29A.engine.lapseAltitudes.length);
    for (const row of MIG29A.engine.lapseAb) expect(row).toHaveLength(MIG29A.engine.lapseMachs.length);
    const n = MIG29A.aero.machTable.length;
    for (const k of ['clMachFactor', 'cd0', 'inducedK', 'cmAlpha', 'cmDeltaE', 'cnBeta', 'clDeltaAMach'] as const) expect(MIG29A.aero[k]).toHaveLength(n);
    expect(MIG29A.aero.clTable).toHaveLength(MIG29A.aero.alphaTable_deg.length);
  });

  it('derived values match their notes', () => {
    expect(MIG29A.geometry.meanChord).toBeCloseTo(MIG29A.geometry.wingArea / MIG29A.geometry.span, 2);
    expect(MIG29A.mass.operatingEmpty).toBe(15240 - MIG29A.mass.internalFuel);
  });
});
