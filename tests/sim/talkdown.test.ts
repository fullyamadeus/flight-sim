/** M6.1: a pilot who has only the controller's voice and the instruments lands in the storm. */
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FlightSession, SIM_DT } from '../../src/app/FlightSession';
import { DEFAULT_OPTIONS } from '../../src/app/sandbox';
import { MIG29A } from '../../src/data/aircraft';
import { MAP, fromRunway } from '../../src/data/map';
import type { Weather } from '../../src/data/weather';
import { Simulation } from '../../src/sim/Simulation';
import { DEG } from '../../src/sim/units';
import { heightAt } from '../../src/world/heightfield';
import { snapshot } from '../snapshot';
import { TalkDownPilot } from './TalkDownPilot';

type Place = { along: number; right: number; height: number; heading: number };
const NORTH: Place = { along: -20_000, right: 9_000, height: 2_500, heading: 90 };
const FAR: Place = { along: 45_000, right: -15_000, height: 5_000, heading: 250 };

function approach(weather: Weather, seed: number, at?: Place) {
  const sim = new Simulation(MIG29A, MAP, heightAt);
  sim.start('airborne', weather, seed);
  if (at) {
    const a = sim.aircraft, v = a.velocity.length(), h = at.heading * DEG, [x, z] = fromRunway(at.along, at.right);
    a.position.set(x, at.height, z);
    a.orientation.setFromAxisAngle(new Vector3(0, 1, 0), -h);
    a.velocity.set(Math.sin(h) * v, 0, -Math.cos(h) * v);
  }
  const pilot = new TalkDownPilot(sim, weather);
  return { pilot, r: pilot.land() };
}

function expectLanding({ pilot, r }: ReturnType<typeof approach>): void {
  const rw = MAP.runway;
  expect(r.crashed).toBeNull();
  expect(r.ok).toBe(true);
  expect(Math.abs(r.touchdownAcross)).toBeLessThan(rw.width / 2);
  expect(r.touchdownSink).toBeLessThan(MIG29A.gear.maxSinkRate);
  expect(Math.abs(r.stopAlong)).toBeLessThan(rw.length / 2);
  expect(Math.abs(r.stopAcross)).toBeLessThan(rw.width / 2);
  // Where the controller hands over, the runway is in front of the nose.
  const end = pilot.heard.filter((h) => h.id === 'g.par.end').at(-1)!;
  expect(Math.abs(end.right)).toBeLessThan(75);
  expect(Math.abs(end.above)).toBeLessThan(35);
}

describe('landing by the voice of the controller', () => {
  it.each([1, 2, 3, 4, 5, 6])('storm, from the north, gust seed %i', (seed) => expectLanding(approach('storm', seed, NORTH)), 60_000);
  it.each([7, 8])('storm, from 45 km behind the runway, gust seed %i', (seed) => expectLanding(approach('storm', seed, FAR)), 60_000);
  it('rain, and clear air', () => {
    expectLanding(approach('rain', 3, NORTH));
    expectLanding(approach('clear', 1, NORTH));
  }, 60_000);
  it('takes the airborne start of the Sandbox straight down the glide path', () => {
    const { pilot, r } = approach('clear', 1);
    expect(r.ok).toBe(true);
    expect(pilot.heard.map((h) => h.id).slice(0, 5)).toEqual(['p.par', 'g.par.descend', 'p.par.rb', 'g.par.config', 'g.land.clear']);
    expect(r.time).toBeLessThan(240);
  }, 60_000);
});

describe('talk-down in the Sandbox', () => {
  const session = () => {
    const s = new FlightSession(new Simulation(MIG29A, MAP, heightAt, 'cold'));
    s.begin({ ...DEFAULT_OPTIONS, start: 'airborne', time: 'night', weather: 'storm' }, 5);
    return s;
  };
  const run = (s: FlightSession, t: number): void => { for (let i = 0; i < t / SIM_DT; i++) s.step(SIM_DT); };
  const row = (s: FlightSession) => s.radio.gc.menu().find((i) => i.id === 'par');

  it('is on the radio menu in the air only, and the same row ends it', () => {
    const s = session();
    expect(row(s)?.en).toBe('Request talk-down');
    s.radio.request('par');
    run(s, 20);
    expect(s.radio.gc.talkDown.active).toBe(true);
    expect(row(s)?.en).toBe('Stop the talk-down');
    while (s.radio.gc.asking) run(s, 1);
    s.radio.request('par');
    expect(s.radio.gc.talkDown.active).toBe(false);
    s.begin({ ...DEFAULT_OPTIONS, start: 'cold' }, 5);
    expect(row(s)).toBeUndefined();
  });

  it('ends when the radio is switched off', () => {
    const s = session();
    s.radio.request('par');
    run(s, 10);
    s.sim.aircraft.sys.sw.set('radio', 0);
    run(s, 1);
    expect(s.radio.gc.talkDown.active).toBe(false);
    expect(s.radio.speaking).toBeNull();
  });

  it('only speaks: the flight is the same with and without it', () => {
    const [a, b] = [session(), session()];
    a.radio.request('par');
    run(a, 40);
    run(b, 40);
    expect(snapshot(a.sim)).toEqual(snapshot(b.sim));
  });
});
