import type { WeatherSoundState } from '../audio/weatherMix';
import type { SoundState } from '../audio/mix';
import type { AirMass } from '../sim/AirMass';
import { WEATHERS } from '../data/weather';
import type { WeatherView } from '../weather/WeatherView';

/** What of the weather is heard in the flight, from what the aircraft does and what is drawn round the camera. */
export function weatherSound(view: Pick<WeatherView, 'rainHere' | 'weather'>, air: Pick<AirMass, 'speed' | 'mean'>, s: SoundState, canopyLost: boolean, onPaved: boolean): WeatherSoundState {
  const w = WEATHERS[view.weather];
  return {
    rain: w.look.rain > 0 ? (view.rainHere / w.look.rain) * w.sound.rain : 0,
    wind: air.speed, meanWind: air.mean, windLevel: w.sound.wind,
    interior: s.interior, canopy: canopyLost ? 1 : s.canopy, camDist: s.camDist,
    ias: s.ias, groundSpeed: s.groundSpeed, wetRoll: s.onGround && onPaved && w.sim.wet,
  };
}

/** Beside the parked aircraft in the main menu. */
export function menuWeatherSound(view: Pick<WeatherView, 'rainHere' | 'weather'>, air: Pick<AirMass, 'speed' | 'mean'>, camDist: number): WeatherSoundState {
  const w = WEATHERS[view.weather];
  return { rain: w.look.rain > 0 ? (view.rainHere / w.look.rain) * w.sound.rain : 0, wind: air.speed, meanWind: air.mean, windLevel: w.sound.wind, interior: false, canopy: 0, camDist, ias: 0, groundSpeed: 0, wetRoll: false };
}
