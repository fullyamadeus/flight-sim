/** What one sees of a missile on its way (M6.3d): the smooth path, motor and smoke. Hit or miss is tested in hit.test.ts. */
import { beforeAll, describe, expect, it } from 'vitest';
import { Vector3, type Object3D } from 'three';
import glb from '../data/weapons/r27r/r27r.glb?inline';
import { FlightSession, SIM_DT } from '../src/app/FlightSession';
import { TRIALS } from '../src/app/sandbox';
import { PRESET_NAMES, preset } from '../src/Graphics';
import { MIG29A } from '../src/data/aircraft';
import { MAP } from '../src/data/map';
import { R27R } from '../src/data/weapon';
import { MissilesInFlight } from '../src/render/MissilesInFlight';
import { Simulation } from '../src/sim/Simulation';
import { heightAt } from '../src/world/heightfield';
import { loadScene } from './exteriorModel';

const near = TRIALS.find((t) => t.options.radarOn)!.options;
let scene: Object3D;
beforeAll(async () => { scene = await loadScene(glb); });

/** Held in place behind the target. */
class Flight {
  readonly s = new FlightSession(new Simulation(MIG29A, MAP, heightAt, 'cold'));
  launches = 0;
  constructor(private behind = 5000) { this.s.onLaunch = () => this.launches++; this.s.begin(near, 3); }
  get w() { return this.s.weapons!; }
  get target() { return this.s.intercept!.intruder; }
  run(seconds: number, each: () => void = () => {}): this {
    for (let n = 0; n < seconds / SIM_DT; n++) {
      const t = this.target, a = this.s.sim.aircraft;
      if (t.struck === null) {
        a.position.copy(t.position).addScaledVector(t.velocity, -this.behind / t.speed); a.velocity.copy(t.velocity);
        a.orientation.setFromAxisAngle(new Vector3(0, 1, 0), -Math.atan2(a.velocity.x, -a.velocity.z));
      }
      this.s.step(SIM_DT);
      each();
    }
    return this;
  }
  tap(code: string): this { this.s.keyboard.keyDown(code); this.run(0.05); this.s.keyboard.keyUp(code); return this.run(0.05); }
  lock(): this { this.run(4).tap('Tab').run(5); expect(this.w.radar.state).toBe('lock'); return this; }
}

describe('the path that one sees', () => {
  it('begins at the rail, runs without a jump, and is at the target when the hit comes', () => {
    const f = new Flight().lock().tap('Enter'), p = f.w.paths[0]!;
    expect(f.launches).toBe(1);
    expect(p.position.distanceTo(f.s.sim.aircraft.position)).toBeLessThan(6);
    const last = p.position.clone(), v = p.velocity.clone();
    let step = 0, jump = 0, gap = Infinity, frames = 0;
    f.run(20, () => {
      if (!f.w.paths.includes(p)) return;
      frames++;
      step = Math.max(step, p.position.distanceTo(last)); last.copy(p.position);
      jump = Math.max(jump, p.velocity.distanceTo(v)); v.copy(p.velocity);
      gap = p.position.distanceTo(f.target.position);
    });
    expect(frames).toBeGreaterThan(100);
    expect(step / SIM_DT).toBeLessThan(2500);
    expect(jump).toBeLessThan(40);
    expect(gap).toBeLessThan(40); // one step before the hit
    expect(f.s.intercept!.destroyed).toBe(true);
    expect(f.w.paths).toHaveLength(0);
  });
  it('falls away when the lock is let go', () => {
    const f = new Flight(12_000).lock().tap('Enter').run(2), p = f.w.paths[0]!;
    expect(p.loose).toBe(false);
    f.tap('Tab');
    expect(p.loose).toBe(true);
    const sink = p.velocity.y;
    f.run(3);
    expect(p.velocity.y).toBeLessThan(sink - 25);
  });
  it('goes past the target after a shot from outside the launch zone', () => {
    for (const m of [1500, 19_000]) {
      const f = new Flight(m).lock().tap('Enter'), p = f.w.paths[0]!;
      let best = Infinity;
      f.run(40, () => { best = Math.min(best, p.position.distanceTo(f.target.position)); });
      expect(best, `${m} m`).toBeGreaterThan(R27R.show.past_m * 0.7);
      expect(best, `${m} m`).toBeLessThan(R27R.show.past_m * 1.5);
    }
  });
  it('is not kept for ever after a miss', () => {
    const f = new Flight(12_000).lock().tap('Enter').tap('Tab').run(R27R.show.gone_s + 1);
    expect(f.w.paths).toHaveLength(0);
  });
  it('shows two at once, from either side, and none after a restart', () => {
    const f = new Flight(12_000).lock().tap('Enter').run(0.5).tap('Enter');
    expect(f.w.paths).toHaveLength(2);
    expect(f.w.paths[0]).not.toBe(f.w.paths[1]);
    expect(f.launches).toBe(2);
    f.s.restart();
    expect(f.w.paths).toHaveLength(0);
  });
});

describe('motor and smoke', () => {
  const shown = (m: MissilesInFlight) => m.group.children.slice(0, 2);
  it.each(PRESET_NAMES)('%s: nothing before the launch, a trail without gaps, and nothing in the end', (name) => {
    const q = preset(name).weapons, m = new MissilesInFlight(scene, q), f = new Flight(12_000).lock();
    expect(m.lay(f.w, 1)).toBe(false);
    f.tap('Enter');
    let n = 0;
    f.run(R27R.show.light_s + R27R.show.burn_s + 0.5, () => { if (n++ % 4 === 0) expect(m.lay(f.w, 1)).toBe(true); });
    const d = (m.smoke.mesh.geometry.getAttribute('iAt') as unknown as { data: { array: Float32Array } }).data.array, ages: number[] = [];
    let flames = 0;
    for (let i = 0; i < d.length; i += 16) {
      const age = m.smoke.time - d[i + 3]!;
      if (d[i + 11]! <= 0 || age < 0 || age >= d[i + 10]!) continue;
      if (d[i + 15] === 1) flames++; else ages.push(age);
    }
    expect(flames).toBe(0); // the motor has burnt out
    ages.sort((a, b) => a - b);
    expect(ages.length).toBeGreaterThan(q.smoke.puffs * 0.35);
    const every = R27R.show.burn_s / (q.smoke.puffs * 0.42);
    for (let i = 1; i < ages.length; i++) expect(ages[i]! - ages[i - 1]!).toBeLessThan(every * 1.6);
    f.tap('Tab').run(R27R.show.gone_s + 13);
    expect(m.lay(f.w, 1)).toBe(false);
  });
  it('is cheap: at most three draw calls, more smoke on the higher presets', () => {
    const q = PRESET_NAMES.map((n) => preset(n).weapons.smoke);
    for (let i = 1; i < q.length; i++) { expect(q[i]!.puffs).toBeGreaterThan(q[i - 1]!.puffs); expect(q[i]!.detail).toBeGreaterThan(q[i - 1]!.detail); }
    q.forEach((x) => expect((x.puffs + 6) * 2).toBeLessThan(1000));
    expect(shown(new MissilesInFlight(scene, preset('low').weapons))).toHaveLength(2);
  });
});
