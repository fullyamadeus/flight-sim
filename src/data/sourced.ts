/**
 * Sourced data files: every number is written as { v, src[, note] } so its
 * origin travels with it. `unwrap` strips the wrappers for engine code;
 * `checkSources` lists every leaf whose source is missing or unknown.
 */
export interface SourcedLeaf {
  v: unknown;
  src: string;
  note?: string;
}

export const SPECIAL_SOURCES = ['ESTIMATED', 'DERIVED'] as const;

function isLeaf(x: unknown): x is SourcedLeaf {
  return typeof x === 'object' && x !== null && 'v' in x && 'src' in x;
}

/** Recursively replaces { v, src } leaves by v. Keys starting with '_' and 'sources' are dropped. */
export function unwrap<T>(node: unknown): T {
  if (isLeaf(node)) return node.v as T;
  if (Array.isArray(node)) return node.map((n) => unwrap(n)) as T;
  if (typeof node === 'object' && node !== null) {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(node)) {
      if (k.startsWith('_') || k === 'sources') continue;
      out[k] = unwrap(val);
    }
    return out as T;
  }
  return node as T;
}

/** Returns human-readable problems: numbers without a source, unknown keys, DERIVED without a note. */
export function checkSources(root: { sources?: Record<string, string> }): string[] {
  const known = new Set([...Object.keys(root.sources ?? {}), ...SPECIAL_SOURCES]);
  const problems: string[] = [];
  const walk = (node: unknown, path: string): void => {
    if (isLeaf(node)) {
      if (!known.has(node.src)) problems.push(`${path}: unknown source '${node.src}'`);
      if (node.src === 'DERIVED' && !node.note) problems.push(`${path}: DERIVED without a note`);
      if (!allFinite(node.v)) problems.push(`${path}: value is not a finite number or array of numbers`);
      return;
    }
    if (typeof node === 'number') {
      problems.push(`${path}: bare number without a source`);
      return;
    }
    if (Array.isArray(node)) {
      node.forEach((n, i) => walk(n, `${path}[${i}]`));
      return;
    }
    if (typeof node === 'object' && node !== null) {
      for (const [k, v] of Object.entries(node)) {
        if (k.startsWith('_') || k === 'sources') continue;
        walk(v, path ? `${path}.${k}` : k);
      }
    }
  };
  walk(root, '');
  return problems;
}

function allFinite(v: unknown): boolean {
  if (typeof v === 'number') return Number.isFinite(v);
  if (Array.isArray(v)) return v.length > 0 && v.every(allFinite);
  return false;
}
