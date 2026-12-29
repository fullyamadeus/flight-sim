/** The whole intercept with missiles: the pilot sees only HUD and instruments, identifies the target, falls back, locks and fires. */
import { describe, expect, it } from 'vitest';
import { MIG29A } from '../../src/data/aircraft';
import { MAP } from '../../src/data/map';
import { R27R } from '../../src/data/weapon';
import type { Weather } from '../../src/data/weather';
import { Simulation } from '../../src/sim/Simulation';
import { WeaponSystem } from '../../src/weapons/WeaponSystem';
import { heightAt } from '../../src/world/heightfield';
import { CuePilot } from './CuePilot';

const DT = 1 / 120;

function flight(weather: Weather, seed: number, start: 'full' | 'near', radarOn = false, hold = 0) {
  const sim = new Simulation(MIG29A, MAP, heightAt, 'runway'), w = new WeaponSystem(sim, R27R);
  sim.start(start === 'near' ? 'airborne' : 'runway', weather, seed, w.stores());
  w.setReady(radarOn);
  const p = new CuePilot(sim, weather, start, seed), done = { reached: 0, radar: 0, lock: 0, shot: 0, distance: 0, inTime: false, minIas: Infinity };
  let t = 0, close = 0, wait = 0;
  p.chase(1700, 1000, () => {
    t += DT;
    const c = { radar: false, radarLock: false, fire: false }, i = p.intercept;
    if (p.reached < Infinity) { done.reached ||= t; close += DT; }
    // 30 s beside it for the identification, then the radar.
    if (!radarOn && close > 30 && !done.radar) { c.radar = true; done.radar = t; }
    if (w.radar.state === 'search' && w.radar.contact && (wait += DT) > 1) { c.radarLock = true; wait = 0; }
    if (w.radar.state === 'lock') done.lock ||= t;
    c.fire = t > hold && w.permitted && w.radar.contact!.distance > 2300;
    w.step(DT, c, i.intruder, !!i.cues(p.radio));
    i.guidance.firing = w.radar.transmitting;
    if (done.radar) done.minIas = Math.min(done.minIas, sim.aircraft.ias * 3.6);
    if (w.missiles < 2 && !done.shot) {
      done.shot = t; done.distance = w.radar.contact!.distance; done.inTime = i.phase === 'guiding' && i.entered;
    }
    if (done.shot) i.phase = 'over'; // ends the chase
  });
  return { p, w, ...done };
}

describe('intercept with missiles', () => {
  it.each([[1], [2], [3]])('storm, seed %i, from the runway: fires inside the launch zone before the target has left', (seed) => {
    const f = flight('storm', seed, 'full');
    const { intruder } = f.p.intercept;
    let left = 0;
    while (MAP.airspace.at(intruder.position.x, intruder.position.z)?.friendly) { intruder.step(0.1); left += 0.1; }
    expect(left).toBeGreaterThan(30); // a second missile is still possible
    expect(f.p.sim.aircraft.crashed).toBeNull();
    expect(f.p.nearest).toBeLessThan(500);
    expect(f.inTime).toBe(true);
    expect(f.w.missiles).toBe(1);
    expect(f.distance).toBeGreaterThan(R27R.launch.zone_km[0] * 1000);
    expect(f.shot - f.radar).toBeLessThan(180);
    expect(f.minIas).toBeGreaterThan(300);
  }, 90_000);

  it('the radar trial: the cues hold him about 3 km behind the target, never at 300 m', () => {
    const f = flight('storm', 2, 'near', true, 300);
    expect(f.inTime).toBe(true);
    expect(f.p.nearest).toBeGreaterThan(2000);
    expect(f.distance).toBeLessThan(4000);
  }, 90_000);
});
