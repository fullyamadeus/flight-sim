/** The airspace message in a flight; the zones themselves are checked in map.test.ts. */
import { describe, expect, it } from 'vitest';
import { MIG29A } from '../../src/data/aircraft';
import { MAP } from '../../src/data/map';
import { Simulation } from '../../src/sim/Simulation';
import { neutralFrame } from '../../src/input/PilotInput';
import { heightAt } from '../../src/world/heightfield';
import { hudFromSim } from '../../src/app/hudData';

const DT = 1 / 120;
const at = (lat: number, lon: number): [number, number] => [(lon - 13.3) * 111_320 * Math.cos((55 * Math.PI) / 180), -(lat - 55) * 111_250];
const newSim = () => new Simulation(MIG29A, MAP, heightAt, 'airborne');
/** Flies on, trimmed, and returns each different message seen. */
function fly(sim: Simulation, seconds: number): string[] {
  const seen: string[] = [];
  let last: unknown = null;
  for (let t = 0; t < seconds; t += DT) {
    sim.step(DT, neutralFrame());
    const m = sim.airspace.message;
    if (m && m !== last) seen.push(m.en);
    last = m;
  }
  return seen;
}
const move = (sim: Simulation, lat: number, lon: number) => {
  [sim.aircraft.position.x, sim.aircraft.position.z] = at(lat, lon);
};

describe('airspace message', () => {
  it('says nothing over East Germany and the open sea', () => {
    const sim = newSim();
    expect(fly(sim, 5)).toEqual([]);
    move(sim, 55.0, 13.4);
    expect(fly(sim, 10)).toEqual([]);
  });

  it('warns once on entering Swedish airspace and once on leaving, and does not end the flight', () => {
    const sim = newSim();
    move(sim, 55.2, 13.4);
    expect(fly(sim, 60)).toEqual(['Foreign airspace: Sweden. Turn back.']);
    expect(sim.airspace.message).toBeNull();
    expect(sim.aircraft.crashed).toBeNull();
    move(sim, 55.0, 13.4);
    expect(fly(sim, 30)).toEqual(['You have left foreign airspace.']);
  });

  it('gives way to a crash message', () => {
    const sim = newSim();
    move(sim, 55.2, 13.4);
    fly(sim, 5);
    expect(sim.airspace.message).not.toBeNull();
    sim.aircraft.crashed = 'Crashed: test';
    sim.step(DT, neutralFrame());
    expect(sim.airspace.message).toBeNull();
    expect(hudFromSim(sim, false).message).toContain('Crashed: test');
    expect(fly(sim, 20)).toEqual([]);
  });

  it('forgets everything at a new start', () => {
    const sim = newSim();
    move(sim, 55.2, 13.4);
    fly(sim, 5);
    sim.start('runway');
    expect(sim.airspace.message).toBeNull();
    expect(fly(sim, 5)).toEqual([]);
  });
});
