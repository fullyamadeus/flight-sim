/**
 * Light, haze and lamps under, in and above the clouds. The result is an ordinary TimeLook, so everything that is
 * drawn by the time of day follows the weather without knowing of it. Pure: no drawing here.
 */
import { Color, Vector3 } from 'three';
import type { TimeLook } from '../data/timeOfDay';
import { CLOUD_AIR, type WeatherKind } from '../data/weather';

export const luminance = (c: Color): number => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
export const smoothstep = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Light on level ground, all sources together. */
export function groundLight(t: TimeLook): number {
  return t.light.intensity * luminance(t.light.color) * Math.max(0, t.toLight.y) + t.hemisphere.intensity * luminance(t.hemisphere.sky) + t.ambient.intensity * luminance(t.ambient.color);
}

/** Where the camera is in the layers of the weather. */
export interface CloudPlace {
  /** Part of the clear sky's light that comes through: 0 at the underside .. 1 at the top. */
  light: number;
  /** Out of the top of a closed layer: sun, moon, stars and shadows are there, 0 .. 1. */
  open: number;
  /** In the white of a cloud, 0 .. 1. */
  inside: number;
}
/** Over this height above and below the top the sun comes out, m. ESTIMATED. */
const BREAK = 160;

/** `top`: height of the cloud top right here, m. `inside`: from the clouds that are really there. */
export function placeInClouds(k: WeatherKind, y: number, top = k.cloud?.top_m ?? 0, inside = 0): CloudPlace {
  const c = k.cloud;
  if (!c) return { light: 1, open: 1, inside: 0 };
  if (!c.closed) return { light: smoothstep(c.base_m, c.top_m, y), open: 1 - 0.75 * inside, inside };
  const e = CLOUD_AIR.edge_m;
  return {
    light: smoothstep(c.base_m, top, y),
    open: smoothstep(top - BREAK, top + BREAK * 0.4, y),
    inside: smoothstep(c.base_m - e, c.base_m + e * 0.4, y) * (1 - smoothstep(top - e * 0.4, top + e, y)),
  };
}

/** Visibility at the camera, m. `clear`: what the time of day has. The eye judges it by its logarithm. */
export function visibility(k: WeatherKind, p: CloudPlace, y: number, clear: number): number {
  const c = k.cloud;
  if (!c || !k.look.visibility_m) return clear;
  const above = c.closed ? p.open : smoothstep(c.base_m, c.top_m, y);
  const air = Math.log(k.look.visibility_m) * (1 - above) + Math.log(clear) * above;
  return Math.exp(air + (Math.log(CLOUD_AIR.visibility_m) - air) * p.inside);
}

/** Grey of a cloudy day is slightly blue. */
const COOL = [0.93, 1.0, 1.1] as const;
function tone(out: Color, from: Color, grey: number, gain: number): void {
  const l = luminance(from);
  out.setRGB(from.r + (l * COOL[0] - from.r) * grey, from.g + (l * COOL[1] - from.g) * grey, from.b + (l * COOL[2] - from.b) * grey).multiplyScalar(gain);
}
const add = (o: Color, c: Color, s: number): Color => o.setRGB(o.r + c.r * s, o.g + c.g * s, o.b + c.b * s);
const FLASH = new Color(0.82, 0.9, 1);
/** Lightning on the ground, and on haze and cloud, at full strength. ESTIMATED: about a third of a clear day. */
const FLASH_LIGHT = 0.7, FLASH_HAZE = 0.13;

/** A look of its own that is worked out anew for every frame; nothing is allocated. */
export class WeatherLook {
  readonly look: TimeLook;
  /** What the clouds themselves look like from beneath and inside. */
  readonly cloud = new Color();

  constructor(t: TimeLook) {
    this.look = {
      ...t, toSun: new Vector3(), toLight: new Vector3(), light: { ...t.light, color: new Color() }, ambient: { ...t.ambient, color: new Color() },
      hemisphere: { ...t.hemisphere, sky: new Color(), ground: new Color() }, horizon: new Color(), zenith: new Color(), disc: new Color(), glow: new Color(), sea: { ...t.sea },
    };
  }

  /** `flash`: light of the lightning now, 0 .. 1. */
  set(t: TimeLook, k: WeatherKind, p: CloudPlace, flash = 0): TimeLook {
    const { look: o } = this, w = k.look, under = 1 - p.light, grey = w.grey * under;
    const gain = 1 - (1 - w.light) * under;
    // Sun or moon: gone under a closed layer, and what it gave is then spread over the sky.
    const direct = w.direct > 0 ? (1 - (1 - w.direct) * under) * p.open : p.open;
    o.toSun.copy(t.toSun); o.toLight.copy(t.toLight);
    tone(o.light.color, t.light.color, grey * 0.5, 1); o.light.intensity = t.light.intensity * direct; o.light.shadow = t.light.shadow * p.open;
    tone(o.hemisphere.sky, t.hemisphere.sky, grey, 1); tone(o.hemisphere.ground, t.hemisphere.ground, grey, 1);
    tone(o.ambient.color, t.ambient.color, grey, 1); o.ambient.intensity = t.ambient.intensity * gain;
    const sun = o.light.intensity * luminance(o.light.color) * Math.max(0, t.toLight.y), amb = o.ambient.intensity * luminance(o.ambient.color);
    o.hemisphere.intensity = Math.max(0, groundLight(t) * gain - sun - amb) / Math.max(1e-6, luminance(o.hemisphere.sky));
    tone(o.horizon, t.horizon, grey, gain); tone(o.zenith, t.zenith, grey, gain);
    const seen = k.cloud?.closed ? p.open : 1 - p.inside;
    o.disc.copy(t.disc).multiplyScalar(seen); tone(o.glow, t.glow, grey * 0.6, seen + (1 - seen) * 0.12);
    o.stars = t.stars * seen; o.sea.body = t.sea.body * gain; o.sea.glint = seen > 0.02 ? t.sea.glint : 0;
    o.lamps = Math.max(t.lamps, w.lamps); o.hud = t.hud * (1 - (1 - w.hud) * under);
    o.dark = t.dark; o.flame = t.flame; o.warningLamps = t.warningLamps; o.cockpitFill = t.cockpitFill; o.visibility_m = t.visibility_m;
    // Cloud as seen from beneath: the colour of the haze, a little brighter. Inside it that is all there is.
    tone(this.cloud, t.horizon, Math.max(grey, 0.8), gain * (1.05 + 0.1 * p.light));
    o.horizon.lerp(this.cloud, p.inside); o.zenith.lerp(this.cloud, p.inside);
    if (flash > 0) {
      const dark = 1 - 0.65 * p.open;
      add(o.ambient.color.multiplyScalar(o.ambient.intensity), FLASH, flash * FLASH_LIGHT * 0.45 * dark); o.ambient.intensity = 1;
      o.hemisphere.ground.multiplyScalar(o.hemisphere.intensity);
      add(o.hemisphere.sky.multiplyScalar(o.hemisphere.intensity), FLASH, flash * FLASH_LIGHT * dark); o.hemisphere.intensity = 1;
      for (const c of [o.horizon, this.cloud]) add(c, FLASH, flash * FLASH_HAZE * dark);
    }
    return o;
  }
}
