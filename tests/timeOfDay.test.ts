import { AmbientLight, Color, DirectionalLight, HemisphereLight, ShaderMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { PRESET_NAMES, preset } from '../src/Graphics';
import { TIMES, skyDirection, type TimeOfDay } from '../src/data/timeOfDay';
import { applyLights } from '../src/render/lights';
import { Atmosphere } from '../src/world/Atmosphere';

const NAMES = Object.keys(TIMES) as TimeOfDay[];
const luminance = (c: Color): number => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

describe('times of day', () => {
  it('day has the light of the build before M4.5a', () => {
    const [sun, fill, ambient] = [new DirectionalLight(), new HemisphereLight(), new AmbientLight()];
    applyLights(TIMES.day, sun, fill, ambient);
    expect([sun.color.getHex(), sun.intensity]).toEqual([0xfff4e6, 2.4]);
    expect([fill.color.getHex(), fill.groundColor.getHex(), fill.intensity]).toEqual([0xbfd2e6, 0x4a4a3c, 0.9]);
    expect([ambient.color.getHex(), ambient.intensity]).toEqual([0xffffff, 0.15]);
    const t = TIMES.day;
    expect([t.horizon, t.zenith, t.disc].map((c) => c.getHex())).toEqual([0xb4c0c8, 0x4f7299, 0xfff0d8]);
    expect(t.toSun.toArray()).toEqual(t.toLight.toArray());
    expect(t.toSun.x / t.toSun.y).toBeCloseTo(-0.45 / 0.64);
    expect([t.visibility_m, t.glow.getHex(), t.sea.body, t.sea.glint, t.stars, t.lamps, t.flame, t.hud, t.warningLamps, t.cockpitFill]).toEqual([45_000, 0, 1, 0, 0, 0, 1, 1, 1, 0]);
  });

  it('has the sun in the east at dawn, below the western horizon at dusk, and a moon at night', () => {
    const elevation = (n: TimeOfDay): number => (Math.asin(TIMES[n].toSun.y) * 180) / Math.PI;
    expect(elevation('dawn')).toBeCloseTo(4);
    expect(TIMES.dawn.toSun.x).toBeGreaterThan(0.9);
    expect(elevation('dusk')).toBeCloseTo(-4);
    expect(TIMES.dusk.toSun.x).toBeLessThan(-0.9);
    expect(elevation('night')).toBeCloseTo(35);
    expect(skyDirection(0, 0).z).toBeCloseTo(-1); // north
  });

  it('gets darker from day to night in everything together', () => {
    const [day, dawn, dusk, night] = (['day', 'dawn', 'dusk', 'night'] as const).map((n) => TIMES[n]);
    for (const f of [
      (t: typeof day) => luminance(t!.horizon),
      (t: typeof day) => luminance(t!.zenith),
      (t: typeof day) => t!.hemisphere.intensity * luminance(t!.hemisphere.sky),
      (t: typeof day) => t!.ambient.intensity,
      (t: typeof day) => t!.sea.body,
      (t: typeof day) => t!.hud,
      (t: typeof day) => t!.warningLamps,
    ]) {
      expect(f(day)).toBeGreaterThan(f(dawn));
      expect(f(dawn)).toBeGreaterThan(f(dusk));
      expect(f(dusk)).toBeGreaterThan(f(night));
      expect(f(night)).toBeGreaterThan(0);
    }
    // Dark blue rather than black.
    expect(night!.horizon.b).toBeGreaterThan(1.5 * night!.horizon.r);
  });

  it('lights lamps at all times but by day, casts no shadows at dusk', () => {
    expect(NAMES.filter((n) => TIMES[n].lamps > 0)).toEqual(['dawn', 'dusk', 'night']);
    expect(NAMES.filter((n) => TIMES[n].light.shadow === 0)).toEqual(['dusk']);
  });

  it('changes values of the sky only: the same materials and objects', () => {
    const a = new Atmosphere(TIMES.day, 90_000, 100);
    const material = a.sky.material as ShaderMaterial;
    const { version, vertexShader, fragmentShader } = material;
    expect(a.stars.visible).toBe(false);
    for (const n of NAMES) a.set(TIMES[n]);
    expect([material.version, material.vertexShader, material.fragmentShader]).toEqual([version, vertexShader, fragmentShader]);
    expect(a.stars.visible).toBe(true);
    a.setExposure(0.5);
    expect(a.fog.color.r).toBeCloseTo(TIMES.night.horizon.r / 2);
  });

  it('low sun and moon glitter on Medium and High only; more stars and town lights from Low to High', () => {
    expect(PRESET_NAMES.map((n) => preset(n).landscape.terrain.lowSunGlint)).toEqual([false, true, true]);
    for (const k of ['stars', 'townLights'] as const) {
      const v = PRESET_NAMES.map((n) => preset(n).lights[k]);
      expect(v[0]).toBeGreaterThan(0);
      expect(v).toEqual([...v].sort((a, b) => a - b));
    }
  });
});
