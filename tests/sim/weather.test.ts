/** Wind, gusts, turbulence and wet ground. */
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { MIG29A } from '../../src/data/aircraft';
import { MAP, toRunway } from '../../src/data/map';
import { AIR, WEATHERS, type Weather } from '../../src/data/weather';
import { neutralFrame, type ControlFrame } from '../../src/input/PilotInput';
import { AirMass, windShare } from '../../src/sim/AirMass';
import { ProcedurePilot } from './ProcedurePilot';
import { Simulation, type StartKind } from '../../src/sim/Simulation';
import { DEG, KMH } from '../../src/sim/units';
import { heightAt } from '../../src/world/heightfield';

const DT = 1 / 120;
const WINDY: Weather[] = ['scattered', 'overcast', 'rain', 'storm'];
const make = (kind: StartKind, weather: Weather, seed = 1): Simulation => {
  const sim = new Simulation(MIG29A, MAP, heightAt, 'cold');
  sim.start(kind, weather, seed);
  return sim;
};
const run = (sim: Simulation, seconds: number, c: Partial<ControlFrame> = {}, each: () => void = () => {}): void => {
  for (let t = 0; t < seconds; t += DT) { sim.step(DT, { ...neutralFrame(), ...c }); each(); }
};
/** Steady wind: the same air without gusts and bumps. */
const steady = (sim: Simulation): void => { (sim.aircraft.weather as { step: unknown }).step = () => {}; };

describe('wind', () => {
  it('has the table value at 300 m, is weaker near the ground and moderately stronger aloft', () => {
    expect(windShare(300)).toBeCloseTo(1);
    const h = [0, 10, 50, 150, 300, 1000, 5000, 12000].map(windShare);
    expect(h).toEqual([...h].sort((a, b) => a - b));
    expect(h[0]).toBeGreaterThan(0.4);
    expect(h[0]).toBeLessThan(0.7);
    expect(h.at(-1)).toBeLessThanOrEqual(1.5);
  });

  it('blows about 40 degrees off runway 07 with a headwind part, at the speeds of the plan', () => {
    const { dir } = make('runway', 'clear').runwayFrame();
    for (const w of WINDY) {
      const air = new AirMass(w, MAP.runway.heading_deg, 3);
      air.settle(300);
      expect(air.speed).toBeCloseTo(WEATHERS[w].sim.wind_mps);
      expect(Math.acos(-air.velocity.dot(dir) / air.speed) / DEG).toBeCloseTo(40);
    }
  });

  it('gusts to about the figure of the table, is repeatable from its seed, and never jolts', () => {
    for (const w of WINDY) {
      const { wind_mps, gust_mps } = WEATHERS[w].sim;
      const a = new AirMass(w, 70, 5), b = new AirMass(w, 70, 5), c = new AirMass(w, 70, 6);
      for (const x of [a, b, c]) x.settle(300);
      const last = a.velocity.clone();
      let sum = 0, n = 0, over = 0, jump = 0, differs = false, same = true;
      for (let t = 0; t < 1200; t += DT) {
        for (const x of [a, b, c]) x.step(DT, 300, 300, 90);
        same &&= a.velocity.equals(b.velocity);
        differs ||= !a.velocity.equals(c.velocity);
        jump = Math.max(jump, a.velocity.distanceTo(last));
        last.copy(a.velocity);
        sum += a.speed; n++; over += a.speed > gust_mps ? 1 : 0;
      }
      expect([same, differs]).toEqual([true, true]);
      expect(sum / n, w).toBeGreaterThan(wind_mps * 0.85);
      expect(sum / n, w).toBeLessThan(wind_mps * 1.15);
      expect(over / n, w).toBeGreaterThan(0.001);
      expect(over / n, w).toBeLessThan(0.12);
      expect(jump, w).toBeLessThan(0.12); // m/s in one step of 1/120 s
    }
  }, 30_000);

  it('is calm above the clouds, with a steady wind left', () => {
    const spread = (altitude: number): number => {
      const air = new AirMass('storm', 70, 2);
      air.settle(altitude);
      let lo = Infinity, hi = -Infinity;
      for (let t = 0; t < 300; t += DT) { air.step(DT, altitude, altitude, 200); lo = Math.min(lo, air.velocity.y); hi = Math.max(hi, air.velocity.y); }
      expect(air.speed).toBeGreaterThan(10);
      return hi - lo;
    };
    expect(spread(9800)).toBeLessThan(0.15 * spread(4000));
  });

  it('carries a trimmed aircraft along with its airspeed unchanged', () => {
    const still = make('airborne', 'clear'), windy = make('airborne', 'rain');
    steady(windy);
    const wind = windy.aircraft.weather.velocity.clone();
    const [a, b] = [still.aircraft, windy.aircraft], from = b.position.clone().sub(a.position);
    expect(b.tas).toBeCloseTo(a.tas, 6);
    for (const s of [still, windy]) run(s, 60);
    expect(Math.abs(b.ias - a.ias)).toBeLessThan(0.2);
    expect(Math.abs(b.beta)).toBeLessThan(0.001);
    const drift = b.position.clone().sub(a.position).sub(from);
    expect(drift.x).toBeCloseTo(wind.x * 60, -0.7);
    expect(drift.z).toBeCloseTo(wind.z * 60, -0.7);
    expect(drift.length()).toBeGreaterThan(400);
  });

  it('starts in the air with the same airspeed in every weather', () => {
    const { ias } = make('airborne', 'clear').aircraft;
    for (const w of WINDY) expect(make('airborne', w).aircraft.ias).toBeCloseTo(ias, 6);
  });
});

describe('parked in the storm', () => {
  it.each(['cold', 'apron'] as const)('%s: stands still on its chocks for 60 s', (kind) => {
    const sim = make(kind, 'storm', 4), a = sim.aircraft;
    run(sim, 2);
    const at = a.position.clone(), q = a.orientation.clone(), last = at.clone();
    let far = 0, turn = 0, shake = 0;
    run(sim, 60, {}, () => {
      far = Math.max(far, a.position.distanceTo(at));
      turn = Math.max(turn, a.orientation.angleTo(q));
      shake = Math.max(shake, a.position.distanceTo(last) / DT);
      last.copy(a.position);
    });
    expect(a.crashed).toBeNull();
    expect(far).toBeLessThan(0.005);
    expect(turn / DEG).toBeLessThan(0.1);
    expect(shake).toBeLessThan(0.01); // m/s
  });

  it('stands still on the runway with the brakes on', () => {
    const sim = make('runway', 'storm', 9), a = sim.aircraft;
    run(sim, 2, { brake: 1 });
    const at = a.position.clone();
    run(sim, 60, { brake: 1 });
    expect(a.position.distanceTo(at)).toBeLessThan(0.01);
  });
});

describe('cold start in the storm', () => {
  it('goes through the checklist as in clear weather', () => {
    const p = new ProcedurePilot('cold');
    p.sim.start('cold', 'storm', 3);
    const done = p.runPhases(['prep', 'start', 'afterStart']);
    expect(done.filter((r) => !r.done)).toEqual([]);
    expect(p.ac.engines.every((e) => e.lit)).toBe(true);
  }, 30_000);
});

describe('wet runway', () => {
  /** From 200 km/h with the brakes on, no chute, idle; no wind in either, so that only the ground differs. */
  const stop = (weather: Weather): number => {
    const sim = make('runway', weather), a = sim.aircraft;
    steady(sim);
    a.weather.velocity.set(0, 0, 0);
    a.velocity.copy(sim.runwayFrame().dir).multiplyScalar(200 * KMH);
    const from = a.position.clone();
    for (let i = 0; i < 120 * 90 && Math.hypot(a.velocity.x, a.velocity.z) > 0.5; i++) sim.step(DT, { ...neutralFrame(), brake: 1 });
    expect(a.crashed).toBeNull();
    return a.position.distanceTo(from);
  };
  it('needs a longer way to stop, by about the loss of grip', () => {
    const dry = stop('clear'), wet = stop('rain');
    expect(wet / dry).toBeGreaterThan(1.3);
    expect(wet / dry).toBeLessThan(1 / WEATHER_BRAKE + 0.2);
  });

  it('still steers at taxi speed', () => {
    const sim = make('runway', 'rain'), a = sim.aircraft, h0 = a.heading();
    a.velocity.copy(sim.runwayFrame().dir).multiplyScalar(20 * KMH);
    run(sim, 4, { yaw: 1 });
    expect(Math.abs(a.heading() - h0) / DEG).toBeGreaterThan(40);
  });
});
const WEATHER_BRAKE = 0.6;

describe('separation', () => {
  it('gives a flight in clear weather still air', () => {
    const a = make('runway', 'clear').aircraft;
    expect(a.weather.still).toBe(true);
    expect(a.airVelocity(new Vector3()).equals(a.velocity)).toBe(true);
    expect(AIR.off_runway_deg).toBe(40);
    expect(toRunway(a.position.x, a.position.z).along).toBeLessThan(0);
  });
});
