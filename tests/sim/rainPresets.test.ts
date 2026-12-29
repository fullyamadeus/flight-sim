/** The weather acts on the flight the same way on every graphics preset: the simulation has no way to know the preset. */
import { describe, expect, it, vi } from 'vitest';
import { PRESET_NAMES, savePresetName } from '../../src/Graphics';
import { FlightSession, SIM_DT } from '../../src/app/FlightSession';
import { MIG29A } from '../../src/data/aircraft';
import { MAP } from '../../src/data/map';
import { Simulation } from '../../src/sim/Simulation';
import { heightAt } from '../../src/world/heightfield';
import { snapshot } from '../snapshot';

const sources = import.meta.glob<string>('../../src/sim/**/*.ts', { query: '?raw', import: 'default', eager: true });

describe('rain on the three presets', () => {
  it('gives identical flights', () => {
    const store = new Map<string, string>(), storage = { setItem: (k: string, v: string) => void store.set(k, v), getItem: (k: string) => store.get(k) ?? null };
    vi.stubGlobal('localStorage', storage);
    const ends = PRESET_NAMES.map((name) => {
      savePresetName(name);
      const s = new FlightSession(new Simulation(MIG29A, MAP, heightAt));
      s.begin({ start: 'airborne', time: 'night', weather: 'rain', weapons: 'none' }, 77);
      for (let i = 0; i < 30 / SIM_DT; i++) s.step(SIM_DT);
      return snapshot(s.sim);
    });
    vi.unstubAllGlobals();
    expect(ends[1]).toEqual(ends[0]); expect(ends[2]).toEqual(ends[0]);
  });
  it('is read by nothing in the simulation', () => {
    for (const [f, text] of Object.entries(sources)) expect(text, f).not.toMatch(/from '.*(Graphics|graphics-presets|src\/weather|\.\.\/weather\/)/);
  });
});
