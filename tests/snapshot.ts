/**
 * Everything an object holds, as one flat list "path = value". Functions are left out, and so is
 * what never changes: data files, the map and the obstacles. Two simulations are in the same state
 * if their lists are equal.
 */
const FIXED_KEYS = new Set(['data', 'map', 'd', 'bindings', 'defs', 'cockpit']);
const FIXED_CLASSES = new Set(['Areas', 'Airspace', 'Obstacles']);
/** Workspace of `Exterior`: written before every use, so what is left in it means nothing. */
const SCRATCH = /(^|\.)exterior\.(p|surf)$/;

export function snapshot(root: object, skip: readonly string[] = []): Record<string, string> {
  const out: Record<string, string> = {};
  const seen = new Map<object, string>();
  const walk = (v: unknown, path: string): void => {
    if (SCRATCH.test(path)) return;
    if (typeof v === 'function') return;
    if (typeof v !== 'object' || v === null) {
      out[path] = Object.is(v, -0) ? '0' : String(v);
      return;
    }
    if (FIXED_CLASSES.has(v.constructor?.name)) return;
    const known = seen.get(v);
    if (known !== undefined) {
      out[path] = `-> ${known}`;
      return;
    }
    seen.set(v, path);
    if (v instanceof Map) for (const [k, x] of [...v].sort(([a], [b]) => (String(a) < String(b) ? -1 : 1))) walk(x, `${path}<${String(k)}>`);
    else if (v instanceof Set) out[path] = [...v].map(String).sort().join();
    else for (const k of Object.keys(v).sort()) {
      const x = (v as Record<string, unknown>)[k];
      if (skip.includes(k) || (FIXED_KEYS.has(k) && typeof x === 'object')) continue;
      walk(x, path ? `${path}.${k}` : k);
    }
  };
  walk(root, '');
  return out;
}

/** The same with numbers rounded to 9 digits, for comparing with a stored list. */
export function rounded(s: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v !== '' && Number.isFinite(Number(v)) ? String(Number(Number(v).toPrecision(9))) : v]));
}
