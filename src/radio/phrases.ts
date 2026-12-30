import phraseData from '../../data/radio/phrases.json';
import clipData from '../../data/radio/clips.json';

export type Speaker = 'pilot' | 'gc' | 'command' | 'warning';
export interface Phrase {
  id: string;
  who: Speaker;
  /** intercom: plug-in line at the stand; radio: over the air; cockpit: voice warning. */
  ch: 'intercom' | 'radio' | 'cockpit';
  /** 1 routine, 2 urgent, 3 voice warning. A higher one interrupts a lower one. */
  prio: number;
  /** A line that has waited longer than this is dropped: it would no longer be true. */
  maxAge_s: number;
  ru: string;
  en: string;
  /** Part of a talk-down: true only now. The lines of one call share a subtitle, and nothing of it is ever repeated. */
  live?: boolean;
  /** Not recorded yet: a subtitle only. */
  unvoiced?: boolean;
}
export interface Clip { file: string; seconds: number }

export const SPEAKERS = phraseData.speakers as Record<Speaker, { ru: string; en: string }>;
export const PHRASES = new Map((phraseData.phrases as Phrase[]).map((p) => [p.id, p]));
export const CLIPS = (clipData as { clips: Record<string, Clip[]> }).clips;

/** The recordings of a line. One without any still takes its time, long enough to read the subtitle; ESTIMATED. */
export function clipsOf(p: Phrase): readonly Clip[] {
  return CLIPS[p.id] ?? [{ file: '', seconds: Math.max(1.5, 0.8 + p.en.length * 0.055) }];
}

export function phrase(id: string): Phrase {
  const p = PHRASES.get(id);
  if (!p) throw new Error(`Unknown radio phrase: ${id}`);
  return p;
}
