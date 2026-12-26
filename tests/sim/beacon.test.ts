import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FloatingOrigin } from '../../src/core/FloatingOrigin';
import { MIG29A } from '../../src/data/aircraft';
import { COCKPIT } from '../../src/data/cockpit';
import { MAP } from '../../src/data/map';
import { Instruments, litLamps } from '../../src/render/cockpit/instruments';
import { beaconRange, receiveBeacon } from '../../src/sim/Beacon';
import { Simulation } from '../../src/sim/Simulation';
import { heightAt } from '../../src/world/heightfield';
import { ProcedurePilot } from './ProcedurePilot';

const RAD = Math.PI / 180;
const [BX, BZ] = MAP.beacon.position;
const sim = new Simulation(MIG29A, MAP, heightAt, 'runway');

/** Puts the aircraft `distance` metres from the beacon, seen from it in direction `from_deg`, at a height above the sea. */
function put(from_deg: number, distance: number, height: number, heading_deg = 0): void {
  const { aircraft: a } = sim;
  a.position.set(BX + Math.sin(from_deg * RAD) * distance, height, BZ - Math.cos(from_deg * RAD) * distance);
  a.orientation.setFromAxisAngle(new Vector3(0, 1, 0), -heading_deg * RAD);
}
const read = (i: Instruments): Record<string, number> => {
  const out: Record<string, number> = {};
  i.update(sim, (k, v) => (out[k] = v));
  return out;
};
const off = (a: number, b: number): number => Math.abs(((((a - b) % 360) + 540) % 360) - 180);

describe('Damgarten beacon', () => {
  it('needle and distance agree with the true position from sixteen directions, near and far, on any heading', () => {
    const i = new Instruments();
    for (const [distance, height] of [[2000, 300], [15_000, 1000], [80_000, 3000], [200_000, 8000]] as const)
      for (let from = 0; from < 360; from += 22.5) for (const heading of [0, 71.34, 200, 330]) {
        put(from, distance, height, heading);
        const out = read(i);
        expect(off(out['PNP-72-12/bearing-indicated-deg']! + heading, from + 180), `${from} ${distance} ${heading}`).toBeLessThan(0.01);
        const slant = Math.hypot(distance, height - MAP.beacon.antenna) / 1000;
        expect(Math.abs(i.distance - slant)).toBeLessThanOrEqual(0.5 + 1e-9);
      }
  });

  it('does not depend on the floating origin', () => {
    const origin = new FloatingOrigin(2000), i = new Instruments(), local = new Vector3();
    let moved = 0;
    for (let d = 60_000; d > 1000; d -= 1500) {
      put(250, d, 2000, 70);
      const last = origin.origin.clone();
      origin.update(sim.aircraft.position);
      if (!origin.origin.equals(last)) moved++;
      // What the picture shows, put together again from its own frame.
      origin.toLocal(sim.aircraft.position, local);
      const dx = BX - origin.origin.x - local.x, dz = BZ - origin.origin.z - local.z;
      const out = read(i);
      expect(off(out['PNP-72-12/bearing-indicated-deg']! + 70, Math.atan2(dx, -dz) / RAD)).toBeLessThan(0.01);
      expect(Math.abs(i.distance * 1000 - Math.hypot(dx, dz, 2000 - MAP.beacon.antenna))).toBeLessThanOrEqual(501);
    }
    expect(moved).toBeGreaterThan(10);
  });

  it('is received in line of sight only, and never beyond 250 km', () => {
    const h = MAP.beacon.antenna;
    expect(beaconRange(100, 25)).toBeCloseTo(4120 * 15);
    expect(beaconRange(20_000, 25)).toBe(250_000);
    for (const height of [50, 300, 1000]) {
      const r = beaconRange(height, h);
      put(30, r * 0.99, height);
      expect(receiveBeacon(sim.aircraft, MAP.beacon)).not.toBeNull();
      put(30, r * 1.01, height);
      expect(receiveBeacon(sim.aircraft, MAP.beacon)).toBeNull();
    }
    put(30, 251_000, 18_000);
    expect(receiveBeacon(sim.aircraft, MAP.beacon)).toBeNull();
  });

  it('without reception needle and readout stop, and the flag shows', () => {
    const i = new Instruments(), flag = (): boolean => litLamps(sim, 0, []).own.has('distFlag');
    put(90, 40_000, 2000, 10);
    const last = read(i)['PNP-72-12/bearing-indicated-deg'];
    expect([i.distance, flag()]).toEqual([40, false]);
    put(140, 60_000, 20, 200); // low, elsewhere
    expect(read(i)['PNP-72-12/bearing-indicated-deg']).toBe(last);
    expect([i.distance, flag()]).toEqual([40, true]);
    put(140, 60_000, 4000, 200);
    expect(off(read(i)['PNP-72-12/bearing-indicated-deg']! + 200, 320)).toBeLessThan(0.01);
    expect([i.distance, flag()]).toEqual([60, false]);
  });

  it('needs the navigation system powered, ready and aligned', () => {
    const p = new ProcedurePilot('cold'), got = (): boolean => receiveBeacon(p.ac, p.sim.map.beacon) !== null;
    expect(got()).toBe(false);
    p.runPhases(['prep']);
    expect(p.sys.nav.aligned).toBe(true);
    expect(got()).toBe(true);
    p.sw.set('navOper', 0); p.run(0.1);
    expect(got()).toBe(false);
    p.sw.set('navOper', 1); p.run(0.1);
    expect(got()).toBe(true);
    p.sw.set('nav', 0); p.run(0.1);
    expect(got()).toBe(false);
  }, 20_000);

  it('the course arrow starts along runway 07 in every start', () => {
    for (const k of ['cold', 'apron', 'runway', 'airborne'] as const) expect(new Simulation(MIG29A, MAP, heightAt, k).aircraft.sys.sw.get('hsiCourse')).toBe(MAP.runway.heading_deg);
  });

  it('needle and readout have English tooltips', () => {
    for (const id of ['hsi', 'dist']) expect(COCKPIT.gauges.find((g) => g.id === id)?.tipEn).toBeTruthy();
  });
});
