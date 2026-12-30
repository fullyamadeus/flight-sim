/** The scripted pilot flies the whole mission in the storm: from the runway to the hit, and home by the talk-down. */
import { describe, expect, it } from 'vitest';
import { MIG29A } from '../../src/data/aircraft';
import { MAP } from '../../src/data/map';
import { NIGHT_INTERCEPT as D } from '../../src/data/mission';
import { debriefOf } from '../../src/intercept/debrief';
import { Intruder } from '../../src/intercept/Intruder';
import { STAGES } from '../../src/intercept/Mission';
import { Simulation } from '../../src/sim/Simulation';
import { heightAt } from '../../src/world/heightfield';
import { MissionPilot } from './MissionPilot';
import { TalkDownPilot } from './TalkDownPilot';

const begin = (seed: number): MissionPilot => MissionPilot.begin(new Simulation(MIG29A, MAP, heightAt, 'runway'), seed);
/** When the target leaves East German airspace, on its own clock. */
const leaves = (seed: number): number => {
  const t = new Intruder(seed, D.approach);
  let last = 0;
  while (t.time < 1800) { t.step(0.5); if (MAP.airspace.at(t.position.x, t.position.z)?.id === 'GDR') last = t.time; }
  return last;
};

describe('the night intercept', () => {
  // 4, 25, 39 and 22 left the least time of 40 seeds measured.
  it.each([[1], [4], [22], [25], [39]])('seed %i: every stage in order, and at least 8 minutes at the target', (seed) => {
    const p = begin(seed).until('home'), { mission: m } = p;
    expect(p.sim.aircraft.crashed).toBeNull();
    expect(p.stages.map((s) => s.stage)).toEqual(STAGES.slice(1, -1));
    expect(m.outcome).toBe('destroyed');
    expect([...m.remarks]).toEqual([]);
    expect(p.nearest).toBeGreaterThan(100);
    for (const s of p.stages) if (['answer', 'hit', 'home'].includes(s.stage)) expect(s.inside, s.stage).toBe(true);
    expect(leaves(seed) - (p.when('identify') - p.when('climb'))).toBeGreaterThan(480);
    // The burst passes the target; the shot is from a permitted distance.
    expect(p.weapons.cannon.bursts.map((b) => b.atTarget)).toEqual([0]);
    expect(p.stages.find((s) => s.stage === 'hit')!.distance).toBeGreaterThan(2000);
    expect(p.weapons.missiles).toBe(1);
    const d = debriefOf(m, p.intercept, p.weapons, p.sim, D.debrief), border = d.discipline.find(([l]) => l === 'Time to border')![1];
    expect(d).toMatchObject({ mark: 5, success: true, remarks: [] });
    const left = leaves(seed) - p.intercept.intruder.struck!;
    expect(Math.abs(Number(border.split(':')[0]) * 60 + Number(border.split(':')[1]) - left)).toBeLessThan(5);
  }, 120_000);

  it('home after the hit: the talk-down brings him onto the runway, and the mission waits for the stand', () => {
    const p = begin(2).until('home'), { sim, mission: m } = p;
    const home = new TalkDownPilot(sim, 'storm');
    const r = home.land(2400, () => { p.intercept.step(1 / 120, home.radio); m.step(1 / 120, home.radio); });
    expect(r.crashed).toBeNull();
    expect(r.ok).toBe(true);
    expect(m.stage).toBe('home');
    expect(sim.aircraft.fuel).toBeGreaterThan(500);
  }, 180_000);

  it('a pilot who does not fire is told again, and the target leaves', () => {
    const p = begin(3);
    p.ignore = (s) => s === 'fire';
    p.until('home');
    expect(p.mission).toMatchObject({ outcome: 'gone', failure: 'gone' });
    expect(p.heard.filter((h) => h.id === 'c.fire').length).toBe(1 + D.repeat.times);
  }, 120_000);
});
