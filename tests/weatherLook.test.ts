import { Color, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { PRESET_NAMES, preset } from '../src/Graphics';
import { TIMES, type TimeOfDay } from '../src/data/timeOfDay';
import { WEATHERS, type Weather } from '../src/data/weather';
import { Lightning } from '../src/weather/Lightning';
import { WeatherLook, groundLight, luminance, placeInClouds, visibility } from '../src/weather/look';
import { CloudNoise } from '../src/weather/cloudNoise';

const TIME = Object.keys(TIMES) as TimeOfDay[];
const at = (t: TimeOfDay, w: Weather, y: number, flash = 0) => new WeatherLook(TIMES[t]).set(TIMES[t], WEATHERS[w], placeInClouds(WEATHERS[w], y), flash);
const near = (a: Color, b: Color, eps = 0.004) => Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b)) < eps;

describe('light under, in and above the clouds', () => {
  it('has the share of the clear light that the data asks for on the ground', () => {
    for (const t of TIME) for (const w of ['scattered', 'overcast', 'rain', 'storm'] as const)
      expect(groundLight(at(t, w, 10)) / groundLight(TIMES[t]), `${t} ${w}`).toBeCloseTo(WEATHERS[w].look.light, 1);
  });

  it('is darker, greyer and without shadows from overcast to storm, and never black', () => {
    for (const t of TIME) {
      const l = (['overcast', 'rain', 'storm'] as const).map((w) => at(t, w, 10));
      for (const x of l) {
        expect([x.light.intensity, x.light.shadow, x.stars, luminance(x.disc)]).toEqual([0, 0, 0, 0]);
        expect(luminance(x.horizon)).toBeGreaterThan(0.004);
      }
      expect(luminance(l[0]!.horizon)).toBeGreaterThan(luminance(l[1]!.horizon));
      expect(luminance(l[1]!.horizon)).toBeGreaterThan(luminance(l[2]!.horizon));
    }
  });

  it('gives the clear sky back above the clouds', () => {
    for (const t of TIME) for (const w of ['scattered', 'overcast', 'rain', 'storm'] as const) {
      const x = at(t, w, WEATHERS[w].cloud!.top_m + 400), c = TIMES[t];
      expect(near(x.horizon, c.horizon) && near(x.zenith, c.zenith) && near(x.disc, c.disc), `${t} ${w}`).toBe(true);
      expect([x.stars, x.light.shadow]).toEqual([c.stars, c.light.shadow]);
      expect(x.light.intensity).toBeCloseTo(c.light.intensity);
      expect(x.hemisphere.intensity).toBeCloseTo(c.hemisphere.intensity, 3);
    }
  });

  it('changes with height without a jump', () => {
    for (const w of ['overcast', 'rain', 'storm'] as const) {
      let last = at('day', w, 0), seen = 0;
      for (let y = 1; y < 9600; y++) {
        const x = at('day', w, y), v = Math.log(visibility(WEATHERS[w], placeInClouds(WEATHERS[w], y), y, 60_000));
        expect(Math.abs(groundLight(x) - groundLight(last)) / groundLight(TIMES.day)).toBeLessThan(0.02);
        expect(near(x.horizon, last.horizon, 0.02)).toBe(true);
        if (seen) expect(Math.abs(v - seen)).toBeLessThan(0.15);
        last = x; seen = v;
      }
    }
  });

  it('closes in inside a cloud and has the visibility of the table below it', () => {
    for (const w of ['overcast', 'rain', 'storm'] as const) {
      const k = WEATHERS[w], v = (y: number) => visibility(k, placeInClouds(k, y), y, 60_000);
      expect(v(50)).toBeCloseTo(k.look.visibility_m, -1);
      const inside = v((k.cloud!.base_m + k.cloud!.top_m) / 2);
      expect(inside).toBeGreaterThanOrEqual(50); expect(inside).toBeLessThanOrEqual(100);
      expect(v(k.cloud!.top_m + 300)).toBeCloseTo(60_000, -2);
    }
  });

  it('lights lamps by day in rain and storm only', () => {
    expect((Object.keys(WEATHERS) as Weather[]).filter((w) => at('day', w, 10).lamps > 0)).toEqual(['rain', 'storm']);
  });

  it('costs more from Low to High and is the same weather', () => {
    const q = PRESET_NAMES.map((n) => preset(n).weather);
    for (const f of [(x: (typeof q)[0]) => x!.rainStreaks, (x: (typeof q)[0]) => x!.canopy, (x: (typeof q)[0]) => x!.heaps.puffs, (x: (typeof q)[0]) => x!.deck.rings * x!.deck.sectors]) expect(f(q[0]) < f(q[1]) && f(q[1]) < f(q[2])).toBe(true);
    expect(q.map((x) => x.reflections)).toEqual([false, true, true]);
  });

  it('has cloud noise without a seam', () => {
    const n = new CloudNoise();
    for (let i = 0; i < 50; i++) {
      expect(Math.abs(n.at(1e-4, i / 50) - n.at(1 - 1e-4, i / 50))).toBeLessThan(0.02);
      expect(n.at(0.3, i / 50)).toBeCloseTo(n.at(3.3, i / 50 - 2), 5);
    }
  });
});

describe('lightning', () => {
  const run = (seed: number, sec: number) => {
    const l = new Lightning(seed), p = new Vector3(0, 10, 0), flashes = new Set<object>(), strokes: number[] = [], heard: { t: number; d: number; began: number; bolt: boolean }[] = [];
    let was = 0;
    const ups: number[] = [];
    for (let t = 0; t < sec; t += 1 / 60) {
      for (const h of l.step(1 / 60, p)) heard.push({ t: l.time, d: h.distance, began: h.flash.strokes[0]!, bolt: h.flash.bolt });
      if (l.flash && !flashes.has(l.flash)) { flashes.add(l.flash); strokes.push(...l.flash.strokes); }
      if (l.level > was + 0.05) ups.push(l.time);
      was = l.level;
    }
    return { count: flashes.size, strokes, heard, ups };
  };

  it('never flashes more than three times in one second, as planned and as drawn', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const { strokes, ups } = run(seed, 1200);
      for (const s of [strokes, ups]) for (let i = 3; i < s.length; i++) expect(s[i]! - s[i - 3]!).toBeGreaterThan(1);
    }
  });

  it('comes irregularly, every 10 to 20 s on average, some as bolts, none at the aircraft', () => {
    const r = run(3, 6000), every = 6000 / r.count;
    expect(every).toBeGreaterThan(10); expect(every).toBeLessThan(20);
    const bolts = r.heard.filter((h) => h.bolt).length / r.heard.length;
    expect(bolts).toBeGreaterThan(0.25); expect(bolts).toBeLessThan(0.65);
    expect(Math.min(...r.heard.map((h) => h.d))).toBeGreaterThan(600);
  });

  it('is heard after distance / 340 m/s', () => {
    const { heard } = run(5, 900);
    expect(heard.length).toBeGreaterThan(30);
    for (const h of heard) expect(h.t - h.began).toBeCloseTo(h.d / 340, 1);
  });

  it('is the same again with the same seed', () => {
    expect(run(9, 200).strokes).toEqual(run(9, 200).strokes);
    expect(run(9, 200).strokes).not.toEqual(run(10, 200).strokes);
  });
});
