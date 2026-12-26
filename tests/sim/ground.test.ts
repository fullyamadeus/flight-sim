import { describe, expect, it } from 'vitest';
import { MIG29A } from '../../src/data/aircraft';
import { MAP } from '../../src/data/map';
import { Simulation } from '../../src/sim/Simulation';
import { neutralFrame, ControlFrame } from '../../src/input/PilotInput';
import { heightAt } from '../../src/world/heightfield';
import { G0, KT, DEG } from '../../src/sim/units';
import { atmosphere, tasFromCas } from '../../src/sim/atmosphere';
import { trimLevel } from '../../src/sim/trim';

const DT = 1 / 120;
const newSim = () => new Simulation(MIG29A, MAP, heightAt);
function run(sim: Simulation, seconds: number, f: ControlFrame | ((t: number) => ControlFrame)): void {
  for (let i = 0; i < seconds * 120; i++) sim.step(DT, typeof f === 'function' ? f(i * DT) : f);
}

describe('on the runway', () => {
  it('rests on its three wheels with the weight shared sensibly and the nozzles clear', () => {
    const sim = newSim();
    const a = sim.aircraft;
    const loads = sim.ground.load;
    const total = loads[0] + loads[1] + loads[2];
    expect(total / (a.mass * G0)).toBeCloseTo(1, 1);
    expect(loads[0] / total).toBeGreaterThan(0.1);
    expect(loads[0] / total).toBeLessThan(0.25);
    expect(a.weightOnWheels).toBe(true);
    expect(Math.abs(a.pitch())).toBeLessThan(1.5 * DEG);
    // Tail clearance: angle from the main wheel contact to the nozzle point.
    const g = MIG29A.gear.left;
    const tail = MIG29A.contacts.points[MIG29A.contacts.tailIndex];
    const comp = sim.ground.compression[1];
    // The nozzles must clear the DCS maximum touchdown attitude (13° AOA).
    expect(Math.atan2(tail[1] - (g[1] + comp), tail[2] - g[2]) / DEG).toBeGreaterThan(13);
  });

  it('brakes hold the aircraft at full dry thrust (DCS run-up procedure)', () => {
    const sim = newSim();
    const p0 = sim.aircraft.position.clone();
    const f = neutralFrame();
    f.brake = 1;
    f.throttleUp = 1;
    run(sim, 10, f);
    expect(sim.aircraft.engines[0].rpm).toBeGreaterThan(0.99);
    expect(sim.aircraft.position.distanceTo(p0)).toBeLessThan(2);
    expect(sim.aircraft.pitch()).toBeLessThan(0); // nose dips on the brakes
  });

  it('steers with the pedals at taxi speed', () => {
    const sim = newSim();
    const f = neutralFrame();
    run(sim, 6, (t) => ({ ...f, throttleUp: t < 0.6 ? 1 : 0, throttleDown: t > 3 ? 1 : 0 }));
    expect(sim.aircraft.velocity.length()).toBeGreaterThan(2);
    run(sim, 1, { ...f, yaw: 1 });
    expect(sim.aircraft.rates.z).toBeGreaterThan(0.1); // yawing right
    run(sim, 1, { ...f, yaw: -1 });
    expect(sim.aircraft.rates.z).toBeLessThan(-0.1);
    expect(sim.aircraft.crashed).toBeNull();
  });

  it('refuses to raise the gear with weight on wheels', () => {
    const sim = newSim();
    run(sim, 0.1, { ...neutralFrame(), gear: true });
    expect(sim.aircraft.gear.state).toBe('down');
  });

  it('stops faster with the chute and brakes than rolling free', () => {
    const stopDistance = (chute: boolean, brakes: boolean): number => {
      const sim = newSim();
      const a = sim.aircraft;
      a.velocity.copy(sim.runwayFrame().dir).multiplyScalar(75); // ~145 kt along the runway heading
      const p0 = a.position.clone();
      let first = true;
      run(sim, 90, () => {
        const f = { ...neutralFrame(), chute: chute && first, brake: brakes && a.ias < 115 * KT ? 1 : 0 };
        first = false;
        return f;
      });
      return a.position.distanceTo(p0);
    };
    const free = stopDistance(false, false);
    const both = stopDistance(true, true);
    expect(both).toBeLessThan(free * 0.5);
    expect(both).toBeLessThan(1200);
  });

  it('tears the chute off above 175 kt (DCS)', () => {
    const sim = newSim();
    sim.aircraft.velocity.copy(sim.runwayFrame().dir).multiplyScalar(185 * KT);
    run(sim, 0.5, (t) => ({ ...neutralFrame(), chute: t < DT }));
    expect(sim.aircraft.chute.state).toBe('failed');
  });
});

describe('crash detection', () => {
  function approach(sink: number, gearDown: boolean) {
    const sim = newSim();
    sim.start('airborne');
    const a = sim.aircraft;
    // Place it just above the runway threshold, descending.
    const { threshold, dir, elevation } = sim.runwayFrame();
    a.position.copy(threshold).addScaledVector(dir, 500);
    // Wheels (or belly, gear up) 0.3 m above the runway.
    a.position.y = elevation + 0.3 - (gearDown ? MIG29A.gear.left[1] : MIG29A.contacts.points[2][1]);
    a.gear.setDown(gearDown);
    a.flaps.setImmediate('landing');
    a.heightAboveGround = 0.3;
    trimLevel(a, tasFromCas(140 * KT, atmosphere(a.position.y)));
    a.velocity.y = -sink;
    return sim;
  }

  it('accepts a normal touchdown', () => {
    const sim = approach(1.5, true);
    run(sim, 5, { ...neutralFrame(), throttleDown: 1 });
    expect(sim.aircraft.crashed).toBeNull();
    expect(sim.aircraft.weightOnWheels).toBe(true);
    expect(sim.ground.touchdowns).toBeGreaterThan(0);
  });

  it('collapses the gear on a very hard landing', () => {
    const sim = approach(6, true);
    run(sim, 3, neutralFrame());
    expect(sim.aircraft.crashed).toMatch(/gear collapsed/);
  });

  it('ends the flight when landing with the gear up', () => {
    const sim = approach(1.5, false);
    run(sim, 5, { ...neutralFrame(), throttleDown: 1 });
    expect(sim.aircraft.crashed).toMatch(/gear up/);
  });

  it('ends the flight on hitting the ground nose first', () => {
    const sim = newSim();
    sim.start('airborne');
    run(sim, 30, { ...neutralFrame(), pitch: -0.6 });
    expect(sim.aircraft.crashed).toMatch(/hit the ground/);
    const p = sim.aircraft.position.clone();
    run(sim, 1, neutralFrame());
    expect(sim.aircraft.position.distanceTo(p)).toBe(0); // frozen after the crash
  });

  it('reset after a crash gives a fresh aircraft on the runway', () => {
    const sim = newSim();
    sim.aircraft.crashed = 'test';
    sim.reset();
    expect(sim.aircraft.crashed).toBeNull();
    expect(sim.aircraft.weightOnWheels).toBe(true);
    expect(sim.aircraft.velocity.length()).toBeLessThan(0.1);
  });
});
