import { describe, expect, it } from 'vitest';
import { Euler } from 'three';
import { BENCH_DURATION, BenchmarkFlight } from '../src/bench/BenchmarkFlight';
import { BenchmarkRecorder, WARMUP } from '../src/bench/BenchmarkRecorder';
import { toRunway } from '../src/data/map';
import { heightAt } from '../src/world/heightfield';

describe('BenchmarkFlight', () => {
  it('is a closed loop: end state equals start state', () => {
    const f = new BenchmarkFlight();
    f.step(0);
    const p0 = f.curr.position.clone();
    f.step(BENCH_DURATION);
    expect(f.curr.position.distanceTo(p0)).toBeLessThan(1e-6);
  });

  it('flies wings-level and low along the runway', () => {
    const f = new BenchmarkFlight();
    let seen = 0;
    for (let t = 0; t < BENCH_DURATION; t += 0.5) {
      f.step(t);
      const p = f.curr.position;
      const { along, right } = toRunway(p.x, p.z);
      if (Math.abs(right) < 30 && Math.abs(along) < 1000) {
        seen++;
        const roll = new Euler().setFromQuaternion(f.curr.orientation, 'YXZ').z;
        expect(Math.abs(roll)).toBeLessThan((10 * Math.PI) / 180);
        expect(p.y - heightAt(p.x, p.z)).toBeLessThan(120);
      }
    }
    expect(seen).toBeGreaterThan(5);
  });

  it('stays above ground, within bank limits, at a plausible speed', () => {
    const f = new BenchmarkFlight();
    const v = f.pathLength / BENCH_DURATION;
    expect(v).toBeGreaterThan(200);
    expect(v).toBeLessThan(420); // m/s, below the airframe's low-level limits
    for (let t = 0; t < BENCH_DURATION; t += 0.25) {
      f.step(t);
      const p = f.curr.position;
      expect(p.y - heightAt(p.x, p.z)).toBeGreaterThanOrEqual(50);
      const roll = new Euler().setFromQuaternion(f.curr.orientation, 'YXZ').z;
      expect(Math.abs(roll)).toBeLessThanOrEqual(1.36);
    }
  });

  it('interpolates between fixed steps', () => {
    const f = new BenchmarkFlight();
    f.step(10);
    f.step(10 + 1 / 120);
    const mid = f.interpolate(0.5, { position: f.curr.position.clone(), orientation: f.curr.orientation.clone(), speed: 0 });
    const expected = f.prev.position.clone().lerp(f.curr.position, 0.5);
    expect(mid.position.distanceTo(expected)).toBeLessThan(1e-9);
  });
});

describe('BenchmarkRecorder', () => {
  it('skips warm-up and computes averages, 1% low and peaks', () => {
    const r = new BenchmarkRecorder();
    r.record(WARMUP / 2, 500, 999, 999_999); // ignored
    for (let i = 0; i < 99; i++) r.record(WARMUP + i, 20, 80, 90_000);
    r.record(WARMUP + 100, 100, 120, 140_000);
    const res = r.result();
    expect(res.frames).toBe(100);
    expect(res.seconds).toBeCloseTo((99 * 20 + 100) / 1000, 9);
    expect(res.avgFps).toBeCloseTo(100 / 2.08, 6);
    expect(res.low1Fps).toBeCloseTo(10, 6);
    expect(res.worstFrameMs).toBe(100);
    expect(res.medianFrameMs).toBe(20);
    expect(res.peakDrawCalls).toBe(120);
    expect(res.peakTriangles).toBe(140_000);
  });
});
