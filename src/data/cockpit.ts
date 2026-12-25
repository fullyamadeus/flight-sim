import raw from '../../data/aircraft/mig29a-cockpit.json';

type V3 = [number, number, number];
type V2 = [number, number];

export interface Bilingual {
  ru: string;
  en: string;
}

export interface PanelDef {
  id: string;
  centre: V3;
  size: V2;
  n: V3;
  up: V3;
  color: string;
}

/** What a control sounds like when it moves. */
export type ClickKind = 'toggle' | 'button' | 'knob' | 'guard' | 'lever';

/**
 * - toggle / lever: positions 0..n-1, click = next, right click = previous
 * - button: momentary, held while the mouse button is down
 * - knob: continuous value in range [min, max, step], left / right click = up / down, repeats while held
 * - frame: the ALL ON bracket, sets every control in `group`
 * - guard: a cover over the control named in `guards`
 * - throttle: the throttle grip; its position is the idle latch (STOP / IDLE)
 * - lampButton: a lamp that is also a button
 */
export type ControlKind = 'toggle' | 'lever' | 'button' | 'knob' | 'frame' | 'guard' | 'throttle' | 'lampButton';

export interface ControlDef {
  id: string;
  panel: string;
  at: V2;
  kind: ControlKind;
  click: ClickKind;
  working: boolean;
  ru: string;
  en: string;
  tipRu: string;
  tipEn: string;
  /** [ru, en] per position. */
  positions?: [string, string][];
  range?: [number, number, number];
  wrap?: boolean;
  group?: string[];
  span?: number;
  guard?: string;
  guards?: string;
  style?: string;
  cold: number;
  ready: number;
}

export type LampColor = 'red' | 'green' | 'amber' | 'white' | 'gear' | 'flag';

export interface LampDef {
  id: string;
  panel: string;
  at: V2;
  size: V2;
  color: LampColor;
  ru: string;
  en: string;
  button?: string;
}

export interface ScaleDef {
  /** Piecewise-linear value → angle (deg clockwise from 12 o'clock). */
  map: V2[];
  radius?: number;
  pivot?: V2;
  major: number;
  minor: number;
  label: number;
  labelDiv: number;
  ticks?: number[];
  labels?: number[];
  bands?: [number, number, string][];
  marks?: [number, string][];
  skipLast?: boolean;
  skipZeroLabel?: boolean;
  from?: number;
}

export interface NeedleDef {
  value: string;
  /** Index into scales; −1 = raw angle in degrees. */
  scale: number;
  len: number;
  color?: string;
  width?: number;
  wrap?: number;
  pivot?: V2;
  tag?: string;
  style?: string;
}

export interface GaugeDef {
  id: string;
  panel: string;
  at: V2;
  r: number;
  type?: 'adi' | 'hsi';
  power: 'dc' | 'ac' | null;
  ru: string;
  en: string;
  text?: string;
  scales: ScaleDef[];
  needles: NeedleDef[];
}

export interface WarningDef {
  id: string;
  aekran?: Bilingual;
  voice?: Bilingual;
  priority?: number;
}

export interface CockpitData {
  panels: PanelDef[];
  titles: { panel: string; at: V2; ru: string }[];
  controls: ControlDef[];
  lamps: LampDef[];
  tlp: { panel: string; origin: V2; pitch: V2; columns: number; size: V2; lamps: { id: string; color: LampColor; ru: string; en: string }[] };
  displays: { id: string; panel: string; at: V2; size: V2; ru: string; en: string; tipRu: string; tipEn: string }[];
  gauges: GaugeDef[];
  warnings: WarningDef[];
  voice: Record<'seeAekran' | 'test', Bilingual>;
  aekranText: Record<'selfTest' | 'ready', Bilingual>;
}

export const COCKPIT = raw as unknown as CockpitData;

/** Every lamp, the TLP grid expanded to panel positions. */
export function allLamps(c: CockpitData = COCKPIT): LampDef[] {
  const t = c.tlp;
  const grid = t.lamps.map((l, i): LampDef => ({
    id: l.id,
    panel: t.panel,
    at: [t.origin[0] + (i % t.columns) * t.pitch[0], t.origin[1] + Math.floor(i / t.columns) * t.pitch[1]],
    size: t.size,
    color: l.color,
    ru: l.ru,
    en: l.en,
  }));
  return [...c.lamps, ...grid];
}

/** Value of a piecewise-linear scale at `v`, clamped. */
export function scaleAngle(map: readonly V2[], v: number): number {
  if (v <= map[0][0]) return map[0][1];
  for (let i = 1; i < map.length; i++) {
    if (v <= map[i][0]) {
      const [x0, a0] = map[i - 1];
      const [x1, a1] = map[i];
      return a0 + ((v - x0) / (x1 - x0)) * (a1 - a0);
    }
  }
  return map[map.length - 1][1];
}
