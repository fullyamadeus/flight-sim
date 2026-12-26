import raw from '../../data/aircraft/mig29a-cockpit.json';

export type V3 = [number, number, number];
export type BoxDef = [V3, V3];

export interface Bilingual {
  ru: string;
  en: string;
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

/** Where a control is on the 3D cockpit, and how it moves there. */
export interface ModelRef {
  /** Id in cockpit-controls.json; none = `box` alone. */
  control?: string;
  /** Tells two model controls with one id apart. */
  panel?: string;
  /** One zone of the model control instead of the whole of it. */
  zone?: number;
  /** Click area where the model has none. */
  box?: BoxDef;
  /** Joint the box moves with. */
  carrier?: string;
  /** Rig channel, if it is not the control id. */
  channel?: string;
  /** Channel value per position; for a knob [at minimum, at maximum]. None: nothing moves, or the instruments drive it. */
  values?: number[];
  /** Further click areas of the same control. */
  also?: ModelRef[];
}

export interface ControlDef {
  id: string;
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
  guard?: string;
  guards?: string;
  model: ModelRef;
  cold: number;
  ready: number;
}

export type LampColor = 'red' | 'green' | 'amber' | 'white' | 'gear' | 'flag';

/** Exactly one of `lamp`, `plate` and `quad`. */
export interface LampDef {
  id: string;
  color: LampColor;
  ru: string;
  en: string;
  /** Lamp of the rig. */
  lamp?: string;
  /** A row painted on one of the model's five blank lamps. */
  plate?: { lamp: string; row: number; rows: number };
  /** A failure flag on an instrument. */
  quad?: { centre: V3; size: [number, number] };
}

export interface GaugeDef {
  id: string;
  /** Bus it needs; null = mechanical or self-generating. */
  power: 'dc' | 'ac' | null;
  ru: string;
  en: string;
  /** What it shows, for the tooltip. */
  tipRu?: string;
  tipEn?: string;
  box: BoxDef;
}

export interface DisplayDef {
  id: string;
  /** Corners: top left, top right, bottom right, bottom left. */
  quad: [V3, V3, V3, V3];
  ru: string;
  en: string;
  tipRu: string;
  tipEn: string;
}

export interface WarningDef {
  id: string;
  aekran?: Bilingual;
  voice?: Bilingual;
  priority?: number;
}

export interface CockpitData {
  controls: ControlDef[];
  lamps: LampDef[];
  /** The warning-lamp panel (табло). */
  tlp: LampDef[];
  gauges: GaugeDef[];
  displays: DisplayDef[];
  /** Names of the model controls that do nothing here, by model id. */
  inert: Record<string, Bilingual>;
  warnings: WarningDef[];
  voice: Record<'seeAekran' | 'test', Bilingual>;
  aekranText: Record<'selfTest' | 'ready', Bilingual>;
}

export const COCKPIT = raw as unknown as CockpitData;

export const allLamps = (c: CockpitData = COCKPIT): LampDef[] => [...c.lamps, ...c.tlp];
