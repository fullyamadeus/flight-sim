/** A pilot who sees only the cues on the HUD and the instruments finds the target. */
import { describe, expect, it } from 'vitest';
import { MIG29A } from '../../src/data/aircraft';
import { MAP } from '../../src/data/map';
import type { Weather } from '../../src/data/weather';
import { Simulation } from '../../src/sim/Simulation';
import { heightAt } from '../../src/world/heightfield';
import { CuePilot } from './CuePilot';

const flight = (weather: Weather, seed: number, idle = 0, start: 'full' | 'near' = 'full') => {
  const sim = new Simulation(MIG29A, MAP, heightAt, 'runway');
  sim.start(start === 'near' ? 'airborne' : 'runway', weather, seed);
  return new CuePilot(sim, weather, start, seed, idle);
};
const said = (p: CuePilot) => p.heard.map((h) => h.id).filter((id) => id.startsWith('c.'));

describe('intercept by the cues alone', () => {
  it.each([[0, 1], [0, 2], [0, 3], [60, 4], [120, 5], [180, 6], [240, 7]])('storm, %i s late in following, seed %i: behind the target in time', (idle, seed) => {
    const p = flight('storm', seed, idle).chase();
    expect(p.sim.aircraft.crashed).toBeNull();
    expect(p.inTime).toBe(true);
    expect(p.reached).toBeLessThan(840);
    expect(p.nearest).toBeGreaterThan(100); // led to a place behind it, not into it
    expect(p.nearest).toBeLessThan(500);
    if (idle < 120) expect(said(p)).toEqual(['c.takeover']); // silent for a pilot who follows
  }, 60_000);

  it('clear weather, and the short trial', () => {
    for (const p of [flight('clear', 1).chase(), flight('storm', 2, 0, 'near').chase()]) {
      expect(p.inTime).toBe(true);
      expect(p.nearest).toBeLessThan(500);
    }
  }, 60_000);

  it('stays without afterburner', () => {
    const p = flight('storm', 1);
    let ab = 0;
    p.chase(1500, 0, () => { if (p.sim.aircraft.throttle.state === 'afterburner') ab++; });
    expect(ab).toBe(0);
    expect(p.sim.aircraft.fuel).toBeGreaterThan(2500);
  }, 60_000);

  it('a pilot who ignores the cues is reminded, not without end, and hears that the target has gone', () => {
    const p = flight('clear', 2, Infinity).chase(), ids = said(p);
    expect(p.intercept.phase).toBe('over');
    expect(ids[0]).toBe('c.takeover');
    expect(ids).toContain('c.altitude');
    expect(ids.filter((id) => id === 'c.altitude' || id === 'c.heading' || id === 'c.speed').length).toBeLessThan(18);
    for (let i = 0; i < 120; i++) { p.intercept.step(1 / 120, p.radio); p.radio.step(1 / 120); }
    expect(p.radio.gc.channel.has('c.gone')).toBe(true);
    expect(p.intercept.cues(p.radio)).toBeNull();
  }, 60_000);
});
