/** The cues lead behind the target from wherever the player is, also after he has overtaken it. A simple aircraft that does what they say. */
import { describe, expect, it } from 'vitest';
import { Random } from '../src/core/random';
import { NIGHT_INTERCEPT } from '../src/data/mission';
import { Guidance } from '../src/intercept/Guidance';
import { Intruder } from '../src/intercept/Intruder';
import { atmosphere, casFromTas } from '../src/sim/atmosphere';
import { DEG } from '../src/sim/units';

const DT = 1 / 30, HEIGHT = 9950, air = atmosphere(HEIGHT);
const wrap180 = (d: number): number => ((((d + 180) % 360) + 360) % 360) - 180;

interface Result { reached: number | null; farthest: number; firstCue: number; jumps: number }
/** `behind`, `right`: of the target, m; `off`: heading against its course, degrees. Turns at most 1.5°/s, changes speed by at most 1 m/s². */
function follow(behind: number, right: number, off: number, speed: number, seconds = 900): Result {
  const t = new Intruder(2), g = new Guidance();
  for (let i = 0; i < 200 / DT; i++) t.step(DT);
  const s = Math.sin(t.heading), c = Math.cos(t.heading), course = t.heading / DEG;
  let x = t.position.x - s * behind + c * right, z = t.position.z + c * behind + s * right, h = course + off, v = speed;
  const out: Result = { reached: null, farthest: 0, firstCue: 0, jumps: 0 };
  let last: number | null = null;
  for (let n = 0; n < seconds / DT; n++) {
    t.step(DT);
    const vx = Math.sin(h * DEG) * v, vz = -Math.cos(h * DEG) * v;
    const q = g.step(DT, { x, z, altitude: HEIGHT, vx, vz, tas: v, heading_deg: h }, { x: t.position.x, z: t.position.z, altitude: t.position.y, vx: t.velocity.x, vz: t.velocity.z });
    if (last === null) out.firstCue = wrap180(h + g.left - course);
    else if (Math.abs(wrap180(q.heading_deg - last)) > 60) out.jumps++;
    last = q.heading_deg;
    const d = Math.hypot(t.position.x - x, t.position.z - z);
    out.farthest = Math.max(out.farthest, d);
    if (d < 600 && g.phase === 'close') { out.reached = n * DT; break; }
    const left = wrap180(q.heading_deg - h), turn = Math.abs(left) > 90 && q.turn ? q.turn * 90 : left;
    h += Math.max(-1.5, Math.min(1.5, turn * 0.5)) * DT;
    v += Math.max(-1, Math.min(1, (q.ias_kmh - casFromTas(v, air) * 3.6) * 0.05)) * DT;
    x += vx * DT; z += vz * DT;
  }
  return out;
}

describe('the cues lead behind the target', () => {
  it('from close behind it straight on, without a detour', () => {
    for (const behind of [800, 1500, 2500, 2900]) for (const right of [-1500, 0, 1500]) {
      const r = follow(behind, right, 0, 240), at = `${behind} m behind, ${right} m right`;
      expect(r.reached, at).not.toBeNull();
      expect(r.farthest, at).toBeLessThan(5000);
    }
  });
  it('a player who has overtaken it is turned away from its course, not sent straight on', () => {
    for (const [behind, right, side] of [[-5000, 1500, 1], [-5000, -1500, -1], [-10_000, 1500, 1]] as const) {
      const r = follow(behind, right, 0, 260), at = `${-behind} m ahead, ${right} m right`;
      expect(r.firstCue * side, at).toBeGreaterThan(60);
      expect(r.reached, at).not.toBeNull();
    }
  });
  it('from every side, heading and speed, without the cue jumping about', () => {
    for (const behind of [-20_000, -5000, 0, 2500, 8000, 15_000]) for (const right of [-12_000, -1500, 0, 5000]) for (const off of [0, 90, 180, -45]) for (const v of [240, 330]) {
      const r = follow(behind, right, off, v), at = `${behind} m behind, ${right} m right, ${off}° off, ${v} m/s`;
      expect(r.reached, at).not.toBeNull();
      expect(r.jumps, at).toBeLessThan(6);
    }
  }, 60_000);
});

/** A pilot who follows the cues late and not exactly, from Damgarten on the target's whole way: how often the cue jumps, and how often it calls him back out of a long turn. */
function imprecise(seed: number): { reached: boolean; jumps: number; reversals: number } {
  const dt = 0.25, r = new Random(seed * 7919), u = (): number => Math.min(1, Math.max(-1, r.normal() / 2));
  const t = new Intruder(seed, NIGHT_INTERCEPT.approach), g = new Guidance(), out = { reached: false, jumps: 0, reversals: 0 };
  const lag = 1 + Math.abs(u()) * 6, bank = 25 + Math.abs(u()) * 25;
  let x = -55_000, z = 82_000, h = 71, v = 170, alt = 500, last: number | null = null, side = 0, when = 0, next = 0, off = 0, fast = 0, idle = 0;
  for (let s = 0; s < 1600; s += dt) {
    t.step(dt);
    const vx = Math.sin(h * DEG) * v, vz = -Math.cos(h * DEG) * v;
    if (s > 40) {
      const c = g.step(dt, { x, z, altitude: alt, vx, vz, tas: v, heading_deg: h }, { x: t.position.x, z: t.position.z, altitude: t.position.y, vx: t.velocity.x, vz: t.velocity.z });
      if (c.distance_m < 1000) { out.reached = true; break; }
      if (last !== null && Math.abs(wrap180(c.heading_deg - last)) > 60) out.jumps++;
      last = c.heading_deg;
      if (Math.abs(g.left) > 60) {
        if (side && side !== c.turn && s - when < 90) out.reversals++;
        side = c.turn; when = s;
      }
      if (s > next) { next = s + 15; off = u() * 12; fast = u() * 25; idle = r.normal() > 1.6 ? s + 15 : 0; }
      if (s > idle) { const rate = (9.81 * Math.tan(bank * DEG)) / v / DEG; h = (h + Math.max(-rate, Math.min(rate, wrap180(c.heading_deg + off - h) / lag)) * dt + 360) % 360; }
      v += Math.max(-1.2, Math.min(1, Math.min(290, (c.ias_kmh / 3.6) * Math.exp(alt / 20_500)) + fast - v)) * dt;
      alt += Math.max(-30, Math.min(30, c.altitude_m - alt)) * dt;
    }
    x += vx * dt; z += vz * dt;
  }
  return out;
}

describe('the cue does not jump', () => {
  it('for pilots who follow it late and not exactly, and a long turn is seldom called back', () => {
    const all = Array.from({ length: 150 }, (_, i) => imprecise(i + 1));
    expect(all.filter((r) => !r.reached)).toHaveLength(0);
    // Before the fix: nearly every flight had a jump, and about half of them a reversal.
    expect(all.filter((r) => r.jumps).length).toBeLessThanOrEqual(5);
    expect(all.filter((r) => r.reversals).length).toBeLessThanOrEqual(5);
  }, 120_000);
});
