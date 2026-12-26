import { Color } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { PRESET_NAMES, preset } from '../src/Graphics';
import { AIRFIELD } from '../src/data/airfield';
import { AIRFIELD_LIGHTS } from '../src/data/airfieldLights';
import { Lamps, type Lamp } from '../src/render/Lamps';
import { FieldLight, floodAt } from '../src/render/airfield/fieldLights';
import { TOWN_LIGHT, townLights } from '../src/render/townLights';
import { COVER_N } from '../src/world/Landscape';
import { CoverLookup, keepClear } from '../src/world/Scatter';
import { unpackBytes } from '../src/world/mapfiles';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

const attr = (l: Lamps, name: string): number[][] => {
  const a = l.points.geometry.getAttribute(name);
  return Array.from({ length: a.count }, (_, i) => Array.from({ length: a.itemSize }, (_, k) => a.getComponent(i, k)));
};

describe('airfield lights', () => {
  const light = new FieldLight(AIRFIELD_LIGHTS, AIRFIELD.macro);
  const f = AIRFIELD_LIGHTS.fixtures;

  it('has a lamp on every fixture, in one set', () => {
    const at = attr(light.lamps, 'position');
    const has = (p: readonly number[]): boolean => at.some((q) => Math.hypot(q[0]! - p[0]!, q[1]! - p[1]!, q[2]! - p[2]!) < 0.01);
    for (const list of [f.runwayEdge, f.threshold07, f.threshold25, f.taxi, f.approach]) for (const p of list) expect(has(p), p.join()).toBe(true);
    // Six poles before runway 07, up to 360 m out: M4.3 has approach lights.
    expect(f.approach.filter(([x]) => x < AIRFIELD.runway.threshold07[0])).toHaveLength(6);
  });

  it('shows the thresholds green from the approach and the runway end red from the runway', () => {
    const pos = attr(light.lamps, 'position'), axis = attr(light.lamps, 'axis'), front = attr(light.lamps, 'color'), back = attr(light.lamps, 'back');
    const h = (AIRFIELD.runway.heading_deg * Math.PI) / 180, dir = [Math.sin(h), -Math.cos(h)];
    const green = new Color(AIRFIELD_LIGHTS.colors.threshold).toArray(), red = new Color(AIRFIELD_LIGHTS.colors.end).toArray();
    for (const [list, sign] of [[f.threshold07, -1], [f.threshold25, 1]] as const) for (const p of list) {
      const i = pos.findIndex((q) => Math.hypot(q[0]! - p[0], q[2]! - p[2]) < 0.05);
      expect(axis[i]![0]! * dir[0]! + axis[i]![1]! * dir[1]!).toBeCloseTo(sign, 2);
      front[i]!.forEach((v, k) => expect(v).toBeCloseTo(green[k]!, 5));
      back[i]!.forEach((v, k) => expect(v).toBeCloseTo(red[k]!, 5));
    }
  });

  it('is off by day and on otherwise; the light stands are there only then', () => {
    light.setLevel(0);
    expect(light.lamps.points.visible).toBe(false);
    light.setLevel(1);
    expect(light.lamps.points.visible).toBe(true);
  });

  it('lights the start stand from two sides, and not the middle of the runway', () => {
    const { stand } = AIRFIELD.starts;
    expect(floodAt(AIRFIELD_LIGHTS, stand.x, stand.z).k).toBeGreaterThan(0.6);
    expect(floodAt(AIRFIELD_LIGHTS, -40, -17).k).toBeLessThan(0.05);
  });

  it('light stands keep clear of the way to the runway', () => {
    for (const m of AIRFIELD_LIGHTS.standMasts.at) for (const [x, z] of AIRFIELD.taxiRoute07) expect(Math.hypot(m.x - x, m.z - z)).toBeGreaterThan(20);
  });
});

describe('lights of towns and villages', () => {
  let cover: CoverLookup;
  const lists: Lamp[][] = [];
  beforeAll(() => {
    const file = new Uint8Array(gunzipSync(readFileSync(new URL('../data/maps/baltic/cover.bin', import.meta.url))));
    cover = new CoverLookup({ data: unpackBytes(file, 4, COVER_N, COVER_N), size: COVER_N });
    for (const n of PRESET_NAMES) lists.push(townLights(cover, preset(n).lights.townLights));
  }, 30_000);

  it('stay within the number of the preset, and use a good part of it', () => {
    lists.forEach((l, i) => {
      const most = preset(PRESET_NAMES[i]!).lights.townLights;
      expect(l.length).toBeLessThanOrEqual(most);
      expect(l.length).toBeGreaterThan(most * 0.5);
    });
  });

  it('stand in built-up land only: not on water, in forest or on the airfield', () => {
    for (const { at: [x, , z] } of lists[2]!) {
      if (cover.at(0, x, z) < TOWN_LIGHT.shore || cover.at(1, x, z) > TOWN_LIGHT.forest || keepClear(x, z)) throw new Error(`light at ${x}, ${z}`);
    }
  });

  it('are the same every time, and denser in Rostock than in the country', () => {
    expect(townLights(cover, 500)).toEqual(townLights(cover, 500));
    const near = (lat: number, lon: number): number => {
      const x = (lon - 13.3) * 111_320 * Math.cos((55 * Math.PI) / 180), z = -(lat - 55) * 111_250;
      return lists[2]!.filter(({ at }) => Math.hypot(at[0] - x, at[2] - z) < 6000).length;
    };
    expect(near(54.09, 12.12)).toBeGreaterThan(200);
    expect(near(54.09, 12.12)).toBeGreaterThan(5 * near(54.05, 12.6));
  });
});
