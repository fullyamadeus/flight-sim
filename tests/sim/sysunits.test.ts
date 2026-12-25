import { describe, expect, it } from 'vitest';
import { MIG29A } from '../../src/data/aircraft';
import { COCKPIT, allLamps, scaleAngle } from '../../src/data/cockpit';
import { Switches } from '../../src/sim/sys/Switches';
import { Electrical, Hydraulics } from '../../src/sim/sys/power';
import { Starter } from '../../src/sim/sys/Starter';
import { Afcs, Canopy, Navigation } from '../../src/sim/sys/avionics';
import { Aekran, Annunciators, VoiceWarning, PHRASE_TIME } from '../../src/sim/sys/warnings';
import { Engine } from '../../src/sim/Engine';
import { Aircraft } from '../../src/sim/Aircraft';

const SOURCES = import.meta.glob(['../../src/sim/sys/AircraftSystems.ts', '../../src/sim/Aircraft.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const DT = 1 / 120;
const run = (s: number, f: () => void) => {
  for (let t = 0; t < s; t += DT) f();
};

describe('Switches', () => {
  it('flips two-position switches, steps multi-position ones, clamps knobs and wraps the course knob', () => {
    const s = new Switches(COCKPIT.controls);
    s.step('bat', 1);
    expect(s.get('bat')).toBe(1);
    s.step('bat', -1);
    expect(s.get('bat')).toBe(0);
    s.set('navLights', 0);
    s.step('navLights', 1);
    s.step('navLights', 1);
    expect(s.get('navLights')).toBe(2);
    s.set('raltBug', 9999);
    expect(s.get('raltBug')).toBe(600);
    s.set('hsiCourse', 365);
    expect(s.get('hsiCourse')).toBe(5);
  });

  it('a guarded switch moves only with the guard open, and closing the guard resets it', () => {
    const s = new Switches(COCKPIT.controls);
    expect(s.set('startMode', 1)).toBe(false);
    s.set('startGuard', 1);
    expect(s.set('startMode', 1)).toBe(true);
    s.set('startGuard', 0);
    expect(s.get('startMode')).toBe(0);
  });

  it('the ALL ON frame sets its whole group, and a second press clears it', () => {
    const s = new Switches(COCKPIT.controls);
    s.tap('elecAll');
    for (const id of ['bat', 'converter', 'genAC', 'genDC', 'antiSurge', 'engCtl', 'fuelPump']) expect(s.get(id)).toBe(1);
    s.tap('elecAll');
    expect(s.get('bat')).toBe(0);
  });

  it('keeps a button press until the step consumes it', () => {
    const s = new Switches(COCKPIT.controls);
    s.tap('gndStart');
    expect(s.isHeld('gndStart')).toBe(false);
    expect(s.wasPressed('gndStart')).toBe(true);
    s.endStep();
    expect(s.wasPressed('gndStart')).toBe(false);
  });
});

describe('Electrical', () => {
  const inp = { bat: true, converter: true, genAC: true, genDC: true, groundPower: false, rpm: 0, starterLoad: false };
  it('takes the highest source: battery < ground power < generator', () => {
    const e = new Electrical(MIG29A.electrical);
    e.step(DT, inp);
    expect(e.source).toBe('battery');
    e.step(DT, { ...inp, groundPower: true });
    expect(e.source).toBe('ground');
    expect(e.dcVolts).toBeCloseTo(MIG29A.electrical.groundPower_V);
    e.step(DT, { ...inp, groundPower: true, rpm: 0.7 });
    expect(e.source).toBe('generator');
    expect(e.ac).toBe(true);
  });

  it('is dead with the battery switch off, even on ground power', () => {
    const e = new Electrical(MIG29A.electrical);
    e.step(DT, { ...inp, bat: false, groundPower: true });
    expect(e.dc).toBe(false);
    expect(e.dcVolts).toBe(0);
  });

  it('gives AC from the converter without the generator', () => {
    const e = new Electrical(MIG29A.electrical);
    e.step(DT, { ...inp, genAC: false });
    expect(e.ac).toBe(true);
    e.step(DT, { ...inp, genAC: false, converter: false });
    expect(e.ac).toBe(false);
  });
});

describe('Hydraulics', () => {
  it('rises with engine RPM, holds the accumulator charge when stopped', () => {
    const h = new Hydraulics(MIG29A.hydraulics);
    expect(h.low(0)).toBe(true);
    run(10, () => h.step(DT, 0, 0.7));
    expect(h.low(1)).toBe(false);
    expect(h.low(0)).toBe(true);
    expect(h.surfaceFactor).toBe(1);
    expect(h.utilityFactor).toBe(0);
    run(600, () => h.step(DT, 0, 0));
    expect(h.boostKgf).toBeCloseTo(MIG29A.hydraulics.accumulator_kgfcm2, 0);
  });
});

describe('Starter (GTDE-117)', () => {
  const make = () => {
    const engines = [new Engine(MIG29A), new Engine(MIG29A)];
    for (const e of engines) e.setCold(288);
    return { engines, s: new Starter(MIG29A.starter, MIG29A.electrical, engines) };
  };
  const x = { gndStart: false, mode: 0, select: 1, powered: true, volts: 28, fuel: true };

  it('goes off → lighting → crank right → crank left → rundown → off with BOTH', () => {
    const { engines, s } = make();
    const seen: string[] = [];
    s.step(DT, { ...x, gndStart: true });
    for (let t = 0; t < 200 && (s.state !== 'off' || t < 1); t += DT) {
      const tag = `${s.state}${s.current >= 0 ? s.current : ''}`;
      if (seen[seen.length - 1] !== tag) seen.push(tag);
      s.step(DT, x);
      engines.forEach((e, i) => e.step(DT, { lever: 0, abSelected: false, abLever: 0, mach: 0, altitude: 0, fuel: true, ignition: s.ignition(i), crank: s.crank(i), antiSurge: true, oat: 288, ias: 0 }));
    }
    seen.push(s.state);
    expect(seen).toEqual(['lighting', 'crank1', 'crank0', 'rundown', 'off']);
    expect(engines.every((e) => e.lit)).toBe(true);
  });

  it('cold crank turns the engine without lighting it', () => {
    const { engines, s } = make();
    s.step(DT, { ...x, gndStart: true, mode: 1, select: 2 });
    let maxRpm = 0;
    run(MIG29A.starter.spinUpTime + MIG29A.starter.coldCrankTime, () => {
      s.step(DT, { ...x, mode: 1 });
      engines[1].step(DT, { lever: 0, abSelected: false, abLever: 0, mach: 0, altitude: 0, fuel: true, ignition: s.ignition(1), crank: s.crank(1), antiSurge: true, oat: 288, ias: 0 });
      maxRpm = Math.max(maxRpm, engines[1].rpm);
    });
    expect(engines[1].lit).toBe(false);
    expect(maxRpm).toBeCloseTo(MIG29A.starter.crankRpm_pct / 100, 2);
  });

  it('stops when the start automation loses power', () => {
    const { s } = make();
    s.step(DT, { ...x, gndStart: true });
    s.step(DT, { ...x, powered: false });
    expect(s.state).toBe('off');
    expect(s.failures).toContain('starterFail');
  });
});

describe('Navigation and AFCS', () => {
  it('erects the gyros, then aligns the heading after the slave button is held long enough', () => {
    const n = new Navigation(MIG29A.avionics);
    n.setCold();
    const sw = { gyroMain: true, gyroStby: true, nav: true, oper: true, useStby: false, slave: true };
    run(MIG29A.avionics.gyroErectTime - 1, () => n.step(DT, true, sw));
    expect(n.aligned).toBe(false); // slaving before erection does nothing
    run(MIG29A.avionics.magSlaveTime + 1.5, () => n.step(DT, true, sw));
    expect(n.aligned).toBe(true);
    expect(n.headingError).toBe(0);
    run(MIG29A.avionics.navPrepTime, () => n.step(DT, true, { ...sw, slave: false }));
    expect(n.hsiValid(false)).toBe(true);
  });

  it('AFCS: off → bit → ready; a moved stick fails the BIT; DAMPER restarts it and toggles the dampers', () => {
    const a = new Afcs(MIG29A.avionics);
    const x = { powered: true, hydraulicsNormal: true, stick: 0, trimNeutral: true, damperPressed: false };
    a.step(DT, x);
    expect(a.state).toBe('bit');
    a.step(DT, { ...x, stick: 0.5 });
    expect(a.state).toBe('failed');
    a.step(DT, { ...x, damperPressed: true });
    expect(a.state).toBe('bit');
    run(MIG29A.avionics.afcsBitTime + 0.1, () => a.step(DT, x));
    expect(a.state).toBe('ready');
    expect(a.damperActive).toBe(true);
    a.step(DT, { ...x, damperPressed: true });
    expect(a.damperActive).toBe(false);
    expect(a.cocActive).toBe(true);
  });
});

describe('Canopy', () => {
  it('moves with DC power, locks only when closed with the handle CLOSED, and is lost unlocked at speed', () => {
    const c = new Canopy(MIG29A.canopy);
    c.setCold();
    run(3, () => c.step(DT, 2, false, 0));
    expect(c.position).toBe(0);
    run(MIG29A.canopy.travelTime + 0.1, () => c.step(DT, 2, true, 0));
    expect(c.locked(2)).toBe(true);
    run(1, () => c.step(DT, 1, true, 0));
    expect(c.locked(1)).toBe(false);
    expect(c.step(DT, 1, true, 100)).toBe(true);
    expect(c.lost).toBe(true);
  });
});

describe('warnings', () => {
  it('TLP: a new red lamp flashes with MASTER CAUTION until acknowledged, then stays steady', () => {
    const t = new Annunciators(new Set(['genDC']));
    const cond = new Map([['genDC', true]]);
    expect(t.update(cond, true, false)).toEqual(['genDC']);
    expect(t.masterCaution).toBe(true);
    expect(t.lamp('genDC')).toEqual({ on: true, flash: true });
    t.update(cond, true, true);
    expect(t.lamp('genDC')).toEqual({ on: true, flash: false });
    expect(t.masterCaution).toBe(false);
  });

  it('AEKRAN: self-test, then monitoring queues new failures by priority; CALL moves them to memory', () => {
    const defs = new Map(COCKPIT.warnings.map((w) => [w.id, w]));
    const a = new Aekran(defs, 15, COCKPIT.aekranText);
    a.setCold();
    const x = { powered: true, testAllowed: true, call: false, gndStart: false, active: new Set<string>(['genDC']), events: [] as string[] };
    a.step(DT, x);
    a.step(DT, { ...x, call: true });
    expect(a.state).toBe('testing');
    expect(a.display()?.en).toBe('SELFTEST');
    run(15.1, () => a.step(DT, x));
    expect(a.display()?.en).toBe('AEKRAN READY');
    a.step(DT, { ...x, gndStart: true });
    expect(a.state).toBe('monitoring');
    // genDC was already on at the start: not reported until it has cleared once.
    a.step(DT, x);
    expect(a.queue).toEqual([]);
    a.step(DT, { ...x, active: new Set(['fuelLow', 'engFailL']) });
    expect(a.queue).toEqual(['engFailL', 'fuelLow']);
    expect(a.queueLamp).toBe(true);
    a.step(DT, { ...x, active: new Set(), call: true });
    a.step(DT, { ...x, active: new Set(), call: true });
    expect(a.queue).toEqual([]);
    expect(a.memoryLamp).toBe(true);
  });

  it('voice: one phrase at a time, more urgent ones interrupt, repeat replays the last', () => {
    const v = new VoiceWarning();
    v.say({ id: 'a', text: { ru: 'а', en: 'a' }, priority: 1 });
    v.say({ id: 'b', text: { ru: 'б', en: 'b' }, priority: 2 });
    v.step(DT, true, []);
    expect(v.current?.id).toBe('b');
    v.say({ id: 'c', text: { ru: 'в', en: 'c' }, priority: 9 });
    expect(v.current?.id).toBe('c');
    run(PHRASE_TIME + 0.05, () => v.step(DT, true, []));
    expect(v.current?.id).toBe('b');
  });
});

describe('cockpit data', () => {
  const ac = new Aircraft(MIG29A);
  const controls = new Set(COCKPIT.controls.map((c) => c.id));
  const panels = new Set(COCKPIT.panels.map((p) => p.id));

  it('has unique ids, known panels and positions inside their panels', () => {
    const ids = COCKPIT.controls.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    const size = new Map(COCKPIT.panels.map((p) => [p.id, p.size]));
    for (const c of [...COCKPIT.controls, ...COCKPIT.gauges, ...allLamps()]) {
      expect(panels.has(c.panel), c.id).toBe(true);
      const [w, h] = size.get(c.panel)!;
      expect(Math.abs(c.at[0]), c.id).toBeLessThanOrEqual(w / 2);
      expect(Math.abs(c.at[1]), c.id).toBeLessThanOrEqual(h / 2);
    }
  });

  it('every control the systems code reads exists in the data', () => {
    const src = Object.values(SOURCES).join('\n');
    const used = [...src.matchAll(/sw\.(?:on|get|set|step|tap|isHeld|wasPressed)\('([a-zA-Z]+)'/g)].map((m) => m[1]);
    expect(used.length).toBeGreaterThan(30);
    for (const id of used) expect(controls.has(id), id).toBe(true);
  });

  it('every TLP lamp has a condition, and every warning text belongs to a condition or event', () => {
    ac.sys.refreshConditions();
    for (const l of COCKPIT.tlp.lamps) expect(ac.sys.cond.has(l.id), l.id).toBe(true);
    const events = ['startFail', 'starterFail', 'canopyLost', 'engDamage'];
    for (const w of COCKPIT.warnings) expect(ac.sys.cond.has(w.id) || events.includes(w.id), w.id).toBe(true);
  });

  it('gauge marks match the aircraft data', () => {
    const egt = COCKPIT.gauges.find((g) => g.id === 'egt')!.scales[0].marks!;
    expect(egt[0][0]).toBe(MIG29A.engineStart.egtStartLimit_degC);
    expect(egt[1][0]).toBe(MIG29A.engineStart.egtMaxLimit_degC);
    const fuel = COCKPIT.gauges.find((g) => g.id === 'fuel')!.scales[0].marks!;
    expect(fuel[0][0]).toBe(MIG29A.mass.lowFuelWarning);
    const hyd = COCKPIT.gauges.find((g) => g.id === 'hyd')!.scales[0];
    expect(hyd.marks![0][0]).toBe(MIG29A.hydraulics.accumulator_kgfcm2);
    expect(hyd.bands![0][1]).toBe(MIG29A.hydraulics.failure_kgfcm2);
    expect(scaleAngle(hyd.map, 0)).toBe(-135);
  });

  it('about 40 controls work, the rest are modelled but inert', () => {
    const working = COCKPIT.controls.filter((c) => c.working).length;
    expect(working).toBeGreaterThanOrEqual(40);
    expect(COCKPIT.controls.length - working).toBeGreaterThan(5);
  });
});
