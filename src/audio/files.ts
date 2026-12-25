import sounds from '../../data/aircraft/mig29a-sound/sounds.json';

/** Sound name → loop points, s; no loop = played once. */
export const SOUNDS = sounds as unknown as Record<string, { loop?: [number, number] }>;

const urls = import.meta.glob<string>('../../data/aircraft/mig29a-sound/*.mp3', { eager: true, query: '?url', import: 'default' });

/** The MP3 bytes of one sound. */
export async function fetchSound(name: string): Promise<ArrayBuffer> {
  const url = urls[`../../data/aircraft/mig29a-sound/${name}.mp3`];
  if (!url) throw new Error(`no file for sound '${name}'`);
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.arrayBuffer();
}
