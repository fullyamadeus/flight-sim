/**
 * Every setting of the game, defined once: its name, its limits, where it is
 * stored and whether the pause menu shows it as well as the main menu. No DOM.
 */
import { DEFAULT_SOUND, SOUND_KEY, VOLUMES, parseSound, type SoundSettings } from './audio/settings';
import { SUBTITLE_LANGUAGES, type SubtitleLanguage } from './radio/subtitle';
import { PRESET_NAMES, isPresetName, loadPresetName, savePresetName, type PresetName } from './Graphics';

export interface SettingValues extends SoundSettings {
  graphics: PresetName;
  /** 1 = as the game was made. */
  brightness: number;
  /** Of the radio and the voice warnings, which always speak Russian. */
  subtitles: SubtitleLanguage;
  mouseSensitivity: number;
  mouseStick: boolean;
  fpsCounter: boolean;
}
export type SettingId = keyof SettingValues;
/** Entries that do something instead of holding a value. */
export type SettingAction = 'controls' | 'fullscreen' | 'benchmark';
export type SettingGroup = 'Picture' | 'Sound' | 'Mouse' | 'Game';

interface Base {
  label: string;
  group: SettingGroup;
  hint?: string;
  /** Also in the pause menu. */
  pause: boolean;
}
export type SettingDef = Base &
  (
    | { kind: 'choice'; id: 'graphics'; options: readonly { id: PresetName; label: string }[] }
    | { kind: 'choice'; id: 'subtitles'; options: readonly { id: SubtitleLanguage; label: string }[] }
    | { kind: 'range'; id: NumberSetting; min: number; max: number; step: number; format: (v: number) => string }
    | { kind: 'toggle'; id: ToggleSetting }
    | { kind: 'action'; id: SettingAction }
  );
type Of<T> = { [K in SettingId]: SettingValues[K] extends T ? K : never }[SettingId];
export type NumberSetting = Of<number>;
export type ToggleSetting = Of<boolean>;

const percent = (v: number): string => `${Math.round(v * 100)} %`;
const PRESET_LABELS: Record<PresetName, string> = { low: 'Low', medium: 'Medium', high: 'High' };
const SUBTITLE_LABELS: Record<SubtitleLanguage, string> = { en: 'English', ru: 'Russian', both: 'Both', off: 'Off' };
const volume = (id: (typeof VOLUMES)[number], label: string): SettingDef => ({ kind: 'range', id, label, group: 'Sound', pause: true, min: 0, max: 1, step: 0.05, format: percent });

export const SETTINGS: readonly SettingDef[] = [
  { kind: 'choice', id: 'graphics', label: 'Graphics', group: 'Picture', pause: false, hint: 'A change reloads the game', options: PRESET_NAMES.map((id) => ({ id, label: PRESET_LABELS[id] })) },
  { kind: 'range', id: 'brightness', label: 'Brightness', group: 'Picture', pause: true, min: 0.7, max: 1.3, step: 0.05, format: percent },
  { kind: 'action', id: 'fullscreen', label: 'Fullscreen', group: 'Picture', pause: false },
  volume('master', 'Volume'),
  volume('engines', 'Engines'),
  volume('cockpit', 'Cockpit'),
  volume('warnings', 'Warnings'),
  volume('voice', 'Radio'),
  volume('weather', 'Weather'),
  { kind: 'choice', id: 'subtitles', label: 'Subtitles', group: 'Sound', pause: true, options: SUBTITLE_LANGUAGES.map((id) => ({ id, label: SUBTITLE_LABELS[id] })) },
  { kind: 'toggle', id: 'breathing', label: 'Pilot breathing', group: 'Sound', pause: true },
  { kind: 'range', id: 'mouseSensitivity', label: 'Mouse sensitivity', group: 'Mouse', pause: true, min: 0.2, max: 3, step: 0.1, format: (v) => v.toFixed(1) },
  { kind: 'toggle', id: 'mouseStick', label: 'Mouse as stick (M)', group: 'Mouse', pause: true },
  { kind: 'action', id: 'controls', label: 'Controls', group: 'Game', pause: true },
  { kind: 'toggle', id: 'fpsCounter', label: 'Fps counter', group: 'Game', pause: false },
  { kind: 'action', id: 'benchmark', label: 'Performance benchmark', group: 'Game', pause: false },
];

/** The settings of one menu, in order. */
export const settingsFor = (menu: 'main' | 'pause'): readonly SettingDef[] => SETTINGS.filter((s) => menu === 'main' || s.pause);

/** Sound settings share one key and the preset has its own functions; the rest have a key each. */
const KEYS = { brightness: 'mig29.brightness', subtitles: 'mig29.subtitles', mouseSensitivity: 'mig29.mouseSens', mouseStick: 'mig29.mouseStick', fpsCounter: 'mig29.fps' } as const;
type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** The one place that knows the values. Both menus and the game read them here and are told of changes. */
export class Settings {
  private readonly values: SettingValues;
  private readonly listeners: ((id: SettingId) => void)[] = [];

  constructor(private readonly storage: Store) {
    const read = (key: string): string | null => {
      try {
        return storage.getItem(key);
      } catch {
        return null; // storage is blocked
      }
    };
    this.values = {
      ...DEFAULT_SOUND,
      ...parseSound(read(SOUND_KEY)),
      graphics: loadPresetName({ getItem: read }),
      brightness: this.within('brightness', parseFloat(read(KEYS.brightness) ?? ''), 1),
      subtitles: SUBTITLE_LANGUAGES.find((l) => l === read(KEYS.subtitles)) ?? 'en',
      mouseSensitivity: this.within('mouseSensitivity', parseFloat(read(KEYS.mouseSensitivity) ?? ''), 1),
      mouseStick: read(KEYS.mouseStick) === '1',
      fpsCounter: read(KEYS.fpsCounter) === '1',
    };
  }

  get<K extends SettingId>(id: K): SettingValues[K] {
    return this.values[id];
  }

  get sound(): Readonly<SoundSettings> {
    return this.values;
  }

  /** Stores a value and tells everybody. A value that is not allowed changes nothing. */
  set<K extends SettingId>(id: K, v: SettingValues[K]): void {
    const old = this.values[id];
    if (typeof v !== typeof old || (id === 'graphics' && !isPresetName(v)) || (id === 'subtitles' && !SUBTITLE_LANGUAGES.includes(v as SubtitleLanguage))) return;
    const next = typeof v === 'number' ? (this.within(id as NumberSetting, v, old as number) as SettingValues[K]) : v;
    if (next === old) return;
    this.values[id] = next;
    this.save(id);
    for (const f of this.listeners) f(id);
  }

  onChange(f: (id: SettingId) => void): void {
    this.listeners.push(f);
  }

  private within(id: NumberSetting, v: number, otherwise: number): number {
    const d = SETTINGS.find((s) => s.id === id) as Extract<SettingDef, { kind: 'range' }>;
    return Number.isFinite(v) ? Math.max(d.min, Math.min(d.max, v)) : otherwise;
  }

  private save(id: SettingId): void {
    const v = this.values;
    try {
      if (id === 'graphics') savePresetName(v.graphics, this.storage);
      else if (id === 'subtitles' || id === 'brightness' || id === 'mouseSensitivity') this.storage.setItem(KEYS[id], String(v[id]));
      else if (id === 'mouseStick' || id === 'fpsCounter') this.storage.setItem(KEYS[id], v[id] ? '1' : '0');
      else this.storage.setItem(SOUND_KEY, JSON.stringify(Object.fromEntries([...VOLUMES, 'breathing' as const].map((k) => [k, v[k]]))));
    } catch {
      // storage is blocked: the value lasts until the page closes
    }
  }
}
