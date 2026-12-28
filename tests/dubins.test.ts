import { describe, expect, it } from 'vitest';
import { Random } from '../src/core/random';
import { turnPath, type Course } from '../src/intercept/dubins';

const N = 0, E = Math.PI / 2, S = Math.PI, W = -Math.PI / 2;
const at = (x: number, z: number, heading: number): Course => ({ x, z, heading });

describe('path of a turn, a line and a turn', () => {
  it('is a straight line where that is enough', () => {
    const p = turnPath(at(0, 0, N), at(0, -10_000, N), 1000);
    expect(p.length).toBeCloseTo(10_000, 3);
    expect(p.straight).toBeCloseTo(10_000, 3);
  });
  it('turns back with a half circle', () => {
    expect(turnPath(at(0, 0, N), at(2000, 0, S), 1000).length).toBeCloseTo(Math.PI * 1000, 3);
    expect(turnPath(at(0, 0, N), at(-2000, 0, S), 1000).length).toBeCloseTo(Math.PI * 1000, 3);
  });
  it('turns the shorter way', () => {
    const right = turnPath(at(0, 0, N), at(9000, -1000, E), 1000), left = turnPath(at(0, 0, N), at(-9000, -1000, W), 1000);
    for (const p of [right, left]) expect(p.length).toBeCloseTo(8000 + (Math.PI / 2) * 1000, 3);
  });
  it('is never shorter than the straight distance, and the way back is as long', () => {
    const r = new Random(3), c = (): Course => at(r.between(-2e4, 2e4), r.between(-2e4, 2e4), r.between(-3, 3));
    for (let i = 0; i < 500; i++) {
      const a = c(), b = c(), p = turnPath(a, b, 3000);
      expect(p.length).toBeGreaterThanOrEqual(Math.hypot(a.x - b.x, a.z - b.z) - 1e-6);
      expect(turnPath({ ...b, heading: b.heading + Math.PI }, { ...a, heading: a.heading + Math.PI }, 3000).length).toBeCloseTo(p.length, 3);
    }
  });
});
