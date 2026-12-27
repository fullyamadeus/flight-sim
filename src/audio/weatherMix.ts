// What the weather sounds like in a given state. Pure functions, no Web Audio, as in mix.ts.
// All tuning numbers in this file are ESTIMATED (set by level and spectrum against the aircraft, not from a source).

export interface WeatherSoundState {
  /** Rain at the listener, 0 .. 1: none above it, inside a shelter or in dry weather. */
  rain: number;
  /** Speed of the wind at the aircraft now and on average, m/s, and how much of it is heard. */
  wind: number; meanWind: number; windLevel: number;
  /** Camera in the cockpit, canopy 0 = closed .. 1 = open; outside: distance to the aircraft, m. */
  interior: boolean; canopy: number; camDist: number;
  /** Indicated airspeed and ground speed, m/s. */
  ias: number; groundSpeed: number;
  /** A main wheel rolls on wet ground. */
  wetRoll: boolean;
}
export type WeatherLoopId = 'soft1' | 'soft2' | 'hard1' | 'hard2' | 'rush' | 'open1' | 'open2' | 'skin' | 'wind1' | 'wind2' | 'wetRoll';
/** `out`: goes through the canopy when it is closed. `sway`: seconds in which its loudness wanders by itself, 0 = steady. */
export const WEATHER_LOOPS: Record<WeatherLoopId, { file: string; out: boolean; pan: number; sway: number }> = {
  soft1: { file: 'canopy-soft-1', out: false, pan: -0.45, sway: 37 }, soft2: { file: 'canopy-soft-2', out: false, pan: 0.45, sway: 53 },
  hard1: { file: 'canopy-hard-1', out: false, pan: -0.4, sway: 29 }, hard2: { file: 'canopy-hard-2', out: false, pan: 0.4, sway: 41 },
  rush: { file: 'canopy-rush', out: false, pan: 0, sway: 0 },
  open1: { file: 'rain-open-1', out: true, pan: -0.5, sway: 47 }, open2: { file: 'rain-open-2', out: true, pan: 0.5, sway: 31 },
  skin: { file: 'rain-skin', out: true, pan: 0, sway: 43 },
  wind1: { file: 'storm-wind', out: false, pan: -0.55, sway: 23 }, wind2: { file: 'storm-wind', out: false, pan: 0.55, sway: 34 },
  wetRoll: { file: 'wet-roll', out: true, pan: 0, sway: 0 },
};
export interface WeatherMix {
  loops: Record<WeatherLoopId, { gain: number; rate: number; cut: number }>;
  outGain: number; outCut: number;
  /** Single drops on the glass: how many a second, how loud, how bright (Hz). */
  drops: { rate: number; gain: number; cut: number };
}

const clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x));
const smooth = (a: number, b: number, x: number): number => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

export function weatherMix(s: WeatherSoundState): WeatherMix {
  const loops = {} as WeatherMix['loops'];
  const set = (id: WeatherLoopId, gain: number, rate = 1, cut = 20000): void => { loops[id] = { gain: Math.max(0, gain), rate, cut }; };
  const open = s.interior ? clamp(s.canopy * 2.5) : 1, v = s.ias, R = clamp(s.rain);
  // A gust throws more rain at the glass. In step with the wind that the simulation blows with.
  const gust = s.meanWind > 1 ? clamp(1 + 1.3 * (s.wind / s.meanWind - 1), 0.45, 1.9) : 1;

  // On the closed canopy: a patter when parked; with speed each drop hits harder and more of them do, until the airflow drowns them.
  const glass = s.interior ? (1 - open) * R * (0.45 + 0.55 * R) * gust : 0;
  const drown = 1 - 0.75 * smooth(85, 210, v);
  const soft = 0.68 * (1 - 0.75 * smooth(30, 95, v)), hard = (0.5 * R * R + 1.3 * smooth(4, 80, v)) * drown;
  const bright = 2600 + 1800 * R + 42 * v;
  set('soft1', glass * soft, 1, bright); set('soft2', glass * soft, 1.03, bright);
  set('hard1', glass * hard * 0.5, 0.97 + v / 420, bright); set('hard2', glass * hard * 0.5, 1 + v / 420, bright);
  set('rush', glass * 0.75 * smooth(35, 120, v) * drown, 1 + v / 260, 2000 + 40 * v);
  const drops = { rate: s.interior ? (1 - open) * R * (0.5 + 0.5 * gust) * (17 + 0.35 * v) : 0, gain: (0.68 + 0.4 * R) * (1 + 0.2 * clamp(v / 50)) * (1 - smooth(60, 130, v)), cut: 3800 + 90 * v };

  // Open rain: all round outside, and in the cockpit with the canopy open. Fades under the airflow of a fast flight.
  const calm = 1 - 0.8 * smooth(40, 140, v);
  set('open1', 0.62 * R * (0.7 + 0.3 * gust) * calm); set('open2', 0.36 * R * (0.7 + 0.3 * gust) * calm);
  set('skin', 0.5 * R * calm * (s.interior ? 0.7 : clamp(28 / Math.max(28, s.camDist), 0.1)));

  // Wind round the parked aircraft; once it moves its own airflow takes over.
  const blow = s.windLevel * clamp(s.wind / 18, 0, 1.6) ** 1.6 * (1 - smooth(25, 80, Math.max(s.groundSpeed, v - s.wind)));
  const cut = (s.interior ? 380 + 1400 * open : 1700) + 45 * s.wind;
  set('wind1', 0.75 * blow * (s.interior ? 0.6 + 0.4 * open : 1), 0.62 + s.wind / 42, cut); set('wind2', 0.6 * blow * (s.interior ? 0.6 + 0.4 * open : 1), 0.5 + s.wind / 46, cut * 0.8);

  const roll = s.wetRoll ? clamp(s.groundSpeed / 70) : 0;
  set('wetRoll', (s.interior ? 2.2 : clamp(40 / Math.max(40, s.camDist), 0.05)) * 0.6 * roll ** 1.2, 0.75 + s.groundSpeed / 160, 1200 + 110 * s.groundSpeed);
  return { loops, outGain: 0.2 + 0.8 * open, outCut: 700 * (16000 / 700) ** open, drops };
}

export interface ThunderMix { name: string; gain: number; rate: number; cut: number }
/** `distance` to the lightning, m; `above`: 0 below the clouds .. 1 over them, where it is dull; `pick` 0 .. 1 chooses the variant. */
export function thunderMix(distance: number, above: number, interior: boolean, canopy: number, pick: number): ThunderMix {
  const near = distance < 2600, n = 1 + Math.min(3, Math.floor(pick * 4)), shut = interior ? 1 - clamp(canopy * 2.5) : 0;
  return {
    name: `thunder-${near ? 'near' : 'far'}-${n}`,
    // Louder than it would be over running engines: it is meant to be noticed.
    gain: (near ? 2.1 * clamp((1000 / Math.max(distance, 500)) ** 0.5, 0.4, 1.3) : 1.7 * clamp((2600 / distance) ** 0.7, 0.25, 1)) * (1 - 0.45 * above) * (1 - 0.2 * shut),
    rate: 0.92 + 0.16 * ((pick * 29) % 1),
    cut: Math.max(110, 11000 * Math.exp(-distance / 1500) + 260) * (1 - 0.8 * above) * (1 - 0.45 * shut),
  };
}
