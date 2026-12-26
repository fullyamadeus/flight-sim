/** Lights of towns and villages, from the land cover: brighter and denser where more is built. One set for the whole map. */
import { Color } from 'three';
import type { Lamp } from './Lamps';
import { MAP_HALF, MAP_SIZE, heightAt } from '../world/heightfield';
import { hash, keepClear, type CoverLookup } from '../world/Scatter';

/** Distance between the points that are looked at, m. */
const STEP = 146;
/** Built-up byte from which there are lights, and the shore and forest bytes that rule them out. */
export const TOWN_LIGHT = { built: 26, shore: 142, forest: 70 } as const;
/** Sodium, bulbs, and the bluish mercury lamps of main streets. */
const COLORS = [new Color(0xffb060), new Color(0xffc88a), new Color(0xffdcae), new Color(0xdfeaff)];

/** At most `count` lights at world positions, the same ones every time. */
export function townLights(cover: CoverLookup, count: number): Lamp[] {
  const n = Math.floor(MAP_SIZE / STEP), spots: [number, number, number][] = [];
  let total = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = -MAP_HALF + (i + 0.5) * STEP, z = -MAP_HALF + (j + 0.5) * STEP, u = cover.at(2, x, z);
    if (u < TOWN_LIGHT.built) continue;
    const w = (u / 255) ** 1.3;
    spots.push([x, z, w]); total += w;
  }
  const out: Lamp[] = [], per = count / Math.max(total, 1e-6);
  spots.forEach(([x0, z0, w], k) => {
    const many = w * per, times = Math.floor(many) + (hash(k, 1, 77) < many % 1 ? 1 : 0);
    for (let t = 0; t < times && out.length < count; t++) {
      const x = x0 + (hash(k, t, 3) - 0.5) * STEP, z = z0 + (hash(k, t, 4) - 0.5) * STEP;
      if (cover.at(0, x, z) < TOWN_LIGHT.shore || cover.at(1, x, z) > TOWN_LIGHT.forest || keepClear(x, z)) continue;
      const h = hash(k, t, 5), c = COLORS[h < 0.4 ? 0 : h < 0.7 ? 1 : h < 0.9 ? 2 : 3]!;
      out.push({ at: [x, heightAt(x, z) + 6, z], color: c, strength: (0.35 + 0.65 * hash(k, t, 6) ** 2) * (0.7 + 0.5 * w), size: 1.6 });
    }
  });
  return out;
}
