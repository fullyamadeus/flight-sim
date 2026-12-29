/** What happens to the target: hit or miss, the fall, the sound, smoke and fire (M6.3c). */
import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { FlightSession, SIM_DT } from '../src/app/FlightSession';
import { TRIALS } from '../src/app/sandbox';
import { PRESET_NAMES, preset } from '../src/Graphics';
import { blastMix } from '../src/audio/blast';
import { MIG29A } from '../src/data/aircraft';
import { MAP } from '../src/data/map';
import { WEATHERS } from '../src/data/weather';
import { Intruder } from '../src/intercept/Intruder';
import { TargetSmoke } from '../src/render/TargetSmoke';
import { Simulation } from '../src/sim/Simulation';
import type { WeaponTone } from '../src/weapons/WeaponSystem';
import { heightAt } from '../src/world/heightfield';

const near = TRIALS.find((t) => t.options.radarOn)!.options;

/** Held in place behind the target until the launch or beyond it. */
class Flight {
  readonly s = new FlightSession(new Simulation(MIG29A, MAP, heightAt, 'cold'));
  readonly tones: WeaponTone[] = [];
  readonly blasts: { t: number; d: number }[] = [];
  readonly said: string[] = [];
  t = 0;
  private readonly at = new Vector3();
  constructor(private behind = 5000) {
    this.s.onTone = (t) => this.tones.push(t);
    this.s.onBlast = (d) => this.blasts.push({ t: this.t, d });
    this.s.begin(near, 3);
  }
  get w() { return this.s.weapons!; }
  get i() { return this.s.intercept!; }
  run(seconds: number, each: () => boolean = () => false): this {
    for (let n = 0; n < seconds / SIM_DT; n++) {
      const t = this.i.intruder, a = this.s.sim.aircraft;
      // Behind the target; once it falls he flies straight on.
      if (t.struck === null) this.at.copy(t.position).addScaledVector(t.velocity, -this.behind / t.speed);
      else this.at.addScaledVector(a.velocity, SIM_DT);
      if (t.struck === null) a.velocity.copy(t.velocity);
      a.position.copy(this.at);
      a.orientation.setFromAxisAngle(new Vector3(0, 1, 0), -Math.atan2(a.velocity.x, -a.velocity.z));
      const v = a.velocity.clone();
      this.s.step(SIM_DT);
      if (t.struck !== null) a.velocity.copy(v);
      const now = this.s.radio.speaking;
      if (now && this.said.at(-1) !== now.phrase.id) this.said.push(now.phrase.id);
      this.t += SIM_DT;
      if (each()) break;
    }
    return this;
  }
  tap(code: string): this { this.s.keyboard.keyDown(code); this.run(0.05); this.s.keyboard.keyUp(code); return this.run(0.05); }
  lock(): this { this.run(4).tap('Tab').run(5); expect(this.w.radar.state).toBe('lock'); return this; }
}

describe('hit or miss', () => {
  it('hits when the time to impact has run down, if the launch was permitted and the lock held', () => {
    const f = new Flight().lock().tap('Enter'), left = f.w.impact!;
    expect(f.run(left - 0.2).i.destroyed).toBe(false);
    f.run(0.4);
    expect(f.i.destroyed).toBe(true);
    expect(f.i.intruder.struck).not.toBeNull();
    expect(f.w.impact).toBeNull();
    expect(f.w.missiles).toBe(1);
  });
  it('ends lock, launch permission and guidance, without the tone of a lost lock and without a call that the target has left', () => {
    const f = new Flight().lock().tap('Enter').run(60);
    expect(f.i.destroyed).toBe(true);
    expect([f.i.phase, f.i.cues(f.s.radio), f.w.permitted, f.w.radar.contact, f.w.radar.state]).toEqual(['over', null, false, null, 'search']);
    expect(f.tones).not.toContain('lost');
    expect(f.said).not.toContain('c.gone');
  });
  it('misses when the lock is let go, even if it is there again before the impact', () => {
    const f = new Flight(12_000).lock().tap('Enter');
    f.tap('Tab').tap('Tab').run(5);
    expect(f.w.radar.state).toBe('lock');
    expect(f.w.impact).toBeGreaterThan(0);
    f.run(30);
    expect(f.w.impact).toBeNull();
    expect(f.i.destroyed).toBe(false);
  });
  it('misses when it was fired outside the launch zone', () => {
    for (const km of [1.5, 19]) expect(new Flight(km * 1000).lock().tap('Enter').run(40).i.destroyed, `${km} km`).toBe(false);
  });
  it('after a miss the second missile can still hit', () => {
    const f = new Flight(8000).lock().tap('Enter').tap('Tab').run(20);
    expect(f.i.destroyed).toBe(false);
    f.lock().tap('Enter').run(20);
    expect(f.i.destroyed).toBe(true);
  });
  it('a new flight has a whole target again', () => {
    const f = new Flight().lock().tap('Enter').run(12);
    expect(f.i.destroyed).toBe(true);
    f.s.restart();
    expect([f.i.destroyed, f.i.intruder.struck, f.w.missiles, f.w.impact]).toEqual([false, null, 2, null]);
  });
});

describe('the sound of the hit', () => {
  it('comes once, later than the flash, by the speed of sound', () => {
    const f = new Flight(5000).lock().tap('Enter');
    f.run(20, () => f.i.destroyed);
    const at = f.t;
    f.run(60);
    expect(f.blasts).toHaveLength(1);
    // He flies towards it at about 195 m/s, the sound comes at about 299 m/s.
    expect(f.blasts[0]!.t - at).toBeGreaterThan(8);
    expect(f.blasts[0]!.t - at).toBeLessThan(12);
  });
  it('is weaker and duller from farther away', () => {
    const a = blastMix(1500, true), b = blastMix(8000, true);
    expect(b.gain).toBeLessThan(a.gain);
    expect(b.cut).toBeLessThan(a.cut);
    expect(blastMix(3000, false).cut).toBeGreaterThan(blastMix(3000, true).cut);
  });
});

describe('the fall', () => {
  const fall = (seed: number, dt = 1 / 120) => {
    const t = new Intruder(seed), top = WEATHERS.storm.cloud!.top_m;
    for (let i = 0; i < 300 / dt; i++) t.step(dt);
    const heading = t.heading, start = t.position.clone();
    t.hit();
    let cloud = 0, fastest = 0, bank8 = 0, jump = 0;
    const v = t.velocity.clone();
    while (t.down === null && t.time - t.struck! < 200) {
      t.step(dt, heightAt);
      const s = t.time - t.struck!;
      if (t.down === null) { fastest = Math.max(fastest, t.velocity.length()); jump = Math.max(jump, t.velocity.distanceTo(v) / dt); v.copy(t.velocity); }
      if (!cloud && t.position.y < top) cloud = s;
      if (Math.abs(s - 8) < dt) bank8 = new Vector3(1, 0, 0).applyQuaternion(t.orientation).y; // right wing against the horizon
    }
    return { t, cloud, fastest, bank8, jump, turned: Math.abs(t.heading - heading), far: Math.hypot(t.position.x - start.x, t.position.z - start.z) };
  };
  it('rolls to the right, falls into the storm cloud in good time and on to the surface, whatever the seed', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const f = fall(seed, 1 / 60), at = `seed ${seed}`;
      expect(f.bank8, at).toBeLessThan(-0.5);
      expect(f.cloud, at).toBeGreaterThan(10);
      expect(f.cloud, at).toBeLessThan(35);
      expect(f.t.down, at).not.toBeNull();
      expect(f.t.down! - f.t.struck!, at).toBeLessThan(100);
      expect(f.t.position.y, at).toBeCloseTo(heightAt(f.t.position.x, f.t.position.z), 3);
      expect(f.fastest, at).toBeLessThan(340);
      expect(f.jump, at).toBeLessThan(25); // no sudden change of speed or direction, m/s²
    }
  });
  it('is over once it is down', () => {
    const { t } = fall(2), p = t.position.clone();
    for (let i = 0; i < 100; i++) t.step(1 / 120, heightAt);
    expect(t.position).toEqual(p);
    expect(t.velocity.length()).toBe(0);
  });
});

describe('smoke and fire', () => {
  const pose = (t: Intruder) => ({ position: t.position.clone(), orientation: t.orientation.clone() });
  const living = (s: TargetSmoke) => {
    const d = (s.smoke.mesh.geometry.getAttribute('iAt') as unknown as { data: { array: Float32Array } }).data.array, out: { age: number; heat: number }[] = [];
    for (let i = 0; i < d.length; i += 16) { const age = s.smoke.time - d[i + 3]!; if (d[i + 11]! > 0 && age >= 0 && age < d[i + 10]!) out.push({ age, heat: d[i + 15]! }); }
    return out;
  };
  it.each(PRESET_NAMES)('%s: smokes from the first moment, burns after the hit, and stops when it is down', (name) => {
    const s = new TargetSmoke(preset(name).intruder.smoke), t = new Intruder(1);
    for (let i = 0; i < 100 * 30; i++) t.step(1 / 30);
    s.update(t, pose(t), t.time);
    const before = living(s);
    expect(before.length).toBeGreaterThan(50);
    expect(before.every((p) => p.heat === 0)).toBe(true);
    const frame = (n: number) => { for (let i = 0; i < n; i++) { t.step(1 / 30, heightAt); s.update(t, pose(t), t.time); } };
    t.hit();
    frame(3);
    expect(living(s).filter((p) => p.heat > 0).length).toBeGreaterThan(preset(name).intruder.smoke.burst);
    frame(30 * 25);
    // No gap in the trail: a puff for every stretch of it.
    const ages = living(s).map((p) => p.age).sort((a, b) => a - b), every = 38 / (preset(name).intruder.smoke.puffs * 0.75);
    for (let i = 1; i < ages.length && ages[i]! < 24; i++) expect(ages[i]! - ages[i - 1]!).toBeLessThan(every * 1.5);
    while (t.down === null) frame(1);
    frame(30 * 45);
    expect(living(s)).toHaveLength(0);
  });
  it('is one draw call and cheap on every preset, more on the higher ones', () => {
    const q = PRESET_NAMES.map((n) => preset(n).intruder.smoke);
    q.forEach((x, i) => {
      expect((x.puffs + 3) * 2).toBeLessThan(1000);
      if (i) { expect(x.puffs).toBeGreaterThan(q[i - 1]!.puffs); expect(x.detail).toBeGreaterThan(q[i - 1]!.detail); }
    });
  });
});
