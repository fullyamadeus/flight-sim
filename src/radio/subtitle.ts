import { SPEAKERS } from './phrases';
import type { Spoken } from './RadioChannel';

export const SUBTITLE_LANGUAGES = ['en', 'ru', 'both', 'off'] as const;
export type SubtitleLanguage = (typeof SUBTITLE_LANGUAGES)[number];
export interface Subtitle { speaker: string; lines: string[] }

/** What to show while a line is spoken. The voice is always Russian. A line without a recording is shown even with subtitles off: nobody would know of it. */
export function subtitle(now: Spoken | null, language: SubtitleLanguage): Subtitle | null {
  if (!now || (language === 'off' && now.clip.file)) return null;
  const { who } = now.phrase;
  const all = now.call ?? [now.phrase];
  const ru = all.map((p) => p.ru).join(' '), en = all.map((p) => p.en).join(' ');
  return {
    speaker: SPEAKERS[who][language === 'ru' ? 'ru' : 'en'],
    lines: language === 'both' ? [ru, en] : [language === 'ru' ? ru : en],
  };
}
