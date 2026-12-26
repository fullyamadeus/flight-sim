/** Runs before every test file: the tests fly over the same ground as the player. */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { unpackHeights } from '../src/world/mapfiles';
import * as heightfield from '../src/world/heightfield';

const grid = (name: string, n: number): Int16Array => unpackHeights(gunzipSync(readFileSync(new URL(`../data/maps/baltic/${name}`, import.meta.url))), n);
const inner = grid('height.bin', heightfield.INNER_N);
const outer = grid('height-outer.bin', heightfield.OUTER_N);

/** A test that loads the modules afresh passes its own copy of the height functions. */
export function useRealHeights(module: Pick<typeof heightfield, 'setHeights'> = heightfield): void {
  module.setHeights(inner, outer);
}
useRealHeights();
