/** The airfield in the simulation: solid objects, the taxi route, the ground crew and the presets. */
import { describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import { MIG29A } from '../../src/data/aircraft';
import { MAP } from '../../src/data/map';
import { AIRFIELD } from '../../src/data/airfield';
import { Simulation, type StartKind } from '../../src/sim/Simulation';
import { Obstacles } from '../../src/sim/Obstacles';
import { standCrew } from '../../src/sim/standCrew';
import { neutralFrame, type ControlFrame } from '../../src/input/PilotInput';
import { heightAt } from '../../src/world/heightfield';
import { DEG } from '../../src/sim/units';
import { useRealHeights } from '../realHeights';

const DT = 1 / 120;
const UP = new Vector3(0, 1, 0);
const [OX, OZ] = MAP.airfield.position;
const newSim = (kind: StartKind) => new Simulation(MIG29A, MAP, heightAt, kind);
const run = (sim: Simulation, s: number, f: Partial<ControlFrame> = {}) => {
  for (let i = 0; i < s / DT; i++) sim.step(DT, { ...neutralFrame(), ...f });
};
const facing = (heading: number) => new Quaternion().setFromAxisAngle(UP, -heading * DEG);

/** The parked aircraft, engines running, put `back` m short of the airfield point (x, z) and rolling towards it at 5 m/s. */
function rollAt(x: number, z: number, heading: number, back: number): Simulation {
  const sim = newSim('apron');
  const a = sim.aircraft;
  a.sys.ext.chocks = false;
  const [sin, cos] = [Math.sin(heading * DEG), Math.cos(heading * DEG)];
  a.position.x = OX + x - back * sin;
  a.position.z = OZ + z + back * cos;
  a.orientation.copy(facing(heading));
  a.velocity.set(5 * sin, 0, -5 * cos);
  return sim;
}

describe('solid objects', () => {
  const open = AIRFIELD.shelters.filter((s) => s.open);

  it('taxiing into a shelter wall is a crash that names the shelter, and freezes the aircraft', () => {
    const s = open[0];
    const h = s.heading * DEG;
    // Towards the open front, 9.4 m beside the middle: into the side wall.
    const sim = rollAt(s.x + 9.4 * Math.cos(h) + 14 * Math.sin(h), s.z + 9.4 * Math.sin(h) - 14 * Math.cos(h), s.heading + 180, 16);
    expect(sim.aircraft.crashed).toBeNull();
    run(sim, 4);
    expect(sim.aircraft.crashed).toBe('Crashed: hit a shelter');
    const p = sim.aircraft.position.clone();
    run(sim, 1);
    expect(sim.aircraft.position.distanceTo(p)).toBe(0);
  });

  it('an open shelter lets the aircraft in, down the middle', () => {
    const s = open[0];
    const h = s.heading * DEG;
    const sim = rollAt(s.x + 14 * Math.sin(h), s.z - 14 * Math.cos(h), s.heading + 180, 12);
    run(sim, 2.5);
    expect(sim.aircraft.crashed).toBeNull();
  });

  it('taxiing into the fuel truck is a crash; passing beside it is not', () => {
    const t = AIRFIELD.objects.find((o) => o.model === 'ural_fuel')!;
    const into = rollAt(t.x, t.z, t.heading, 20);
    expect(into.aircraft.crashed).toBeNull();
    run(into, 4);
    expect(into.aircraft.crashed).toBe('Crashed: hit a fuel truck');
    const h = t.heading * DEG;
    const by = rollAt(t.x - 9 * Math.cos(h), t.z - 9 * Math.sin(h), t.heading, 6);
    run(by, 1.5);
    expect(by.aircraft.crashed).toBeNull();
  });

  it('a mast cannot pass through the wing between two tested points', () => {
    const o = new Obstacles(MAP.airfield);
    const m = AIRFIELD.colliders.filter((c) => c.kind === 'mast')[13];
    for (let side = -5.4; side <= 5.4; side += 0.1) {
      let hit = false;
      // Past the mast heading north in steps of 5 cm, the mast `side` m from the middle.
      for (let d = -14; d <= 14 && !hit; d += 0.05) hit = o.crash(new Vector3(OX + m.x + side, MAP.airfield.elevation + 2, OZ + m.z - d), facing(0)) !== null;
      expect(hit, `${side.toFixed(1)} m`).toBe(true);
    }
  });

  it('no start touches anything, nor does flying over at 30 m', () => {
    for (const kind of ['cold', 'apron', 'runway'] as const) {
      const sim = newSim(kind);
      run(sim, 0.5, { brake: 1 });
      expect(sim.aircraft.crashed, kind).toBeNull();
    }
    const o = new Obstacles(MAP.airfield);
    for (const c of AIRFIELD.colliders) expect(o.crash(new Vector3(OX + c.x, MAP.airfield.elevation + 30, OZ + c.z), facing(0))).toBeNull();
  });

  it('taxiing the whole route from the stand to runway 07 is not a crash and stays on the paving', () => {
    const sim = newSim('apron');
    const a = sim.aircraft;
    a.sys.ext.chocks = false;
    const route = AIRFIELD.taxiRoute07.map(([x, z]) => new Vector3(OX + x, 0, OZ + z));
    const end = MAP.starts.runway.position;
    let leg = 1;
    let t = 0;
    let offPaved = 0;
    for (; t < 600 && !a.crashed && leg < route.length; t += DT) {
      // Steer for a point 12 m ahead on the route; slow down for the turns.
      const [p, q] = [route[leg - 1], route[leg]];
      const len = q.clone().sub(p).setY(0);
      const along = a.position.clone().sub(p).setY(0).dot(len.clone().normalize());
      if (along > len.length() - 3) {
        leg++;
        continue;
      }
      const want = p.clone().addScaledVector(len.clone().normalize(), Math.min(len.length(), Math.max(0, along) + 12));
      if (along + 12 > len.length() && route[leg + 1]) {
        const next = route[leg + 1].clone().sub(q).setY(0).normalize();
        want.copy(q).addScaledVector(next, along + 12 - len.length());
      }
      const err = ((((Math.atan2(want.x - a.position.x, -(want.z - a.position.z)) - a.heading()) / DEG + 540) % 360) + 360) % 360 - 180;
      const speed = Math.hypot(a.velocity.x, a.velocity.z);
      const target = Math.abs(err) > 12 ? 2.5 : 7;
      sim.step(DT, { ...neutralFrame(), yaw: Math.max(-1, Math.min(1, err / 20)), throttleUp: speed < target - 0.5 && a.throttle.dry < 0.3 ? 1 : 0, throttleDown: speed > target ? 1 : 0, brake: speed > target + 1 ? 0.5 : 0 });
      if (!sim.ground.onPaved) offPaved++;
    }
    expect(a.crashed).toBeNull();
    expect(leg).toBe(route.length);
    expect(sim.onRunway).toBe(true);
    expect(Math.hypot(a.position.x - end[0], a.position.z - end[1])).toBeLessThan(120);
    expect(offPaved * DT).toBeLessThan(0.5);
  });
});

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
      const heights = await import('../../src/world/heightfield');
      useRealHeights(heights); // this copy of the module has none yet
      const ground = heights.heightAt;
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
    // What draws the map also lives in src/world. It is handed its quality, so it may name the types, and the simulation may not use it.
    const drawing = /\/world\/(Atmosphere|Landscape|Roads|Scatter|Terrain|TerrainMaterial)\.ts$/;
    expect(Object.keys(files).filter((n) => drawing.test(n))).toHaveLength(6);
    for (const [name, text] of Object.entries(files)) {
      const own = drawing.test(name) ? text.replace(/^import type \{[^}]*\} from '\.\.\/Graphics';$/m, '') : text;
      expect(own, name).not.toMatch(/Graphics|graphics-presets/);
      if (!drawing.test(name)) expect(text, name).not.toMatch(/world\/(Atmosphere|Landscape|Roads|Scatter|Terrain)|from '\.\/(Atmosphere|Landscape|Roads|Scatter|Terrain)/);
    }
  });
});
