/** Touching the sea or a lagoon is a crash, with the gear down or up. */
import { describe, expect, it } from 'vitest';
import { MIG29A } from '../../src/data/aircraft';
import { fromRunway, MAP } from '../../src/data/map';
import { Simulation } from '../../src/sim/Simulation';
import { neutralFrame } from '../../src/input/PilotInput';
import { heightAt } from '../../src/world/heightfield';
import { hudFromSim } from '../../src/app/hudData';

const DT = 1 / 120;
/** The aircraft `clear` m above the ground at (x, z), wheels or belly lowest, flying level at 75 m/s and sinking at 1 m/s. */
function lowOver(x: number, z: number, gearDown: boolean, clear: number): Simulation {
  const sim = new Simulation(MIG29A, MAP, heightAt, 'runway');
  const a = sim.aircraft;
  const { dir } = sim.runwayFrame();
  a.gear.setDown(gearDown);
  a.position.set(x, heightAt(x, z) - MIG29A.gear.left[1] + clear, z);
  a.velocity.copy(dir).multiplyScalar(75).setY(-1);
  return sim;
}
const run = (sim: Simulation, s: number) => {
  for (let t = 0; t < s; t += DT) sim.step(DT, neutralFrame());
};
const SEA = [6000, 0] as const; // Arkona Basin
const LAGOON = fromRunway(-3000, 0); // on the approach to runway 07

describe('water', () => {
  it('is a crash with the gear down, at sea and in the lagoon', () => {
    for (const [x, z] of [SEA, LAGOON]) {
      expect(heightAt(x, z)).toBe(0);
      const sim = lowOver(x, z, true, 0.3);
      expect(sim.aircraft.crashed).toBeNull();
      run(sim, 2);
      expect(sim.aircraft.crashed).toBe('Crashed into the water');
      expect(hudFromSim(sim, false).message).toContain('Crashed into the water');
    }
  });

  it('is a crash with the gear up', () => {
    const sim = lowOver(...SEA, false, 0.3);
    run(sim, 4);
    expect(sim.aircraft.crashed).toBe('Crashed into the water');
  });

  it('does nothing to an aircraft just above it', () => {
    const sim = lowOver(...SEA, true, 5);
    run(sim, 0.5);
    expect(sim.aircraft.crashed).toBeNull();
  });

  it('does not reach the airfield: the same landing on the runway is no crash', () => {
    const sim = lowOver(...fromRunway(0, 0), true, 0.3);
    run(sim, 2);
    expect(sim.aircraft.crashed).toBeNull();
    expect(sim.aircraft.weightOnWheels).toBe(true);
  });
});
