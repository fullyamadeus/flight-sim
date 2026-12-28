import type { WeatherMeta } from './WeatherAudio';
import weather from '../../data/weather-sound/sounds.json';
import sounds from '../../data/aircraft/mig29a-sound/sounds.json';

/** Sound name → loop points, s; no loop = played once. */
export const SOUNDS = sounds as unknown as Record<string, { loop?: [number, number] }>;

const urls = import.meta.glob<string>('../../data/aircraft/mig29a-sound/*.mp3', { eager: true, query: '?url', import: 'default' });

export const WEATHER_SOUNDS = weather as unknown as WeatherMeta;
const weatherUrls = import.meta.glob<string>('../../data/weather-sound/*.{mp3,wav}', { eager: true, query: '?url', import: 'default' });

const radioUrls = import.meta.glob<string>('../../data/radio/audio/*.mp3', { eager: true, query: '?url', import: 'default' });

/** The MP3 bytes of one radio clip, by file name. */
export async function fetchRadioClip(file: string): Promise<ArrayBuffer> {
  const url = radioUrls[`../../data/radio/audio/${file}`];
  if (!url) throw new Error(`no radio clip '${file}'`);
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.arrayBuffer();
}

/** The bytes of one weather sound. */
export async function fetchWeatherSound(name: string): Promise<ArrayBuffer> {
  const url = weatherUrls[`../../data/weather-sound/${name}.mp3`] ?? weatherUrls[`../../data/weather-sound/${name}.wav`];
  if (!url) throw new Error(`no file for weather sound '${name}'`);
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.arrayBuffer();
}

/** The MP3 bytes of one sound. */
export async function fetchSound(name: string): Promise<ArrayBuffer> {
  const url = urls[`../../data/aircraft/mig29a-sound/${name}.mp3`];
  if (!url) throw new Error(`no file for sound '${name}'`);
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.arrayBuffer();
}
