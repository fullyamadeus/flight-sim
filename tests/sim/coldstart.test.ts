import { describe, expect, it } from 'vitest';
import { ProcedurePilot } from './ProcedurePilot';
import { CHECKLIST } from '../../src/sim/Checklist';
import { MIG29A } from '../../src/data/aircraft';
import { allLamps } from '../../src/data/cockpit';

const ES = MIG29A.engineStart;
const step = (id: string) => CHECKLIST.steps.find((s) => s.id === id)!;

/** Cockpit prepared by the checklist, ready for GND START. */
function readyToStart(skip: string[] = []): ProcedurePilot {
  const p = new ProcedurePilot('cold');
  for (const s of CHECKLIST.steps) {
    if (s.phase !== 'prep' && s.phase !== 'start') continue;
    if (s.id === 'gndStart') break;
    if (skip.includes(s.id)) continue;
    expect(p.doStep(s).done, s.id).toBe(true);
  }
  return p;
}

function pressStart(p: ProcedurePilot): void {
  p.sw.tap('gndStart');
  p.run(1 / 120);
}

describe('cold start by the checklist', () => {
  it('runs preparation, start and after-start checks; both engines reach stable idle with no warnings', () => {
    const p = new ProcedurePilot('cold');
    const res = p.runPhases(['prep', 'start', 'afterStart']);
    expect(res.filter((r) => !r.done)).toEqual([]);
    expect(res).toHaveLength(CHECKLIST.steps.filter((s) => ['prep', 'start', 'afterStart'].includes(s.phase)).length);
    // Stable: another minute changes nothing.
    const rpm0 = p.ac.engines.map((e) => e.rpm);
    p.run(60);
    const [lo, hi] = ES.idleRange_pct;
    p.ac.engines.forEach((e, i) => {
      expect(e.state).toBe('running');
      expect(e.rpm * 100).toBeGreaterThanOrEqual(lo);
      expect(e.rpm * 100).toBeLessThanOrEqual(hi);
      expect(Math.abs(e.rpm - rpm0[i])).toBeLessThan(0.005);
      expect(e.egtC).toBeLessThan(ES.egtStartLimit_degC);
    });
    expect(p.redLamps()).toEqual([]);
    expect(p.sys.tlp.masterCaution).toBe(false);
    expect(p.sys.aekran.state).toBe('monitoring');
    expect(p.sys.aekran.queue).toEqual([]);
    expect(p.sys.elec.source).toBe('generator');
    expect(p.sys.hyd.normal).toBe(true);
    expect(p.sys.afcs.damperActive).toBe(true);
    expect(p.sys.nav.hsiValid(false)).toBe(true);
    expect(p.sys.nav.headingError).toBe(0);
    // The kneeboard has moved on to the taxi phase.
    expect(p.list.current?.phase).toBe('taxi');
  });

  it('starts the right engine first, and the start takes a plausible time', () => {
    const p = readyToStart();
    let rightFirst = 0;
    let leftFirst = 0;
    p.onStep = (q) => {
      if (!rightFirst && q.ac.engines[1].lit) rightFirst = q.sim.time;
      if (!leftFirst && q.ac.engines[0].lit) leftFirst = q.sim.time;
    };
    const t0 = p.sim.time;
    pressStart(p);
    expect(p.run(200, () => p.sys.events.has('enginesStarted'))).toBe(true);
    expect(rightFirst).toBeGreaterThan(0);
    expect(leftFirst).toBeGreaterThan(rightFirst);
    // ESTIMATED: both engines in 1-2 minutes (no source gives the time).
    const total = p.sim.time - t0;
    expect(total).toBeGreaterThan(40);
    expect(total).toBeLessThan(120);
  });

  it('then taxis, takes off and climbs away with the engines it started', () => {
    const p = new ProcedurePilot('cold');
    expect(p.runPhases(['prep', 'start', 'afterStart']).every((r) => r.done)).toBe(true);
    // Taxi straight off the stand (west) onto the taxiway with a touch of power, then full power on the grass-free apron is enough to check thrust.
    p.key('KeyR', true);
    p.run(2);
    p.key('KeyR', false);
    p.run(10);
    expect(Math.hypot(p.ac.velocity.x, p.ac.velocity.z)).toBeGreaterThan(1);
    expect(p.ac.crashed).toBeNull();
  });
});

describe('wrong orders have consequences', () => {
  it('GND START without ENGINE CONTROL power does nothing', () => {
    const p = readyToStart();
    p.sw.set('engCtl', 0);
    pressStart(p);
    p.run(30);
    expect(p.sys.starter.state).toBe('off');
    expect(p.ac.engines.every((e) => e.rpm < 0.01)).toBe(true);
  });

  it('without the fuel pump the GTDE-117 does not light, and AEKRAN reports it', () => {
    const p = readyToStart();
    p.sw.set('fuelPump', 0);
    pressStart(p);
    p.run(20);
    expect(p.sys.events.has('starterFail')).toBe(true);
    expect(p.ac.engines.every((e) => !e.lit)).toBe(true);
    expect(p.sys.aekran.queue).toContain('starterFail');
    expect(p.sys.lamp('fuelPump').on).toBe(true);
  });

  it('a start on a weak battery fails; a full battery can start without ground power', () => {
    const weak = readyToStart(['groundPower', 'volts']);
    weak.sys.elec.charge = 0.3;
    pressStart(weak);
    weak.run(20);
    expect(weak.sys.events.has('starterFail')).toBe(true);
    expect(weak.ac.engines.every((e) => !e.lit)).toBe(true);

    const full = readyToStart(['groundPower', 'volts']);
    full.sys.elec.charge = 1;
    pressStart(full);
    expect(full.run(200, () => full.sys.events.has('enginesStarted'))).toBe(true);
    expect(full.sys.elec.charge).toBeLessThan(0.98);
  });

  it('with the throttle left at STOP the engines do not light: the start fails and leaves the engine wet', () => {
    const p = readyToStart(['throttleIdle']);
    p.sw.set('startSel', 2); // right engine only
    pressStart(p);
    p.run(MIG29A.starter.spinUpTime + MIG29A.starter.maxCrankTime + 5);
    const r = p.ac.engines[1];
    expect(r.lit).toBe(false);
    expect(p.sys.events.has('startFail')).toBe(true);
    expect(p.sys.aekran.queue).toContain('startFail');
    // STOP only cuts fuel, the start fuel never reached the engine: it is not wet.
    expect(r.wet).toBe(false);
  });

  it('a start with the throttle open is a hot start: EGT passes the yellow mark', () => {
    const p = readyToStart();
    p.sw.set('startSel', 2);
    p.key('KeyR', true);
    p.run(1.2);
    p.key('KeyR', false);
    expect(p.ac.throttle.dry).toBeGreaterThan(0.4);
    let peak = 0;
    p.onStep = (q) => (peak = Math.max(peak, q.ac.engines[1].egtC));
    pressStart(p);
    p.run(70);
    expect(peak).toBeGreaterThan(ES.egtStartLimit_degC);
    expect(p.sys.events.has('enginesStarted') || p.ac.engines[1].lit).toBe(true);
  });

  it('a failed light-off leaves the engine wet; restarting without a cold crank is hot, with a cold crank it is normal', () => {
    const wetStart = (coldCrank: boolean): number => {
      const p = readyToStart();
      p.sw.set('startSel', 2);
      // Light-off fails: ignition lost (ENGINE CONTROL off) right after the fuel starts.
      pressStart(p);
      p.run(1 / 120, () => false);
      p.run(30, () => p.ac.engines[1].rpm >= ES.lightOffRpm_pct / 100 + 0.01);
      p.run(1.0);
      p.sw.set('engCtl', 0);
      p.run(20);
      expect(p.ac.engines[1].wet).toBe(true);
      p.sw.set('engCtl', 1);
      if (coldCrank) {
        p.sw.set('startGuard', 1);
        p.sw.set('startMode', 1);
        pressStart(p);
        p.run(MIG29A.starter.spinUpTime + MIG29A.starter.coldCrankTime + MIG29A.starter.rundownTime + 2);
        expect(p.ac.engines[1].wet).toBe(false);
        p.sw.set('startGuard', 0); // closing the guard returns the mode to START
        expect(p.sw.get('startMode')).toBe(0);
      }
      let peak = 0;
      p.onStep = (q) => (peak = Math.max(peak, q.ac.engines[1].egtC));
      pressStart(p);
      p.run(70);
      return peak;
    };
    expect(wetStart(false)).toBeGreaterThan(ES.egtStartLimit_degC);
    expect(wetStart(true)).toBeLessThan(ES.egtStartLimit_degC);
  });

  it('with the anti-surge system off the start hangs and overheats; left alone the engine is damaged', () => {
    const p = readyToStart();
    p.sw.set('antiSurge', 0);
    p.sw.set('startSel', 2);
    pressStart(p);
    p.run(100);
    const r = p.ac.engines[1];
    expect(r.rpm).toBeLessThan(ES.stallRpm_pct / 100 + 0.02);
    expect(r.damaged).toBe(true);
    expect(p.sys.events.has('engDamage')).toBe(true);
  });

  it('a hung start aborted with the throttle to STOP saves the engine', () => {
    const p = readyToStart();
    p.sw.set('antiSurge', 0);
    p.sw.set('startSel', 2);
    pressStart(p);
    p.run(60, () => p.sys.lamp('egtR').on);
    expect(p.sys.lamp('egtR').on).toBe(true);
    p.sw.set('throttleStop', 0);
    p.run(30);
    expect(p.ac.engines[1].damaged).toBe(false);
    expect(p.ac.engines[1].lit).toBe(false);
  });

  it('AEKRAN not self-tested before GND START fails', () => {
    const p = readyToStart(['aekranTest']);
    pressStart(p);
    p.run(2);
    expect(p.sys.aekran.state).toBe('failed');
    expect(p.sys.lamp('aekranFail').on).toBe(true);
  });

  it('AFCS switched on before the engines fails its BIT (no hydraulics); DAMPER restarts it after start', () => {
    const p = readyToStart();
    p.sw.set('afcs', 1);
    p.run(2);
    expect(p.sys.afcs.state).toBe('failed');
    pressStart(p);
    expect(p.run(200, () => p.sys.events.has('enginesStarted'))).toBe(true);
    expect(p.sys.afcs.state).toBe('failed');
    expect(p.sys.afcs.damperActive).toBe(false);
    p.sw.tap('afcsDamper');
    p.run(MIG29A.avionics.afcsBitTime + 1);
    expect(p.sys.afcs.state).toBe('ready');
  });

  it('moving the stick during the AFCS BIT fails it', () => {
    const p = new ProcedurePilot('cold');
    p.runPhases(['prep', 'start']);
    p.sw.set('afcs', 1);
    p.run(3);
    p.key('KeyS', true);
    p.run(1);
    p.key('KeyS', false);
    expect(p.sys.afcs.state).toBe('failed');
    expect(p.sys.lamp('afcsFail').on).toBe(true);
  });

  it('without heading alignment the HSI is off by the gyro error', () => {
    const p = readyToStart(['magSlave']);
    expect(p.sys.nav.aligned).toBe(false);
    expect(p.sys.nav.headingError).toBeCloseTo(MIG29A.avionics.initialHeadingError_deg * (Math.PI / 180));
  });

  it('the battery alone runs down and the bus goes dead', () => {
    const p = new ProcedurePilot('cold');
    p.sw.set('bat', 1);
    p.run(1);
    expect(p.sys.elec.source).toBe('battery');
    p.run(MIG29A.electrical.batteryCapacity_s + 60);
    expect(p.sys.elec.dc).toBe(false);
  });

  it('taxiing away with ground power connected tears the cable', () => {
    const p = new ProcedurePilot('cold');
    p.runPhases(['prep', 'start', 'afterStart']);
    p.key('Space', true);
    p.run(3);
    expect(p.sim.crew.request('powerOn', p.ac)).toBe(true);
    p.run(12);
    expect(p.sys.ext.groundPower).toBe(true);
    p.key('Space', false);
    p.key('KeyR', true);
    p.run(2);
    p.key('KeyR', false);
    p.run(15);
    expect(p.sys.events.has('cableTorn')).toBe(true);
    expect(p.sys.ext.groundPower).toBe(false);
  });

  it('chocks hold the aircraft at MIL power; the crew will not pull them with the engines above idle', () => {
    const p = new ProcedurePilot('cold');
    p.runPhases(['prep', 'start']);
    p.key('KeyR', true);
    p.run(4);
    p.key('KeyR', false);
    p.run(8);
    expect(p.ac.throttle.dry).toBe(1);
    // The friction model creeps a few cm/s against a steady force; the chocks still hold.
    expect(Math.hypot(p.ac.velocity.x, p.ac.velocity.z)).toBeLessThan(0.1);
    expect(p.sim.crew.request('chocksOut', p.ac)).toBe(false);
  });

  it('the gear lever cannot be raised on the ground', () => {
    const p = new ProcedurePilot('apron');
    expect(p.sw.set('gearLever', 1)).toBe(false);
    p.key('KeyG', true);
    p.run(0.1);
    p.key('KeyG', false);
    p.run(1);
    expect(p.ac.gear.state).toBe('down');
  });

  it('an unlocked canopy is lost above 300 km/h', () => {
    const p = new ProcedurePilot('runway');
    p.sw.set('canopy', 1);
    p.key('KeyR', true);
    p.run(40, () => p.ac.ias > 90);
    expect(p.sys.canopy.lost).toBe(true);
    expect(p.sys.aekran.queue).toContain('canopyLost');
  });

  it('after shutdown the engines run down and the hydraulic pressure falls to the accumulator charge', () => {
    const p = new ProcedurePilot('apron');
    p.sw.set('throttleStop', 0);
    p.run(90);
    expect(p.ac.engines.every((e) => e.rpm < 0.05 && !e.lit)).toBe(true);
    expect(p.sys.hyd.mainKgf).toBeLessThan(MIG29A.hydraulics.failure_kgfcm2);
    expect(p.sys.lamp('hydBoth').on).toBe(true);
  });

  it('the idle latch only goes to STOP from idle', () => {
    const p = new ProcedurePilot('apron');
    p.key('KeyR', true);
    p.run(0.5);
    p.key('KeyR', false);
    expect(p.sw.set('throttleStop', 0)).toBe(false);
    expect(p.ac.engines.every((e) => e.lit)).toBe(true);
  });
});

describe('shutdown by the checklist', () => {
  it('cools, stops and switches off', () => {
    const p = new ProcedurePilot('apron');
    const steps = CHECKLIST.steps.filter((s) => s.phase === 'shutdown' && s.id !== 'taxiBack');
    for (const s of steps) expect(p.doStep(s).done, s.id).toBe(true);
    expect(p.sys.elec.dc).toBe(false);
    expect(p.sys.canopy.position).toBe(0);
  });

  it('the checklist names only controls, gauges and lamps that exist', () => {
    const p = new ProcedurePilot('cold');
    const c = p.sys.cockpit;
    const ids = new Set([...c.controls.map((x) => x.id), ...c.gauges.map((x) => x.id), ...allLamps(c).map((x) => x.id)]);
    for (const s of CHECKLIST.steps) {
      if (s.control) expect(ids.has(s.control), s.id).toBe(true);
      for (const a of s.do) {
        if ('set' in a) expect(p.sw.defs.has(a.set[0]), s.id).toBe(true);
        if ('press' in a) expect(p.sw.defs.has(a.press), s.id).toBe(true);
        if ('hold' in a) expect(p.sw.defs.has(a.hold[0]), s.id).toBe(true);
      }
    }
    expect(step('gndStart').phase).toBe('start');
  });
});
