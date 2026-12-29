import raw from '../../data/aircraft/mig29a-file.json';
import { MIG29A_RAW } from './aircraft';
import type { SourcedLeaf } from './sourced';

/** One line of the technical file: a figure of the game's data (`ref`) or one of its own (`value`). */
export interface FileRow {
  label: string;
  ref?: string;
  value?: SourcedLeaf;
  unit?: string;
  digits?: number;
  /** Divides the figure for display. */
  per?: number;
  prefix?: string;
  remark?: string;
  /** Not yet in the game. */
  absent?: boolean;
}
export interface FileSection {
  title: string;
  note?: string;
  rows: FileRow[];
}
export interface AircraftFile {
  sources: Record<string, string>;
  name: string;
  summary: string;
  form: string;
  sheet: string;
  title: string;
  subtitle: string;
  stamps: string[];
  disclaimer: string;
  sections: FileSection[];
  photos: { file: string; caption: string }[];
}

export const MIG29A_FILE = raw as unknown as AircraftFile;

/** The figure behind a row, with its source. `data`: the sourced file that `ref` points into. */
export function leafOf(row: FileRow, data: unknown = MIG29A_RAW): SourcedLeaf {
  if (row.value) return row.value;
  let n: unknown = data;
  for (const k of row.ref!.split('.')) n = (n as Record<string, unknown> | undefined)?.[k];
  if (typeof n !== 'object' || n === null || !('v' in n) || !('src' in n)) throw new Error(`technical file: no figure '${row.ref}'`);
  return n as SourcedLeaf;
}

/** As printed on the sheet. */
export function printed(row: FileRow, data?: unknown): string {
  const { v } = leafOf(row, data);
  if (typeof v !== 'number') return String(v);
  const text = (v / (row.per ?? 1)).toLocaleString('en-US', { minimumFractionDigits: row.digits ?? 0, maximumFractionDigits: row.digits ?? 0 });
  return `${row.prefix ?? ''}${text}${row.unit ? ` ${row.unit}` : ''}`;
}

/** Full text of a row's source. */
export function sourceOf(row: FileRow, file: AircraftFile = MIG29A_FILE, data?: unknown): string {
  const { src, note } = leafOf(row, data);
  if (src === 'DERIVED') return `Derived: ${note}`;
  if (src === 'ESTIMATED') return 'Estimated for this game';
  const text = file.sources[src];
  if (!text) throw new Error(`technical file: unknown source '${src}'`);
  return text;
}
