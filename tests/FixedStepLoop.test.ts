import { describe, expect, it } from 'vitest';
import { FixedStepLoop } from '../src/core/FixedStepLoop';

describe('FixedStepLoop', () => {
  it('runs whole steps and carries the remainder as alpha', () => {
    const steps: number[] = [];
    const loop = new FixedStepLoop(0.01, (dt) => steps.push(dt));
    const r = loop.advance(0.035);
    expect(r.steps).toBe(3);
    expect(r.alpha).toBeCloseTo(0.5, 6);
    expect(steps).toEqual([0.01, 0.01, 0.01]);
    expect(loop.advance(0.005).steps).toBe(1); // 0.005 + 0.005 carried
    expect(loop.time).toBeCloseTo(0.04, 9);
  });

  it('is independent of frame rate', () => {
    const simulate = (frame: number): number => {
      let x = 0;
      const loop = new FixedStepLoop(1 / 120, (dt) => (x += 2 * dt));
      for (let t = 0; t < 1 - 1e-9; t += frame) loop.advance(frame);
      return x;
    };
    expect(simulate(1 / 30)).toBeCloseTo(simulate(1 / 144), 1);
    expect(simulate(1 / 30)).toBeCloseTo(2, 1);
  });

  it('caps steps per frame and drops the backlog', () => {
    let n = 0;
    const loop = new FixedStepLoop(0.01, () => n++, 5);
    const r = loop.advance(1);
    expect(r.steps).toBe(5);
    expect(r.dropped).toBe(true);
    expect(r.alpha).toBeGreaterThanOrEqual(0);
    expect(r.alpha).toBeLessThan(1);
    expect(loop.advance(0).steps).toBe(0);
  });

  it('ignores negative and NaN deltas', () => {
    const loop = new FixedStepLoop(0.01, () => undefined);
    expect(loop.advance(-1).steps).toBe(0);
    expect(loop.advance(Number.NaN).steps).toBe(0);
    expect(loop.time).toBe(0);
  });
});
