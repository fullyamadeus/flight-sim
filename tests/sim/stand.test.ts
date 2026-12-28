import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { MIG29A } from '../../src/data/aircraft';
import { MAP } from '../../src/data/map';
import { Simulation } from '../../src/sim/Simulation';
import { Checklist, type ProbeRoot } from '../../src/sim/Checklist';
import { neutralFrame } from '../../src/input/PilotInput';
import { DEG } from '../../src/sim/units';
import { heightAt } from '../../src/world/heightfield';

const DT = 1 / 120;

/** Rolls along `heading` from (x, z) and brakes to a stop; returns the checklist step reached. */
function taxiIn(x: number, z: number, heading: number) {
  const sim = new Simulation(MIG29A, MAP, heightAt, 'apron');
  const a = sim.aircraft;
  a.sys.ext.chocks = false;
  a.position.x = x;
  a.position.z = z;
  a.orientation.setFromAxisAngle(new Vector3(0, 1, 0), -heading * DEG);
  a.velocity.set(Math.sin(heading * DEG), 0, -Math.cos(heading * DEG)).multiplyScalar(5);
  const root: ProbeRoot = { sw: a.sys.sw.pos, sys: a.sys, ac: a, sim, gc: {} };
  const list = new Checklist();
  list.jumpToStep('taxiBack');
  const whileMoving: (string | undefined)[] = [];
  for (let t = 0; t < 8; t += DT) {
    sim.step(DT, { ...neutralFrame(), brake: t > 1 ? 1 : 0 });
    list.update(root);
    if (t < 1) whileMoving.push(list.current?.id);
  }
  expect(a.crashed).toBeNull();
  expect(sim.ground.onPaved).toBe(true);
  expect(new Set(whileMoving)).toEqual(new Set(['taxiBack']));
  return list.current?.id;
}

describe('aircraft stand', () => {
  const { position: [x, z], heading_deg } = MAP.starts.cold;
  const { stand } = MAP.airfield.layout.starts;
  const route = MAP.airfield.layout.taxiRoute07;

  it('is the stand of the airfield data, where the cold and the quick start begin', () => {
    expect([x - MAP.airfield.position[0], z - MAP.airfield.position[1]]).toEqual([expect.closeTo(stand.x, 6), expect.closeTo(stand.z, 6)]);
    for (const kind of ['cold', 'apron'] as const) {
      const a = new Simulation(MIG29A, MAP, heightAt, kind).aircraft;
      expect(Math.hypot(a.position.x - x, a.position.z - z)).toBeLessThan(0.1);
      expect((a.heading() / DEG + 360) % 360).toBeCloseTo(heading_deg, 1);
    }
  });

  it('completes the taxi-back step when stopped on the stand, not elsewhere on the taxiway', () => {
    // Back in, facing the shelter: from 8 m short of the stand.
    const back = heading_deg - 180;
    expect(taxiIn(x - 8 * Math.sin(back * DEG), z + 8 * Math.cos(back * DEG), back)).toBe('chocksBack');
    // About 120 m away, on the taxiway.
    const [[ax, az], [bx, bz]] = [route[3], route[4]];
    const [ox, oz] = MAP.airfield.position;
    const d = Math.hypot(bx - ax, bz - az);
    const [px, pz] = [ax + ((bx - ax) * 60) / d, az + ((bz - az) * 60) / d];
    expect(Math.hypot(px - stand.x, pz - stand.z)).toBeGreaterThan(100);
    expect(taxiIn(ox + px, oz + pz, Math.atan2(bx - ax, -(bz - az)) / DEG)).toBe('taxiBack');
  });
});
