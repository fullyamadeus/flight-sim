import { describe, expect, it } from 'vitest';
import { Box3, Vector3 } from 'three';
import { MIG29A } from '../../src/data/aircraft';
import { MAP } from '../../src/data/map';
import { Simulation } from '../../src/sim/Simulation';
import { Checklist, type ProbeRoot } from '../../src/sim/Checklist';
import { neutralFrame } from '../../src/input/PilotInput';
import { createStandMarker } from '../../src/world/Airfield';
import { heightAt } from '../../src/world/heightfield';

const DT = 1 / 120;

/** Rolls east along the lead-in line and brakes to a stop from `x0`; returns the checklist step reached. */
function taxiIn(x0: number) {
  const sim = new Simulation(MIG29A, MAP, heightAt, 'apron');
  const a = sim.aircraft;
  a.sys.ext.chocks = false;
  a.position.x = x0;
  a.orientation.setFromAxisAngle(new Vector3(0, 1, 0), -Math.PI / 2);
  a.velocity.set(5, 0, 0);
  const root: ProbeRoot = { sw: a.sys.sw.pos, sys: a.sys, ac: a, sim };
  const list = new Checklist();
  list.jumpToStep('taxiBack');
  const whileMoving: (string | undefined)[] = [];
  for (let t = 0; t < 8; t += DT) {
    sim.step(DT, { ...neutralFrame(), brake: t > 1 ? 1 : 0 });
    list.update(root);
    if (t < 1) whileMoving.push(list.current?.id);
  }
  expect(a.crashed).toBeNull();
  expect(new Set(whileMoving)).toEqual(new Set(['taxiBack']));
  return list.current?.id;
}

describe('aircraft stand', () => {
  const [x, z] = MAP.starts.cold.position;

  it('completes the taxi-back step when stopped in the marked box, not elsewhere on the apron', () => {
    expect(taxiIn(x - 8)).toBe('chocksBack');
    expect(taxiIn(x - 120)).toBe('taxiBack');
  });

  it('is marked where the checklist wants the aircraft, cheaply', () => {
    const marker = createStandMarker();
    const p = marker.geometry.getAttribute('position');
    // The flags stand around the stopping point.
    const flags = new Box3();
    const v = new Vector3();
    for (let i = 0; i < p.count; i++) if (v.fromBufferAttribute(p, i).y > 1) flags.expandByPoint(v);
    flags.getCenter(v);
    expect(v.x + MAP.runway.centre[0]).toBeCloseTo(x, 3);
    expect(v.z + MAP.runway.centre[1]).toBeCloseTo(z, 3);
    expect((marker.geometry.index?.count ?? p.count) / 3).toBeLessThan(200);
  });
});
