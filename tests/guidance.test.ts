/** The cues lead behind the target from wherever the player is, also after he has overtaken it. A simple aircraft that does what they say. */
import { describe, expect, it } from 'vitest';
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
    if (last === null) out.firstCue = wrap180(q.heading_deg - course);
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
