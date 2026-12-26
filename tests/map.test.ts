import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { MAP } from '../src/data/map';
import { unpackBytes, unpackHeights } from '../src/world/mapfiles';
import { AIRFIELD_ELEVATION, heightAt, INNER_N, isOpenSea, MAP_HALF, naturalHeight, OUTER_N, setHeights, terrainHeight, WORLD_HALF, WORLD_SIZE } from '../src/world/heightfield';
import { Airspace, AirspaceWatch, type ZoneData } from '../src/world/Airspace';
import { buildChunkGeometry } from '../src/world/Terrain';
import { DEFAULT_LOD, makeNode, selectNodes, TRIS_PER_CHUNK, worthSplitting } from '../src/world/quadtree';
import presets from '../data/graphics-presets.json';
import airspace from '../data/maps/baltic/airspace.json';

const file = (n: string) => new Uint8Array(gunzipSync(readFileSync(new URL(`../data/maps/baltic/${n}`, import.meta.url))));
/** World position of a latitude and longitude. The same projection as the airfield. */
const at = (lat: number, lon: number): [number, number] => [(lon - 13.3) * 111_320 * Math.cos((55 * Math.PI) / 180), -(lat - 55) * 111_250];
const [AX, AZ] = MAP.airfield.position;
let cover: Uint8Array;
const shore = (lat: number, lon: number): number => {
  const [x, z] = at(lat, lon), n = 4096;
  return (cover[(Math.floor(((z + MAP_HALF) / 300_000) * n) * n + Math.floor(((x + MAP_HALF) / 300_000) * n)) * 4]! - 128) * 2.5;
};
beforeAll(() => {
  setHeights(unpackHeights(file('height.bin'), INNER_N), unpackHeights(file('height-outer.bin'), OUTER_N));
  cover = unpackBytes(file('cover.bin'), 4, 4096, 4096);
});

describe('Baltic map', () => {
  it('has land and water where they are', () => {
    for (const [name, lat, lon] of [['Stralsund', 54.309, 13.08], ['Rostock', 54.088, 12.13], ['Bergen on Rügen', 54.418, 13.433], ['Rønne', 55.1, 14.715], ['Trelleborg', 55.385, 13.157], ['Malmö', 55.59, 13.02], ['Copenhagen', 55.68, 12.55], ['Greifswald', 54.09, 13.38]] as const) expect(shore(lat, lon), name).toBeGreaterThan(0);
    for (const [name, lat, lon] of [['Arkona Basin', 54.95, 13.6], ['Kadet Channel', 54.45, 12.25], ['west of Bornholm', 55.0, 14.3], ['Greifswald Lagoon', 54.22, 13.55], ['Strelasund', 54.33, 13.115], ['Saal Lagoon', 54.31, 12.42], ['Szczecin Lagoon', 53.8, 14.1]] as const) expect(shore(lat, lon), name).toBeLessThan(0);
  });
  it('has the known heights', () => {
    const top = (lat: number, lon: number, r: number): number => { const [x, z] = at(lat, lon); let m = 0; for (let a = -r; a <= r; a += 100) for (let b = -r; b <= r; b += 100) m = Math.max(m, naturalHeight(x + a, z + b)); return m; };
    expect(Math.abs(top(55.115, 14.89, 1500) - 162)).toBeLessThan(15); // Rytterknægten, Bornholm
    expect(Math.abs(top(54.55, 13.63, 3000) - 161)).toBeLessThan(20); // Piekberg, Rügen
    expect(top(54.968, 12.55, 1500)).toBeGreaterThan(90); // Møns Klint
    expect(naturalHeight(...at(54.95, 13.6))).toBe(0);
  });
  it('joins the detailed map and the surround without a step', () => {
    for (let t = -MAP_HALF; t <= MAP_HALF; t += 2500) for (const s of [-1, 1]) {
      expect(Math.abs(naturalHeight(s * (MAP_HALF - 1), t) - naturalHeight(s * (MAP_HALF + 1), t))).toBeLessThan(0.6);
      expect(Math.abs(naturalHeight(t, s * (MAP_HALF - 1)) - naturalHeight(t, s * (MAP_HALF + 1)))).toBeLessThan(0.6);
    }
  });
  it('fits the airfield: level, no step round it, no terrain through it at any level of detail', () => {
    const pad = MAP.airfield.layout.pad;
    expect(heightAt(AX, AZ)).toBe(AIRFIELD_ELEVATION);
    pad.forEach(([x, z], i) => {
      const [x2, z2] = pad[(i + 1) % pad.length]!, l = Math.hypot(x2 - x, z2 - z);
      for (let t = 0; t < l; t += 25) {
        const px = AX + x + ((x2 - x) * t) / l, pz = AZ + z + ((z2 - z) * t) / l, d = Math.hypot(px - AX, pz - AZ), ux = (px - AX) / d, uz = (pz - AZ) / d;
        let step = 0; // the largest; one expect for each metre takes seconds
        for (let r = -5; r < 600; r += 1) step = Math.max(step, Math.abs(heightAt(px + ux * r, pz + uz * r) - heightAt(px + ux * (r + 1), pz + uz * (r + 1))));
        expect(step).toBeLessThan(0.6);
        for (let level = 4; level <= 10; level++) {
          const s = WORLD_SIZE / 2 ** level / 20, gx = Math.floor((px + WORLD_HALF) / s) * s - WORLD_HALF, gz = Math.floor((pz + WORLD_HALF) / s) * s - WORLD_HALF;
          for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) expect(terrainHeight(gx + a * s, gz + b * s, s)).toBeLessThan(AIRFIELD_ELEVATION - 1);
        }
      }
    });
  });
  it('knows open sea', () => {
    expect(isOpenSea(...at(54.95, 13.6), 4000)).toBe(true);
    expect(isOpenSea(...at(54.68, 13.43), 9000)).toBe(false); // Cape Arkona
    expect(isOpenSea(AX, AZ, 2000)).toBe(false);
    const g = buildChunkGeometry(makeNode(6, 32, 31, WORLD_SIZE), true);
    expect(g.index!.count / 3).toBe(8);
  });
  it('keeps the terrain on Low within 80,000 triangles, wherever the camera is', () => {
    const q = presets.presets.low.landscape, lod = { ...DEFAULT_LOD, splitFactor: q.terrain.splitFactor, maxDistance: q.viewDistance_m };
    for (const [lat, lon] of [[54.26, 12.45], [54.4, 13.4], [55.6, 13.2], [53.9, 12.5], [55.1, 14.9]] as const) for (const h of [50, 1000, 8000]) {
      const n = selectNodes(...at(lat, lon), h, lod, (k) => worthSplitting(k, isOpenSea(k.cx, k.cz, k.size), false));
      const tris = n.reduce((s, k) => s + (isOpenSea(k.cx, k.cz, k.size) ? 8 : TRIS_PER_CHUNK), 0);
      // the camera sees about 90 of 360 degrees; chunks half outside the view are drawn whole
      expect(tris * 0.55, `${lat} ${lon} at ${h} m`).toBeLessThan(80_000);
    }
  });
});

describe('airspace', () => {
  const a = new Airspace(airspace.zones as unknown as ZoneData[]);
  const id = (lat: number, lon: number) => a.at(...at(lat, lon))?.id ?? null;
  it('knows whose it is', () => {
    expect(id(54.26, 12.45)).toBe('GDR'); expect(id(54.8, 13.4)).toBe('GDR'); expect(id(55.45, 13.5)).toBe('SWE'); expect(id(55.2, 13.4)).toBe('SWE');
    expect(id(55.1, 14.9)).toBe('DNK'); expect(id(54.8, 11.9)).toBe('DNK'); expect(id(53.7, 15)).toBe('POL'); expect(id(54.43, 11.15)).toBe('FRG');
    expect(id(55.0, 13.4)).toBeNull(); expect(id(54.9, 14.3)).toBeNull();
  });
  it('warns once, only for foreign airspace, and not for a brush with the border', () => {
    const w = new AirspaceWatch(a); let t = 0, n = 0, last: string | null = null;
    const fly = (lat: number, lon: number, s: number): void => { for (const end = t + s; t < end; t += 1 / 120) { w.step(t, ...at(lat, lon)); const m = w.message?.en ?? null; if (m && m !== last) n++; last = m; } };
    w.reset(...at(54.26, 12.45));
    fly(54.8, 13.4, 5); fly(55.0, 13.4, 5); expect(n).toBe(0);
    fly(55.2, 13.4, 2); fly(55.0, 13.4, 5); expect(n).toBe(0);
    fly(55.2, 13.4, 60); expect(n).toBe(1); expect(w.current?.id).toBe('SWE'); expect(w.message).toBeNull();
    fly(55.0, 13.4, 60); expect(n).toBe(2); expect(w.current).toBeNull();
  });
});
