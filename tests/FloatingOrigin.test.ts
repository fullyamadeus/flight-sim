import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { FloatingOrigin } from '../src/core/FloatingOrigin';

describe('FloatingOrigin', () => {
  it('does not shift inside the threshold', () => {
    const o = new FloatingOrigin(2000);
    expect(o.update(new Vector3(1500, 500, -1000))).toBe(false);
    expect(o.origin.lengthSq()).toBe(0);
  });

  it('re-centres on the camera beyond the threshold', () => {
    const o = new FloatingOrigin(2000);
    expect(o.update(new Vector3(140_000.4, 3000, -149_999.6))).toBe(true);
    expect(o.origin.toArray()).toEqual([140_000, 3000, -150_000]);
    expect(o.epoch).toBe(1);
  });

  it('keeps GPU-side coordinates small and precise at the map edge', () => {
    const o = new FloatingOrigin(2000);
    const cam = new Vector3(149_876.123, 812.5, -149_321.987);
    o.update(cam);
    const local = o.toLocal(new Vector3(149_876.123 + 0.004, 812.5, -149_321.987));
    // What float32 makes of it on the GPU:
    expect(Math.abs(local.x)).toBeLessThan(1);
    expect(Math.fround(local.x)).toBeCloseTo(local.x, 6);
    expect(o.toWorld(local).x).toBeCloseTo(149_876.127, 9);
  });
});
