/** The airfield in the simulation: solid objects, the taxi route, the ground crew and the presets. */
import { describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import { MIG29A } from '../../src/data/aircraft';
import { MAP } from '../../src/data/map';
import { Simulation, type StartKind } from '../../src/sim/Simulation';
import { standCrew } from '../../src/sim/standCrew';
import { neutralFrame, type ControlFrame } from '../../src/input/PilotInput';
import { heightAt } from '../../src/world/heightfield';
import { DEG } from '../../src/sim/units';

const DT = 1 / 120;
const UP = new Vector3(0, 1, 0);
const newSim = (kind: StartKind) => new Simulation(MIG29A, MAP, heightAt, kind);
const run = (sim: Simulation, s: number, f: Partial<ControlFrame> = {}) => {
  for (let i = 0; i < s / DT; i++) sim.step(DT, { ...neutralFrame(), ...f });
};
const facing = (heading: number) => new Quaternion().setFromAxisAngle(UP, -heading * DEG);

describe('ground crew at the stand', () => {
  const view = (sim: Simulation) => standCrew(sim, { chocksIn: false, groundPower: false, ladder: false });

  it('shows chocks and ladder on a cold aircraft; the cable follows ground power', () => {
    const sim = newSim('cold');
    expect(view(sim)).toEqual({ chocksIn: true, groundPower: false, ladder: true });
    sim.crew.request('powerOn', sim.aircraft);
    run(sim, MAP.groundCrew.connectTime - 1);
    expect(view(sim).groundPower).toBe(false);
    run(sim, 2);
    expect(view(sim).groundPower).toBe(true);
    sim.crew.request('powerOff', sim.aircraft);
    run(sim, MAP.groundCrew.disconnectTime + 1);
    expect(view(sim).groundPower).toBe(false);
  });

  it('takes the ladder away for a closed canopy, running engines or removed chocks', () => {
    const closed = newSim('cold');
    closed.aircraft.sys.canopy.position = 1;
    expect(view(closed)).toEqual({ chocksIn: true, groundPower: false, ladder: false });
    const running = newSim('apron');
    running.aircraft.sys.canopy.position = 0;
    expect(view(running)).toEqual({ chocksIn: true, groundPower: false, ladder: false });
    const out = newSim('cold');
    out.crew.request('chocksOut', out.aircraft);
    run(out, MAP.groundCrew.chockTime + 1);
    expect(view(out)).toEqual({ chocksIn: false, groundPower: false, ladder: false });
  });

  it('shows nothing when the aircraft is not on the stand point', () => {
    const sim = newSim('cold');
    sim.aircraft.position.x += 8;
    sim.aircraft.sys.ext.groundPower = true;
    expect(view(sim)).toEqual({ chocksIn: false, groundPower: false, ladder: false });
    const turned = newSim('cold');
    turned.aircraft.orientation.copy(facing(MAP.starts.cold.heading_deg + 180));
    expect(view(turned).chocksIn).toBe(false);
  });
});

describe('graphics presets and the simulation', () => {
  /** Stores a preset the way the menu does, flies a script with every module loaded afresh, and returns the exact state. */
  async function flight(name: string): Promise<{ chosen: string; states: number[] }> {
    const { vi } = await import('vitest');
    vi.resetModules();
    vi.stubGlobal('localStorage', { getItem: (k: string) => (k === 'graphicsPreset' ? name : null), setItem: () => {} });
    try {
      const g = await import('../../src/Graphics');
      const { Simulation: Sim } = await import('../../src/sim/Simulation');
      const { heightAt: ground } = await import('../../src/world/heightfield');
      const { MAP: map } = await import('../../src/data/map');
      const { MIG29A: data } = await import('../../src/data/aircraft');
      const sim = new Sim(data, map, ground, 'runway');
      const states: number[] = [];
      for (let i = 0; i < 40 / DT; i++) {
        const t = i * DT;
        sim.step(DT, { ...neutralFrame(), brake: t < 4 ? 1 : 0, throttleUp: t < 8 ? 1 : 0, pitch: t > 17 && t < 30 ? 0.35 : 0, roll: t > 30 ? 0.3 : 0, gear: i === 26 / DT });
        const a = sim.aircraft;
        if (i % 120 === 0) states.push(...a.position.toArray(), ...a.orientation.toArray(), ...a.velocity.toArray(), a.fuel, a.engines[0].rpm);
      }
      expect(sim.aircraft.crashed).toBeNull();
      expect(sim.aircraft.heightAboveGround).toBeGreaterThan(20);
      return { chosen: g.loadPresetName(), states };
    } finally {
      vi.unstubAllGlobals();
    }
  }

  it('a scripted flight is identical on Low, Medium and High', async () => {
    const [low, medium, high] = [await flight('low'), await flight('medium'), await flight('high')];
    expect([low.chosen, medium.chosen, high.chosen]).toEqual(['low', 'medium', 'high']);
    expect(medium.states).toEqual(low.states);
    expect(high.states).toEqual(low.states);
  });

  it('nothing in the simulation, the ground or the data reads the preset', () => {
    const files = import.meta.glob<string>('../../src/{sim,world,core,data,input}/**/*.ts', { query: '?raw', import: 'default', eager: true });
    expect(Object.keys(files).length).toBeGreaterThan(30);
    for (const [name, text] of Object.entries(files)) expect(text, name).not.toMatch(/Graphics|graphics-presets/);
  });
});
