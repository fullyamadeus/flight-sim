/** How the landscape behaves in the game, besides the data checks in map.test.ts. */
import { describe, expect, it } from 'vitest';
import { MeshBasicMaterial, Vector3 } from 'three';
import { FloatingOrigin } from '../src/core/FloatingOrigin';
import { fromRunway, MAP } from '../src/data/map';
import { preset } from '../src/Graphics';
import { keepClear } from '../src/world/Scatter';
import { Terrain } from '../src/world/Terrain';
import { DEFAULT_LOD } from '../src/world/quadtree';

describe('landscape', () => {
  it('keeps its detail when the cache is full: what is drawn is never thrown out', () => {
    const q = preset('high').landscape;
    const t = new Terrain(new MeshBasicMaterial(), { ...DEFAULT_LOD, splitFactor: q.terrain.splitFactor, maxDistance: q.viewDistance_m });
    const origin = new FloatingOrigin(2000);
    const at = new Vector3();
    const look = (x: number, z: number, all: boolean) => {
      origin.update(at.set(x, 300, z));
      t.update(at, origin, all);
      return t.visibleCount;
    };
    for (const [x, z] of [[-55_000, 82_000], [13_000, 55_000], [20_000, -60_000]]) {
      const n = look(x, z, true);
      for (let i = 0; i < 3; i++) {
        expect(look(x, z, false)).toBe(n);
        expect(t.builtThisFrame).toBe(0);
      }
    }
    t.dispose();
  }, 20_000);

  it('keeps trees and houses off the airfield and both approaches', () => {
    for (let along = -4400; along <= 4400; along += 100) for (const right of [-140, 0, 140]) expect(keepClear(...fromRunway(along, right))).toBe(true);
    const [x, z] = MAP.airfield.position;
    for (const p of MAP.airfield.layout.taxiRoute07) expect(keepClear(x + p[0], z + p[1])).toBe(true);
    expect(keepClear(...fromRunway(6000, 0))).toBe(false);
  });
});
