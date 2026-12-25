/** The visible tyres against the ground through a whole take-off, circuit and landing. */
import { describe, expect, it } from 'vitest';
import { MIG29A } from '../../src/data/aircraft';
import { MAP } from '../../src/data/map';
import { Simulation } from '../../src/sim/Simulation';
import { neutralFrame } from '../../src/input/PilotInput';
import { atmosphere, tasFromCas } from '../../src/sim/atmosphere';
import { trimLevel } from '../../src/sim/trim';
import { KT } from '../../src/sim/units';
import { heightAt } from '../../src/world/heightfield';
import { ModelProbe, TYRES } from '../exteriorModel';
import { KeyboardPilot } from './KeyboardPilot';

describe('tyres on the runway', () => {
  it('never sink into or float above it by more than 2 cm, from take-off roll to stop', async () => {
    const probe = await ModelProbe.load();
    const sim = new Simulation(MIG29A, MAP, heightAt);
    let n = 0;
    let deepest = 0;
    let highest = 0;
    let strut = 0;
    let samples = 0;
    const r = new KeyboardPilot(sim).fly(900, () => {
      const a = sim.aircraft;
      if (a.heightAboveGround > 1 || !a.gear.downLocked || a.crashed) return;
      strut = Math.max(strut, sim.exterior.curr.strutL, sim.exterior.curr.strutR);
      // Every step around touchdown and lift-off, otherwise 4 times a second.
      if (a.heightAboveGround === 0 && sim.ground.sinceTouchdown > 1 && ++n % 30) return;
      samples++;
      probe.follow(sim);
      TYRES.forEach((t, i) => {
        const p = probe.lowest(t, true);
        const h = p.y - sim.ground.surface(p.x, p.z).height;
        deepest = Math.min(deepest, h);
        if (sim.ground.compression[i] > 0) highest = Math.max(highest, h);
      });
    });
    expect(r.ok).toBe(true);
    expect(samples).toBeGreaterThan(200);
    expect(strut).toBeLessThanOrEqual(0.25);
    expect(deepest).toBeGreaterThan(-0.02);
    expect(highest).toBeLessThan(0.02);
  }, 30_000);

  it('stay on it through a firm landing at 3.5 m/s', async () => {
    const probe = await ModelProbe.load();
    const sim = new Simulation(MIG29A, MAP, heightAt, 'airborne');
    const a = sim.aircraft;
    const { threshold, dir, elevation } = sim.runwayFrame();
    a.position.copy(threshold).addScaledVector(dir, 300);
    a.position.y = elevation + 0.4 - MIG29A.gear.left[1];
    a.gear.setDown(true);
    a.flaps.setImmediate('landing');
    trimLevel(a, tasFromCas(140 * KT, atmosphere(a.position.y)));
    a.velocity.y = -3.5;
    let deepest = 0;
    let strut = 0;
    for (let i = 0; i < 240; i++) {
      sim.step(1 / 120, { ...neutralFrame(), throttleDown: 1 });
      probe.follow(sim);
      strut = Math.max(strut, sim.exterior.curr.strutL);
      for (const t of TYRES) {
        const p = probe.lowest(t, true);
        deepest = Math.min(deepest, p.y - sim.ground.surface(p.x, p.z).height);
      }
    }
    expect(a.crashed).toBeNull();
    expect(sim.ground.touchdowns).toBe(1);
    expect(sim.ground.lastTouchdownSink).toBeGreaterThan(3);
    expect(deepest).toBeGreaterThan(-0.02);
    expect(strut).toBeGreaterThan(0.2);
    expect(strut).toBeLessThan(MIG29A.gear.travel + 0.02);
  });
});
