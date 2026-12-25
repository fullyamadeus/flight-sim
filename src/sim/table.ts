/** Linear interpolation in a monotonically increasing breakpoint table, clamped at the ends. */
export function lerp1(xs: readonly number[], ys: readonly number[], x: number): number {
  const n = xs.length;
  if (x <= xs[0]) return ys[0];
  if (x >= xs[n - 1]) return ys[n - 1];
  let i = 1;
  while (xs[i] < x) i++;
  const t = (x - xs[i - 1]) / (xs[i] - xs[i - 1]);
  return ys[i - 1] + (ys[i] - ys[i - 1]) * t;
}

/** Bilinear interpolation: rows indexed by `rs`, columns by `cs`, clamped. */
export function lerp2(rs: readonly number[], cs: readonly number[], table: readonly (readonly number[])[], r: number, c: number): number {
  const n = rs.length;
  if (r <= rs[0]) return lerp1(cs, table[0], c);
  if (r >= rs[n - 1]) return lerp1(cs, table[n - 1], c);
  let i = 1;
  while (rs[i] < r) i++;
  const t = (r - rs[i - 1]) / (rs[i] - rs[i - 1]);
  const a = lerp1(cs, table[i - 1], c);
  const b = lerp1(cs, table[i], c);
  return a + (b - a) * t;
}

export function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

/** Moves `x` toward `target` by at most `maxStep`. */
export function approach(x: number, target: number, maxStep: number): number {
  if (x < target) return Math.min(target, x + maxStep);
  return Math.max(target, x - maxStep);
}
