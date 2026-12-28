import phraseData from '../../data/radio/phrases.json';
import clipData from '../../data/radio/clips.json';

export type Speaker = 'pilot' | 'gc' | 'warning';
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
  /** What is spoken, with numbers as words. */
  say?: string;
  /** Part of a talk-down: true only now. The lines of one call share a subtitle, and nothing of it is ever repeated. */
  live?: boolean;
}
export interface Clip { file: string; seconds: number }

export const SPEAKERS = phraseData.speakers as Record<Speaker, { ru: string; en: string }>;
export const PHRASES = new Map((phraseData.phrases as Phrase[]).map((p) => [p.id, p]));
export const CLIPS = (clipData as { clips: Record<string, Clip[]> }).clips;

/** The recordings of a line. One that is not recorded yet is silent and lasts as long as it would take to say. */
export function takesOf(p: Phrase): readonly Clip[] {
  return CLIPS[p.id] ?? [{ file: '', seconds: (p.live ? 0.3 : 0.9) + (p.say ?? p.ru).length * 0.077 }];
}

export function phrase(id: string): Phrase {
  const p = PHRASES.get(id);
  if (!p) throw new Error(`Unknown radio phrase: ${id}`);
  return p;
}
