import { describe, expect, it } from 'vitest';
import { loadPresetName, preset, PRESET_NAMES, renderSize, savePresetName } from '../src/Graphics';

describe('graphics presets', () => {
  it('falls back to Low for a missing, unknown or blocked setting', () => {
    expect(loadPresetName({ getItem: () => null })).toBe('low');
    expect(loadPresetName({ getItem: () => 'ultra' })).toBe('low');
    expect(loadPresetName({ getItem: () => { throw new Error('blocked'); } })).toBe('low');
  });
  it('stores the choice', () => {
    const m = new Map<string, string>();
    savePresetName('high', { setItem: (k, v) => void m.set(k, v) });
    expect(loadPresetName({ getItem: (k) => m.get(k) ?? null })).toBe('high');
  });
  it('never gets cheaper from Low to High', () => {
    const p = PRESET_NAMES.map(preset);
    for (let i = 1; i < p.length; i++) {
      expect(p[i]!.airfield.trees).toBeGreaterThanOrEqual(p[i - 1]!.airfield.trees);
      expect(p[i]!.budget.triangles).toBeGreaterThan(p[i - 1]!.budget.triangles);
      p[i]!.airfield.lod_m.crew.forEach((d, l) => expect(d).toBeGreaterThanOrEqual(p[i - 1]!.airfield.lod_m.crew[l]!));
    }
  });
  it('gives every preset every value', () => {
    const paths = (o: unknown, at = ''): string[] =>
      typeof o === 'object' && o !== null && !Array.isArray(o) ? Object.entries(o).flatMap(([k, v]) => paths(v, `${at}.${k}`)) : [Array.isArray(o) ? `${at}[${o.length}]` : at];
    // Two things a preset may leave out: shadows (null on Low) and shrinking to the window.
    const shape = (n: (typeof PRESET_NAMES)[number]) => paths(preset(n)).filter((p) => !p.startsWith('.shadows') && p !== '.render.shrinkToWindow').sort();
    for (const n of PRESET_NAMES) expect(shape(n), n).toEqual(shape('high'));
    expect(preset('low').shadows).toBeNull();
    expect(paths(preset('medium').shadows).sort()).toEqual(paths(preset('high').shadows).sort());
    const numbers = (o: unknown): number[] => (typeof o === 'number' ? [o] : typeof o === 'object' && o !== null ? Object.values(o).flatMap(numbers) : []);
    for (const n of PRESET_NAMES) for (const v of numbers(preset(n))) expect(Number.isFinite(v) && v >= 0, n).toBe(true);
  });
  it('sizes the picture: Low fixed, Medium up to 1080p, High the window', () => {
    for (const [w, h] of [[800, 600], [1366, 768], [2560, 1440]] as const) {
      expect(renderSize(preset('low'), w, h)).toEqual({ width: 1280, height: 720 });
      expect(renderSize(preset('high'), w, h)).toEqual({ width: w, height: h });
      const m = renderSize(preset('medium'), w, h);
      expect(m.width).toBeLessThanOrEqual(Math.min(w, 1920));
      expect(m.height).toBeLessThanOrEqual(Math.min(h, 1080));
      expect(m.width / m.height).toBeCloseTo(16 / 9, 1);
    }
  });
});
