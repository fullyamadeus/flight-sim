/** Sound settings. src/settings.ts defines them for the menus and stores them. */
export interface SoundSettings {
  master: number;
  engines: number;
  cockpit: number;
  warnings: number;
  voice: number;
  weather: number;
  breathing: boolean;
}

export const VOLUMES = ['master', 'engines', 'cockpit', 'warnings', 'voice', 'weather'] as const;
export const DEFAULT_SOUND: Readonly<SoundSettings> = { master: 0.8, engines: 1, cockpit: 1, warnings: 1, voice: 1, weather: 1, breathing: true };
export const SOUND_KEY = 'mig29.sound';

/** Settings from stored text; anything missing or unusable gets its default. */
export function parseSound(text: string | null): SoundSettings {
  const out: SoundSettings = { ...DEFAULT_SOUND };
  try {
    const raw = JSON.parse(text ?? '{}') as Partial<Record<keyof SoundSettings, unknown>> | null;
    for (const k of VOLUMES) {
      const v = raw?.[k];
      if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.max(0, Math.min(1, v));
    }
    if (typeof raw?.breathing === 'boolean') out.breathing = raw.breathing;
  } catch {
    // not JSON: defaults
  }
  return out;
}
