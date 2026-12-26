import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FlightSession } from '../../src/app/FlightSession';
import { DEFAULT_OPTIONS } from '../../src/app/sandbox';
import { MIG29A } from '../../src/data/aircraft';
import { MAP } from '../../src/data/map';
import { ExteriorLights } from '../../src/render/exteriorLights';
import { CHECKLIST, NIGHT_CHECKLIST, NIGHT_SWITCHES } from '../../src/sim/Checklist';
import { Simulation } from '../../src/sim/Simulation';
import { cockpitLights, outsideLights } from '../../src/sim/lights';
import { heightAt } from '../../src/world/heightfield';
import { ProcedurePilot } from './ProcedurePilot';

const DARK = { position: 0, taxi: 0, landing: 0 };

describe('lights outside', () => {
  it('follow their switches', () => {
    const p = new ProcedurePilot('runway');
    p.sw.set('navLights', 0);
    expect(outsideLights(p.ac, 0)).toEqual(DARK);
    p.sw.set('navLights', 1);
    expect(outsideLights(p.ac, 0).position).toBe(1);
    p.sw.set('navLights', 2);
    expect(outsideLights(p.ac, 0).position).toBe(0.1);
    p.sw.set('navLights', 3);
    expect([0, 0.25, 0.5, 0.75, 1].map((t) => outsideLights(p.ac, t).position)).toEqual([1, 1, 0, 0, 1]);
    p.sw.set('landLights', 1);
    expect(outsideLights(p.ac, 0)).toEqual({ position: 1, taxi: 1, landing: 0 });
    p.sw.set('landLights', 2);
    expect(outsideLights(p.ac, 0)).toEqual({ position: 1, taxi: 0, landing: 1 });
  });

  it('keys L and N move the same switches', () => {
    const p = new ProcedurePilot('runway');
    const tap = (k: string): void => { p.key(k, true); p.run(0.05); p.key(k, false); p.run(0.05); };
    const seen: number[] = [];
    for (let i = 0; i < 3; i++) { tap('KeyL'); seen.push(p.sw.get('landLights')); }
    expect(seen).toEqual([1, 2, 0]);
    p.sw.set('navLights', 0);
    tap('KeyN');
    expect(p.sw.get('navLights')).toBe(1);
    tap('KeyN');
    expect(p.sw.get('navLights')).toBe(0);
  });

  it('landing and taxi light are dark unless the gear is down and locked', () => {
    const p = new ProcedurePilot('runway');
    for (const pos of [1, 2]) {
      p.sw.set('landLights', pos);
      p.ac.gear.setDown(true);
      expect(outsideLights(p.ac, 0).taxi + outsideLights(p.ac, 0).landing).toBe(1);
      p.ac.gear.command(true);
      expect(outsideLights(p.ac, 0).taxi + outsideLights(p.ac, 0).landing).toBe(0);
      p.ac.gear.setDown(false);
      expect(outsideLights(p.ac, 0).taxi + outsideLights(p.ac, 0).landing).toBe(0);
    }
  });

  it('nothing shines without electrical power, inside or outside', () => {
    const p = new ProcedurePilot('cold');
    for (const [id, v] of Object.entries({ navLights: 1, landLights: 2, instLights: 1, floodLights: 1, panelLights: 1 })) p.sw.set(id, v);
    p.run(1);
    expect(outsideLights(p.ac, 0)).toEqual(DARK);
    expect(cockpitLights(p.ac)).toEqual({ panel: 0, flood: 0, lamps: 0 });
    p.sw.set('bat', 1);
    p.run(1);
    // The battery feeds the lamps; the flood lights need the avionics bus.
    expect(outsideLights(p.ac, 0)).toEqual({ position: 1, taxi: 0, landing: 1 });
    expect(cockpitLights(p.ac)).toEqual({ panel: 1, flood: 0, lamps: 1 });
    p.sys.elec.charge = 0;
    p.run(1);
    expect(p.sys.dc).toBe(false);
    expect(outsideLights(p.ac, 0)).toEqual(DARK);
    expect(cockpitLights(p.ac)).toEqual({ panel: 0, flood: 0, lamps: 0 });
  });

  it('the cockpit lights follow their knobs', () => {
    const p = new ProcedurePilot('runway');
    p.sw.set('instLights', 0.4); p.sw.set('floodLights', 0.6); p.sw.set('panelLights', 0);
    expect(cockpitLights(p.ac)).toEqual({ panel: 0.4, flood: 0.6, lamps: 0.2 }); // turned down, never out: a warning must show
    p.sw.set('acftSys', 0);
    expect(cockpitLights(p.ac).flood).toBe(0);
  });

  it('the landing light is switched by its strength, stays one light without shadows, and points ahead', () => {
    const l = new ExteriorLights(), q = new Quaternion(), at = new Vector3(5, 2, 7);
    l.setBeam(DARK, at, q);
    expect([l.beam.intensity, l.beam.visible, l.beam.castShadow]).toEqual([0, true, false]);
    l.setBeam({ position: 0, taxi: 0, landing: 1 }, at, q);
    const landing = l.beam.intensity;
    expect(l.beam.target.position.z).toBeLessThan(l.beam.position.z - 40);
    expect(l.beam.target.position.y).toBeLessThan(l.beam.position.y);
    l.setBeam({ position: 0, taxi: 1, landing: 0 }, at, q);
    expect(l.beam.intensity).toBeGreaterThan(0);
    expect(l.beam.intensity).toBeLessThan(landing);
    expect([l.beam.visible, l.beam.castShadow]).toEqual([true, false]);
  });
});

describe('flights in the dark', () => {
  const begin = (start: 'cold' | 'apron' | 'runway' | 'airborne', time: 'dawn' | 'day' | 'dusk' | 'night') => {
    const s = new FlightSession(new Simulation(MIG29A, MAP, heightAt, 'cold'));
    s.begin({ ...DEFAULT_OPTIONS, start, time });
    return s;
  };

  it('begin with the lights set at dusk and night, but for the cold start', () => {
    for (const time of ['dusk', 'night'] as const) {
      for (const start of ['apron', 'runway', 'airborne'] as const) {
        const { sys } = begin(start, time).sim.aircraft;
        for (const [id, v] of Object.entries(NIGHT_SWITCHES[start]!)) expect(sys.sw.get(id), `${start} ${id}`).toBe(v);
        expect(outsideLights(sys.ac, 0).position).toBe(1);
        expect(cockpitLights(sys.ac).panel).toBeGreaterThan(0.3);
      }
      const cold = begin('cold', time).sim.aircraft;
      expect(outsideLights(cold, 0)).toEqual(DARK);
      expect(cold.sys.sw.pos).toEqual(begin('cold', 'day').sim.aircraft.sys.sw.pos);
    }
    expect(begin('runway', 'dawn').sim.aircraft.sys.sw.pos).toEqual(begin('runway', 'day').sim.aircraft.sys.sw.pos);
  });

  it('the checklist has the steps for the lights at dusk and night only', () => {
    expect(begin('cold', 'day').checklist.data).toBe(CHECKLIST);
    expect(begin('cold', 'dawn').checklist.data).toBe(CHECKLIST);
    const s = begin('cold', 'night');
    expect(s.checklist.data).toBe(NIGHT_CHECKLIST);
    const extra = NIGHT_CHECKLIST.steps.filter((x) => !CHECKLIST.steps.includes(x)).map((x) => x.control);
    expect(extra).toEqual(['instLights', 'floodLights', 'navLights', 'landLights']);
    expect(NIGHT_CHECKLIST.steps.filter((x) => CHECKLIST.steps.includes(x))).toEqual(CHECKLIST.steps);
    s.leave();
    expect(s.checklist.data).toBe(CHECKLIST);
  });

  it('the scripted cold start passes at night, with the additional steps', () => {
    const p = new ProcedurePilot('cold', NIGHT_CHECKLIST);
    const res = p.runPhases(['prep', 'start', 'afterStart']);
    expect(res.filter((r) => !r.done)).toEqual([]);
    expect(res.map((r) => r.id)).toEqual(expect.arrayContaining(['nightInstLights', 'nightFlood', 'nightNavLights', 'nightLandLights']));
    expect(outsideLights(p.ac, 0)).toEqual({ position: 1, taxi: 1, landing: 0 });
    expect(p.redLamps()).toEqual([]);
    expect(p.list.current?.phase).toBe('taxi');
  }, 20_000);
});
