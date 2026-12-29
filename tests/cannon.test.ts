/** The warning burst of the cannon (M6.3e). */
import { describe, expect, it } from 'vitest';
import { FlightSession, SIM_DT } from '../src/app/FlightSession';
import { DEFAULT_OPTIONS, TRIALS, type FlightOptions } from '../src/app/sandbox';
import { MIG29A } from '../src/data/aircraft';
import { GSH301, GSH301_RAW } from '../src/data/cannon';
import { MAP } from '../src/data/map';
import { checkSources } from '../src/data/sourced';
import { DEFAULT_BINDINGS } from '../src/input/bindings';
import { Simulation } from '../src/sim/Simulation';
import { heightAt } from '../src/world/heightfield';
import { snapshot } from './snapshot';

const SANDBOX: FlightOptions = { ...DEFAULT_OPTIONS, start: 'airborne', weapons: 'r27r' };

class Flight {
  readonly s = new FlightSession(new Simulation(MIG29A, MAP, heightAt, 'cold'));
  constructor(options: FlightOptions = SANDBOX) { this.s.begin(options, 3); }
  get gun() { return this.s.weapons!.cannon; }
  get sw() { return this.s.sim.aircraft.sys.sw; }
  run(seconds: number, each: () => void = () => {}): this {
    for (let n = 0; n < Math.round(seconds / SIM_DT); n++) { this.s.step(SIM_DT); each(); }
    return this;
  }
  hold(seconds: number): this { this.s.keyboard.keyDown('Quote'); this.run(seconds); this.s.keyboard.keyUp('Quote'); return this.run(0.1); }
}

describe('key, switches and rounds', () => {
  it('names a source for every number', () => expect(checkSources(GSH301_RAW)).toEqual([]));
  it('has a key of its own, which fires no missile', () => {
    expect(Object.entries(DEFAULT_BINDINGS).filter(([, a]) => a === 'cannon')).toEqual([['Quote', 'cannon']]);
    const f = new Flight().hold(1);
    expect(f.gun.rounds).toBeLessThan(GSH301.rounds);
    expect(f.s.weapons!.missiles).toBe(2);
  });
  it('fires while the key is held, at its rate, and stops with it', () => {
    const f = new Flight().hold(2);
    expect(GSH301.rounds - f.gun.rounds).toBeGreaterThanOrEqual((GSH301.rate_rpm / 60) * 2 - 1);
    expect(GSH301.rounds - f.gun.rounds).toBeLessThanOrEqual((GSH301.rate_rpm / 60) * 2 + 1);
    const left = f.gun.rounds;
    expect(f.gun.firing).toBe(false);
    expect(f.run(1).gun.rounds).toBe(left);
  });
  it('a tap between two steps is not lost, and quick taps are no faster than holding', () => {
    const f = new Flight();
    f.s.keyboard.keyDown('Quote'); f.s.keyboard.keyUp('Quote');
    expect(f.run(0.1).gun.rounds).toBe(GSH301.rounds - 1);
    for (let i = 0; i < 60; i++) { f.s.keyboard.keyDown('Quote'); f.s.keyboard.keyUp('Quote'); f.s.step(SIM_DT); }
    expect(GSH301.rounds - 1 - f.gun.rounds).toBeLessThanOrEqual((GSH301.rate_rpm / 60) * 0.5 + 1);
  });
  it('is empty after 150 rounds; Restart gives 150 again', () => {
    const f = new Flight();
    f.s.keyboard.keyDown('Quote');
    f.run((GSH301.rounds / GSH301.rate_rpm) * 60 + 0.5);
    expect(f.gun.rounds).toBe(0);
    expect(f.gun.firing).toBe(false);
    f.s.keyboard.keyUp('Quote');
    f.s.restart();
    expect(f.gun.rounds).toBe(150);
  });
  it('needs the WEAPON and ACS switches and power', () => {
    for (const id of ['weapon', 'acs'] as const) {
      const f = new Flight();
      f.sw.pos[id] = 0;
      expect(f.hold(0.5).gun.rounds, id).toBe(150);
      f.sw.pos[id] = 1;
      expect(f.hold(0.5).gun.rounds, id).toBeLessThan(150);
    }
    const f = new Flight({ ...SANDBOX, start: 'cold' });
    Object.assign(f.sw.pos, { weapon: 1, acs: 1 });
    expect(f.hold(0.5).gun.rounds).toBe(150);
  });
  it('stays silent on the ground and after a crash', () => {
    expect(new Flight({ ...SANDBOX, start: 'runway' }).hold(0.5).gun.rounds).toBe(150);
    const f = new Flight();
    f.s.keyboard.keyDown('Quote');
    f.run(0.2);
    expect(f.gun.firing).toBe(true);
    f.s.sim.aircraft.crashed = 'test';
    expect(f.run(0.1).gun.firing).toBe(false);
  });
  it('works in every flight with weapons, and does nothing in one without', () => {
    for (const t of TRIALS.filter((x) => x.options.start === 'airborne')) expect(new Flight(t.options).hold(0.3).gun.rounds, t.label).toBeLessThan(150);
    const o: FlightOptions = { ...SANDBOX, weapons: 'none' };
    expect(snapshot(new Flight(o).hold(1).s.sim)).toEqual(snapshot(new Flight(o).run(1.1).s.sim));
  });
  it('does not act on the flight', () => {
    expect(snapshot(new Flight().hold(1).s.sim)).toEqual(snapshot(new Flight().run(1.1).s.sim));
  });
  it('shows the rounds with the radar silent too', () => {
    const f = new Flight();
    expect(f.run(0.1).s.weapons!.picture()).toMatchObject({ state: 'standby', armed: true, rounds: 150 });
    expect(f.hold(1).s.weapons!.picture()!.rounds).toBe(f.gun.rounds);
  });
});
