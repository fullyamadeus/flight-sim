import { Color, Vector3 } from 'three';
import raw from '../../data/time-of-day.json';

export type TimeOfDay = 'dawn' | 'day' | 'dusk' | 'night';

/** One time of day as the drawing uses it. The simulation itself does not read it. */
export interface TimeLook {
  /** Flights begin with the lights on and the checklist asks for them. The only value here that matters to a flight's start. */
  dark: boolean;
  /** Unit vector to the sun; at night to the moon. Below the horizon at dusk. */
  toSun: Vector3;
  /** Unit vector to where the directional light comes from: the sun, the moon, at dusk the bright part of the sky. */
  toLight: Vector3;
  light: { color: Color; intensity: number; shadow: number };
  hemisphere: { sky: Color; ground: Color; intensity: number };
  ambient: { color: Color; intensity: number };
  horizon: Color;
  zenith: Color;
  /** Sun or moon: its disc, halo and glint on the sea. */
  disc: Color;
  /** Light above the horizon on the side of the sun. */
  glow: Color;
  /** Distance at sea level at which only 5 % of the contrast is left. */
  visibility_m: number;
  /** Light in the water, 1 = day; `glint`: 1 = the sea glitters on Medium and High. */
  sea: { body: number; glint: number };
  /** 0 .. 1. */
  stars: number;
  /** Lights of the airfield, towns and windows, 0 .. 1. */
  lamps: number;
  /** Gain of the afterburner flame, 1 = day. */
  flame: number;
  /** Strength of the HUD symbols and of the warning lamps, 1 = day: the eye is adapted to the dark. */
  hud: number;
  warningLamps: number;
  /** Least light in the cockpit, so that a dark one can still be used. */
  cockpitFill: number;
}

interface RawTime {
  dark: boolean;
  sun: { direction?: number[]; elevation_deg?: number; azimuth_deg?: number };
  light: { color: string; intensity: number; shadow: number; elevation_deg?: number };
  hemisphere: { sky: string; ground: string; intensity: number };
  ambient: { color: string; intensity: number };
  sky: { horizon: string; zenith: string; disc: string; glow: string; visibility_m: number };
  sea: { body: number; glint: number };
  stars: number; lamps: number; flame: number; hud: number; warningLamps: number; cockpitFill: number;
}

/** Elevation above the horizon and azimuth (true, clockwise) to a unit vector: x east, y up, z south. */
export function skyDirection(elevation_deg: number, azimuth_deg: number): Vector3 {
  const e = (elevation_deg * Math.PI) / 180, a = (azimuth_deg * Math.PI) / 180;
  return new Vector3(Math.cos(e) * Math.sin(a), Math.sin(e), -Math.cos(e) * Math.cos(a));
}

function look(t: RawTime): TimeLook {
  const { direction, elevation_deg = 0, azimuth_deg = 0 } = t.sun;
  const toSun = direction ? new Vector3().fromArray(direction).normalize() : skyDirection(elevation_deg, azimuth_deg);
  const c = (s: string): Color => new Color(s);
  return {
    dark: t.dark,
    toSun,
    toLight: t.light.elevation_deg === undefined ? toSun.clone() : skyDirection(t.light.elevation_deg, azimuth_deg),
    light: { ...t.light, color: c(t.light.color) },
    hemisphere: { ...t.hemisphere, sky: c(t.hemisphere.sky), ground: c(t.hemisphere.ground) },
    ambient: { ...t.ambient, color: c(t.ambient.color) },
    horizon: c(t.sky.horizon), zenith: c(t.sky.zenith), disc: c(t.sky.disc), glow: c(t.sky.glow), visibility_m: t.sky.visibility_m,
    sea: t.sea, stars: t.stars, lamps: t.lamps, flame: t.flame, hud: t.hud, warningLamps: t.warningLamps, cockpitFill: t.cockpitFill,
  };
}

export const TIMES = Object.fromEntries(Object.entries(raw.times).map(([k, v]) => [k, look(v as RawTime)])) as Record<TimeOfDay, TimeLook>;
