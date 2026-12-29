import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { PRESET_NAMES, preset } from '../src/Graphics';
import { FlightSession, SIM_DT } from '../src/app/FlightSession';
import { DEFAULT_OPTIONS, TRIALS, loadOptions, optionsFromAddress } from '../src/app/sandbox';
import { MIG29A } from '../src/data/aircraft';
import { INTERCEPT, INTERCEPT_RAW } from '../src/data/intercept';
import { MAP } from '../src/data/map';
import { checkSources } from '../src/data/sourced';
import { WEATHERS } from '../src/data/weather';
import { Guidance, type OwnTrack, type Track } from '../src/intercept/Guidance';
import { Intruder } from '../src/intercept/Intruder';
import { Simulation } from '../src/sim/Simulation';
import { heightAt } from '../src/world/heightfield';
import { snapshot } from './snapshot';

const { airspace } = MAP;
const DEG = Math.PI / 180;

describe('mission data', () => {
  it('names a source for every number', () => expect(checkSources(INTERCEPT_RAW)).toEqual([]));
  it('puts the target above the storm cloud, and the player on the way as well', () => {
    const top = WEATHERS.storm.cloud!.top_m, { target: t, guidance: g } = INTERCEPT;
    expect(t.altitude_m - t.altitudeSpread_m - g.below_m).toBeGreaterThan(top + 500);
  });
});

describe('the target', () => {
  const fly = (seed: number) => {
    const t = new Intruder(seed), zones: { t: number; id: string | null }[] = [];
    let inside = 0, bank = 0;
    for (let i = 0; i < 1500 * 10; i++) {
      t.step(0.1);
      const id = airspace.at(t.position.x, t.position.z)?.id ?? null;
      if (zones.at(-1)?.id !== id) zones.push({ t: t.time, id });
      if (id === 'GDR') inside += 0.1;
      bank = Math.max(bank, Math.abs(2 * Math.asin(t.orientation.z)) / DEG);
      if (inside > 0 && id !== 'GDR' && t.position.x < -50_000) break;
    }
    return { t, zones, inside, bank };
  };
  it('comes from the open sea and is in East German airspace for 8 minutes or more, whatever the seed', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const { zones, inside, bank } = fly(seed), ids = zones.map((z) => z.id);
      expect(ids[0], `seed ${seed}`).toBeNull();
      expect(ids.filter((id) => id !== null && id !== 'GDR'), `seed ${seed}`).toEqual([]);
      expect(inside, `seed ${seed}`).toBeGreaterThan(480);
      expect(zones.find((z) => z.id === 'GDR')!.t, `seed ${seed}`).toBeGreaterThan(200);
      expect(bank).toBeLessThan(20);
    }
  });
  it('varies with the seed and repeats with the same one', () => {
    expect(fly(4).t.position).toEqual(fly(4).t.position);
    expect(new Intruder(4).position).not.toEqual(new Intruder(5).position);
  });
  it('keeps its height and speed', () => {
    const { t } = fly(2);
    expect(t.velocity.length() * 3.6).toBeCloseTo(380 * 1.852, 1);
    expect(Math.abs(t.position.y - INTERCEPT.target.altitude_m)).toBeLessThanOrEqual(INTERCEPT.target.altitudeSpread_m);
  });
});

describe('guidance', () => {
  /** Flies the target's course (west) and an aircraft that turns at 1.5 degrees per second towards the cue. */
  const lead = (x: number, z: number, heading: number, wind = 0) => {
    const g = new Guidance(), target: Track = { x: 0, z: 0, altitude: 10_200, vx: -195, vz: 0 };
    const own: OwnTrack = { x, z, altitude: 9_900, vx: 0, vz: 0, tas: 260, heading_deg: heading };
    let jumps = 0, last: number | null = null, near = Infinity, t = 0;
    for (; t < 2400; t += 0.1) { // from 100 km behind it takes 26 minutes
      const c = g.step(0.1, own, target), d = ((((c.heading_deg - own.heading_deg) % 360) + 540) % 360) - 180;
      const turn = Math.abs(d) > 90 ? c.turn * Math.abs(d) : d;
      own.heading_deg += Math.max(-1.5, Math.min(1.5, turn)) * 0.1;
      const want = g.phase === 'lead' ? 260 : 195 + (c.ias_kmh - 414) * 0.45;
      own.tas += Math.max(-0.1, Math.min(0.1, want - own.tas));
      own.vx = Math.sin(own.heading_deg * DEG) * own.tas + wind; own.vz = -Math.cos(own.heading_deg * DEG) * own.tas;
      own.x += own.vx * 0.1; own.z += own.vz * 0.1; target.x += target.vx * 0.1;
      if (last !== null && Math.abs(((((c.heading_deg - last) % 360) + 540) % 360) - 180) > 60) jumps++;
      last = c.heading_deg;
      near = Math.min(near, c.distance_m);
      if (c.distance_m < 1500 && g.phase === 'close') break;
    }
    return { t, jumps, near, own, target };
  };
  it('leads behind the target from every side', () => {
    for (let a = 0; a < 360; a += 30) for (const d of [30_000, 60_000, 100_000]) for (const h of [0, 90, 180, 270]) {
      const r = lead(Math.sin(a * DEG) * d, -Math.cos(a * DEG) * d, h), at = `bearing ${a}, ${d} m, heading ${h}`;
      expect(r.near, at).toBeLessThan(1500);
      expect(r.own.x, at).toBeGreaterThan(r.target.x);
    }
  }, 60_000);
  it('does so in wind', () => expect(lead(-60_000, 40_000, 70, 18).near).toBeLessThan(1500));
  it('says which way to turn, so that half a circle is not ambiguous', () => {
    const g = new Guidance(), c = g.step(0.1, { x: 0, z: -4000, altitude: 9900, vx: 195, vz: 0, tas: 195, heading_deg: 90 }, { x: 60_000, z: 0, altitude: 10_200, vx: -195, vz: 0 });
    expect([-1, 0, 1]).toContain(c.turn);
  });
});

describe('what a flight without a mission has', () => {
  const session = () => new FlightSession(new Simulation(MIG29A, MAP, heightAt, 'cold'));
  const run = (s: FlightSession, seconds: number) => { for (let i = 0; i < seconds / SIM_DT; i++) s.step(SIM_DT); };
  it('the Sandbox has no target', () => {
    const s = session();
    s.begin({ ...DEFAULT_OPTIONS, start: 'airborne' });
    expect(s.intercept).toBeNull();
    expect(loadOptions({ getItem: () => 'near' }).intercept).toBeUndefined();
  });
  it('a target changes nothing about the flight, and is gone after it', () => {
    const plain = session(), s = session(), o = { start: 'runway', time: 'night', weather: 'storm', weapons: 'none' } as const;
    plain.begin(o, 3); s.begin({ ...o, intercept: 'full' }, 3);
    run(plain, 20); run(s, 20);
    expect(s.intercept).not.toBeNull();
    expect(snapshot(s.sim)).toEqual(snapshot(plain.sim));
    s.leave();
    expect(s.intercept).toBeNull();
    expect(snapshot(s.sim)).toEqual(snapshot(session().sim));
  });
  it('the target waits for the take-off', () => {
    const s = session();
    s.begin({ start: 'cold', time: 'night', weather: 'storm', weapons: 'none', intercept: 'full' }, 3);
    run(s, 30);
    expect(s.intercept!.phase).toBe('waiting');
    expect(s.intercept!.intruder.time).toBe(0);
    expect(s.intercept!.cues(s.radio)).toBeNull();
  });
  it('without power for the radio there are no cues', () => {
    const s = session();
    s.begin(TRIALS.find((t) => t.options.intercept === 'near')!.options, 3);
    run(s, 40);
    expect(s.intercept!.cues(s.radio)).not.toBeNull();
    s.sim.aircraft.sys.sw.pos['radio'] = 0;
    run(s, 0.1);
    expect(s.intercept!.cues(s.radio)).toBeNull();
  });
  it('the address starts a trial', () => {
    expect(optionsFromAddress('?start=runway&time=night&weather=storm&intercept=full')?.intercept).toBe('full');
    expect(optionsFromAddress('?start=runway&intercept=near')?.intercept).toBeUndefined();
    expect(optionsFromAddress('?start=runway')).not.toHaveProperty('intercept');
  });
});

describe('the model', () => {
  const glb = readFileSync(new URL('../data/aircraft/sr71/sr71.glb', import.meta.url)) as unknown as Uint8Array;
  const length = new DataView(glb.buffer, glb.byteOffset, glb.byteLength).getUint32(12, true);
  const g = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + length))) as { nodes: { name: string; mesh: number }[]; meshes: { primitives: { indices: number; attributes: { POSITION: number } }[] }[]; accessors: { count: number; min: number[]; max: number[] }[] };
  const part = (name: string) => {
    const p = g.meshes[g.nodes.find((n) => n.name === name)!.mesh]!.primitives, box = g.accessors[p[0]!.attributes.POSITION]!;
    return { calls: p.length, triangles: g.accessors[p[0]!.indices]!.count / 3, size: box.max.map((v, i) => v - box.min[i]!) };
  };
  it('has the size of an SR-71: 107 ft 5 in with probe, 55 ft 7 in (Wikipedia)', () => {
    const [span, , long] = part('full').size as [number, number, number];
    expect(Math.abs(span / 16.94 - 1)).toBeLessThan(0.01);
    expect(Math.abs(long / 32.74 - 1)).toBeLessThan(0.02);
  });
  it('is cheap: well inside the 20k triangles and 20 draw calls that Low has for it, missiles and effects', () => {
    expect(part('full').triangles).toBeLessThan(7000);
    expect(part('lite').triangles).toBeLessThan(5000);
    expect(part('full').calls + part('lite').calls).toBe(2);
    expect(preset('low').intruder.full_m).toBe(0);
    const reach = PRESET_NAMES.map((n) => preset(n).intruder);
    for (const q of reach) { expect(q.reach_m).toBeGreaterThan(q.full_m); expect(q.lamps_m).toBeGreaterThan(q.reach_m); }
  });
});
