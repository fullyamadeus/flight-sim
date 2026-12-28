import { SPEAKERS } from './phrases';
import type { Spoken } from './RadioChannel';

export const SUBTITLE_LANGUAGES = ['en', 'ru', 'both', 'off'] as const;
export type SubtitleLanguage = (typeof SUBTITLE_LANGUAGES)[number];
export interface Subtitle { speaker: string; lines: string[] }

/** What to show while a line is spoken. The voice is always Russian. */
export function subtitle(now: Spoken | null, language: SubtitleLanguage): Subtitle | null {
  if (!now || language === 'off') return null;
  const { who, ru, en } = now.phrase;
  return {
    speaker: SPEAKERS[who][language === 'ru' ? 'ru' : 'en'],
    lines: language === 'both' ? [ru, en] : [language === 'ru' ? ru : en],
  };
}
