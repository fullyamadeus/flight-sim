import { describe, expect, it } from 'vitest';
import { Areas, distanceTo, inside, type Polygon } from '../src/core/polygon';
import { MAP } from '../src/data/map';

const square: Polygon = [[0, 0], [100, 0], [100, 100], [0, 100]];

describe('polygons', () => {
  it('measures the distance to the nearest edge, 0 inside', () => {
    expect(distanceTo(square, 50, 50)).toBe(0);
    expect(distanceTo(square, 130, 50)).toBeCloseTo(30, 9);
    expect(distanceTo(square, 103, 104)).toBeCloseTo(5, 9);
  });

  it('leaves out holes', () => {
    const a = new Areas([{ outer: square, holes: [[[40, 40], [60, 40], [60, 60], [40, 60]]] }]);
    expect(a.contains(20, 50)).toBe(true);
    expect(a.contains(50, 50)).toBe(false);
    expect(a.contains(120, 50)).toBe(false);
  });

  it('the prepared areas agree with the plain test all over the airfield', () => {
    const a = new Areas(MAP.paved);
    const [ox, oz] = MAP.airfield.position;
    let paved = 0;
    for (let x = -1600; x < 1300; x += 17.3)
      for (let z = -600; z < 800; z += 13.1) {
        const want = MAP.paved.some((p) => inside(p.outer, ox + x, oz + z) && !p.holes.some((h) => inside(h, ox + x, oz + z)));
        if (want) paved++;
        if (a.contains(ox + x, oz + z) !== want) throw new Error(`differs at ${x}, ${z}`);
      }
    expect(paved).toBeGreaterThan(500);
  });
});
