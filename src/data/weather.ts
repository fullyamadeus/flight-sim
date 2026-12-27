/** The five weathers. `sim` acts on the aircraft; everything else is only drawn and heard. */
import raw from '../../data/weather.json';

export type Weather = 'clear' | 'scattered' | 'overcast' | 'rain' | 'storm';

export interface WeatherSim { wind_mps: number; gust_mps: number; turbulence_mps: number; wet: boolean }
export interface CloudLayer {
  base_m: number; top_m: number;
  /** A layer without gaps; otherwise single clouds. */
  closed: boolean;
  /** How ragged the underside is, and how bright its dark parts are against its bright ones, 0 .. 1. */
  torn: number; dark: number;
}
export interface WeatherLook {
  /** Light under the clouds against the clear sky, how grey it is, and what is left of the sun's direct share, 0 .. 1. */
  light: number; grey: number; direct: number;
  /** Below the clouds; 0 = as the time of day has it. */
  visibility_m: number;
  /** Lamps that burn even by day. */
  lamps: number;
  /** Rain in the air, 0 .. 1. */
  rain: number;
  lightning: boolean; hud: number;
}
export interface WeatherSound { rain: number; wind: number; thunder: number }
export interface WeatherKind { sim: WeatherSim; cloud: CloudLayer | null; look: WeatherLook; sound: WeatherSound }

export const WEATHERS = raw.kinds as Record<Weather, WeatherKind>;
export const AIR = raw.air as Omit<typeof raw.air, 'groundAngle_deg'> & { groundAngle_deg: [number, number] };
export const WET = raw.wet;
export const RAIN = raw.rain;
/** How far lamps shine through the haze; see `PIERCE` in Lamps.ts. */
export const LAMP_REACH = raw.lampReach as Record<Weather, number> & { source: string };
export const CLOUD_AIR = raw.cloudAir;
export const LIGHTNING = raw.lightning as Omit<typeof raw.lightning, 'every_s' | 'strokes'> & { every_s: [number, number]; strokes: [number, number] };

/** Rain or storm: the lights are on even by day. */
export const isGloomy = (w: Weather): boolean => WEATHERS[w].look.lamps > 0;
