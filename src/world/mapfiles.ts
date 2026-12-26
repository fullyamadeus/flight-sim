/** Reads the packed grids of the map. Works in the browser and in Node, so the tests use the real data. */

/** Undoes gzip. */
export async function gunzip(data: ArrayBuffer | Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const s = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
/**
 * Planes of w x h bytes, each stored as the difference to the row above and then to the sample before.
 * Returned interleaved: `planes` bytes per grid point.
 */
export function unpackBytes(b: Uint8Array, planes: number, w: number, h: number): Uint8Array<ArrayBuffer> {
  if (b.length !== planes * w * h) throw new Error(`map file: ${b.length} bytes instead of ${planes * w * h}`);
  const out = new Uint8Array(b.length);
  let i = 0;
  const up = new Uint8Array(w);
  for (let p = 0; p < planes; p++) {
    up.fill(0);
    let o = p;
    for (let y = 0; y < h; y++) {
      let d = 0;
      for (let x = 0; x < w; x++, o += planes) {
        d = (d + b[i++]!) & 255;
        out[o] = up[x] = (up[x]! + d) & 255;
      }
    }
  }
  return out;
}
/** Heights: 16 bits, all low bytes first, then all high bytes; in quarter metres. */
export function unpackHeights(b: Uint8Array, n: number): Int16Array {
  const total = n * n;
  if (b.length !== 2 * total) throw new Error(`height file: ${b.length} bytes instead of ${2 * total}`);
  const out = new Int16Array(total);
  let i = 0;
  for (let y = 0; y < n; y++) {
    let d = 0;
    for (let x = 0; x < n; x++, i++) {
      d += ((b[i]! | (b[total + i]! << 8)) << 16) >> 16;
      out[i] = d + (y ? out[i - n]! : 0);
    }
  }
  return out;
}
