/** The warning burst of the cannon (M6.3e). */
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FlightSession, SIM_DT } from '../src/app/FlightSession';
import { DEFAULT_OPTIONS, TRIALS, type FlightOptions } from '../src/app/sandbox';
import { rattleWave } from '../src/audio/rattle';
import { MIG29A } from '../src/data/aircraft';
import { GSH301, GSH301_RAW } from '../src/data/cannon';
import { MAP } from '../src/data/map';
import { checkSources } from '../src/data/sourced';
import { DEFAULT_BINDINGS } from '../src/input/bindings';
import { PRESET_NAMES, preset } from '../src/Graphics';
import { CannonBurst } from '../src/render/CannonBurst';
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

describe('flash and lights', () => {
  const { show } = GSH301;
  it('the lights leave the left wing root and fly straight ahead until they have burnt out', () => {
    const f = new Flight(), a = f.s.sim.aircraft;
    f.s.keyboard.keyDown('Quote'); f.s.step(SIM_DT); f.s.keyboard.keyUp('Quote');
    expect(f.gun.lights).toHaveLength(1);
    const l = f.gun.lights[0]!, body = l.from.clone().sub(a.position).applyQuaternion(a.orientation.clone().invert());
    expect(body.x).toBeLessThan(-0.7);
    expect(body.length()).toBeLessThan(8);
    const own = l.velocity.clone().sub(a.velocity), nose = new Vector3(0, 0, -1).applyQuaternion(a.orientation);
    expect(own.length()).toBeCloseTo(show.speed_mps, -1);
    expect(own.normalize().dot(nose)).toBeGreaterThan(0.9999);
    f.run(show.burn_s - 0.1);
    expect(f.gun.lights).toHaveLength(1);
    f.run(0.2);
    expect(f.gun.lights).toHaveLength(0);
  });
  it('a restart or a crash leaves none in the air', () => {
    const f = new Flight().hold(0.5);
    expect(f.gun.lights.length).toBeGreaterThan(3);
    f.s.restart();
    expect(f.gun.lights).toHaveLength(0);
    f.hold(0.5).s.sim.aircraft.crashed = 'test';
    expect(f.run(0.1).gun.lights).toHaveLength(0);
  });
  it.each(PRESET_NAMES)('%s: nothing before and after, every light has its place during the longest burst', (name) => {
    const q = preset(name).weapons.burst, b = new CannonBurst(q), f = new Flight();
    const draw = () => b.lay(f.s.weapons!, f.s.sim.aircraft, 1);
    expect(draw()).toBe(false);
    f.s.keyboard.keyDown('Quote');
    let most = 0;
    f.run(show.burn_s + 1, () => {
      expect(draw()).toBe(true);
      const wanted = q.flash + q.layers * f.gun.lights.filter((l) => l.n % q.every === 0).length;
      expect(b.used).toBe(wanted);
      most = Math.max(most, b.used);
    });
    expect(most).toBeGreaterThan(q.flash + 5);
    expect(b.smoke.mesh.geometry.instanceCount! * 2).toBeLessThan(200); // triangles
    expect(b.group.children).toHaveLength(1); // draw calls
    f.s.keyboard.keyUp('Quote');
    f.run(show.burn_s + 0.1);
    expect(draw()).toBe(false);
  });
  it('is richer on the higher presets', () => {
    const n = PRESET_NAMES.map((p) => new CannonBurst(preset(p).weapons.burst).smoke.mesh.geometry.instanceCount!);
    expect(n[1]).toBeGreaterThan(n[0]!);
    expect(n[2]).toBeGreaterThan(n[1]!);
  });
  it('a burst glows without a gap instead of flickering', () => {
    expect(show.flash_s).toBeGreaterThan(60 / GSH301.rate_rpm + 1 / 60);
  });
});

describe('sound', () => {
  it('begins and stops with the burst, also when it is empty, after a crash and with a restart', () => {
    const f = new Flight(), heard: boolean[] = [];
    f.s.onCannon = (on) => heard.push(on);
    f.hold(0.5);
    expect(heard).toEqual([true, false]);
    f.s.keyboard.keyDown('Quote');
    f.run(7);
    expect(f.gun.rounds).toBe(0);
    expect(heard).toEqual([true, false, true, false]);
    f.s.restart();
    f.s.keyboard.keyDown('Quote'); // Restart lets go of every key
    f.run(0.1);
    expect(heard.at(-1)).toBe(true);
    f.s.restart();
    expect(heard.at(-1)).toBe(false);
    f.s.keyboard.keyDown('Quote');
    f.run(0.1);
    expect(heard.at(-1)).toBe(true);
    f.s.sim.aircraft.crashed = 'test';
    f.run(0.1);
    expect(heard.at(-1)).toBe(false);
  });
  it('has one blow for every round and joins onto itself', () => {
    const rate = 48000, w = rattleWave(rate, GSH301.rate_rpm), every = (60 / GSH301.rate_rpm) * rate;
    expect(w.every((v) => Math.abs(v) <= 1)).toBe(true);
    expect(w.length / every).toBeCloseTo(10, 5);
    const loud = (from: number) => Math.hypot(...w.subarray(from, from + every / 8));
    for (let k = 0; k < 10; k++) expect(loud(k * every), `round ${k}`).toBeGreaterThan(2 * loud((k + 0.8) * every));
    expect(Math.abs(w[0]! - w.at(-1)!)).toBeLessThan(0.1);
  });
});

describe('line of fire', () => {
  const near = TRIALS.find((t) => t.options.radarOn)!.options;
  /** The player `behind` metres behind the target and `right` metres beside its track, level, on its course. */
  const at = (behind: number, right = 0, turned = 0) => {
    const f = new Flight(near), t = f.s.intercept!.intruder, a = f.s.sim.aircraft;
    const place = () => {
      const s = Math.sin(t.heading), c = Math.cos(t.heading);
      a.position.set(t.position.x - s * behind + c * right, t.position.y, t.position.z + c * behind + s * right);
      a.velocity.copy(t.velocity);
      a.orientation.setFromAxisAngle(new Vector3(0, 1, 0), -t.heading - turned);
    };
    place();
    f.run(0.1, place); // the intercept knows its target after its first step
    f.s.keyboard.keyDown('Quote');
    f.run(0.5, place);
    f.s.keyboard.keyUp('Quote');
    return f.run(0.1, place);
  };
  it('a burst at the target counts as an attack', () => {
    for (const m of [100, 300, 1500]) {
      const [b] = at(m).gun.bursts;
      expect(b!.rounds, `${m} m`).toBeGreaterThan(10);
      expect(b!.atTarget, `${m} m`).toBe(b!.rounds);
    }
  });
  it('a burst past it is a warning: beside it, turned away, ahead of it, or from too far', () => {
    for (const [m, right, turned] of [[300, 60, 0], [300, -60, 0], [300, 0, 0.15], [0, 60, 0], [-300, 0, 0], [3000, 0, 0]] as const) {
      const [b] = at(m, right, turned).gun.bursts;
      expect(b!.rounds).toBeGreaterThan(10);
      expect(b!.atTarget, `${m} m behind, ${right} m beside, turned ${turned}`).toBe(0);
    }
  });
  it('one round in the line is enough, and every burst is judged by itself', () => {
    const f = at(300, 0, 0.15), t = f.s.intercept!.intruder;
    f.s.sim.aircraft.orientation.setFromAxisAngle(new Vector3(0, 1, 0), -t.heading);
    f.s.keyboard.keyDown('Quote'); f.s.step(SIM_DT); f.s.keyboard.keyUp('Quote'); f.run(0.1);
    expect(f.gun.bursts.map((b) => b.atTarget)).toEqual([0, 1]);
  });
  it('does nothing to the target', () => {
    const f = at(300);
    expect([f.s.intercept!.destroyed, f.s.intercept!.intruder.struck]).toEqual([false, null]);
    expect(f.s.intercept!.phase).not.toBe('over');
  });
  it('the Sandbox has no target: every burst is one into the air; Restart forgets them', () => {
    const f = new Flight().hold(0.3).hold(0.3);
    expect(f.gun.bursts.map((b) => b.atTarget)).toEqual([0, 0]);
    f.s.restart();
    expect(f.gun.bursts).toHaveLength(0);
  });
});
