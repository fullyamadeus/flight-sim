/**
 * Flight model against reference figures. Every expected value comes from
 * the `reference` section of data/aircraft/mig29a.json, where each carries
 * its source (WP, AW, DCS) or is marked ESTIMATED.
 */
import { describe, expect, it } from 'vitest';
import { MIG29A, MIG29A_RAW } from '../../src/data/aircraft';
import { MAP } from '../../src/data/map';
import { Simulation } from '../../src/sim/Simulation';
import { neutralFrame } from '../../src/input/PilotInput';
import { heightAt } from '../../src/world/heightfield';
import { KT, FPM } from '../../src/sim/units';
import { atmosphere } from '../../src/sim/atmosphere';
import { Engine } from '../../src/sim/Engine';
import * as P from './perf';

const REF = MIG29A.reference as Record<string, number & number[]>;
const SRC = (MIG29A_RAW as unknown as { reference: Record<string, { src: string }> }).reference;
const range = (k: string): [number, number] => REF[k] as unknown as [number, number];
const kt = (v: number) => v * KT * 3.6; // kt to km/h

describe('reference data is sourced', () => {
  it('cites the figures the tests depend on', () => {
    for (const k of ['rotateIas_kt', 'liftoffIas_kt', 'touchdownIas_kt', 'touchdownAoa_deg', 'climbOutRpm_pct']) expect(SRC[k].src).toBe('DCS');
    expect(SRC.climbRateMax.src).toBe('WP');
    expect(SRC.maxSpeedAltitude_kmh.src).toBe('AW');
    expect(SRC.maxSpeedSeaLevel_kmh.src).toBe('AW');
    for (const k of ['takeoffRollAb', 'takeoffRollMil', 'stallIasClean_kmh', 'sustainedTurn_degps']) expect(SRC[k].src).toBe('ESTIMATED');
  });
});

describe('take-off (time simulation, normal take-off mass)', () => {
  /** Brakes, throttle to MIL (or full AB), rotate at 125 kt to 10° pitch. */
  function takeoff(ab: boolean) {
    const sim = new Simulation(MIG29A, MAP, heightAt);
    const a = sim.aircraft;
    const f = neutralFrame();
    const start = a.position.clone();
    let liftoff = { ias: 0, roll: 0, pitch: 0 };
    let rotating = false;
    let tr = 0;
    for (let i = 0; i < 120 * 40 && !liftoff.ias; i++) {
      const t = i / 120;
      f.brake = t < 4 ? 1 : 0;
      f.throttleUp = 1;
      f.throttleUpFresh = ab && Math.abs(t - 2.5) < 0.005;
      if (a.ias >= kt(range('rotateIas_kt')[0]) / 3.6) rotating = true;
      if (rotating) {
        tr += 1 / 120;
        const want = Math.min(10, 1 + 5 * tr);
        f.pitch = Math.max(-0.4, Math.min(0.9, 0.12 * (want - a.pitch() * 57.3) - 0.08 * (a.rates.y * 57.3 - 5)));
      }
      sim.step(1 / 120, f);
      if (!a.weightOnWheels && t > 5) liftoff = { ias: a.ias * 3.6, roll: a.position.distanceTo(start), pitch: a.pitch() * 57.3 };
    }
    return { liftoff, crashed: a.crashed, scrape: sim.ground.tailScrape };
  }

  it('MIL take-off lifts off at 140-150 kt (DCS) within the estimated roll', () => {
    const r = takeoff(false);
    expect(r.crashed).toBeNull();
    const [lo, hi] = range('liftoffIas_kt');
    expect(r.liftoff.ias).toBeGreaterThan(kt(lo) - 4);
    expect(r.liftoff.ias).toBeLessThan(kt(hi) + 4);
    const [rLo, rHi] = range('takeoffRollMil');
    expect(r.liftoff.roll).toBeGreaterThan(rLo);
    expect(r.liftoff.roll).toBeLessThan(rHi);
    expect(r.liftoff.pitch).toBeGreaterThan(range('takeoffPitch_deg')[0] - 1.5);
  });

  // The DCS 140-150 kt lift-off belongs to the normal (MIL) take-off. In afterburner the
  // aircraft gains ~70 km/h during the same 2 s rotation, so allow up to 160 kt.
  it('afterburner take-off is shorter and lifts off by 160 kt', () => {
    const r = takeoff(true);
    expect(r.crashed).toBeNull();
    const [lo] = range('liftoffIas_kt');
    expect(r.liftoff.ias).toBeGreaterThan(kt(lo) - 4);
    expect(r.liftoff.ias).toBeLessThan(kt(160));
    const [rLo, rHi] = range('takeoffRollAb');
    expect(r.liftoff.roll).toBeGreaterThan(rLo);
    expect(r.liftoff.roll).toBeLessThan(rHi);
  });
});

describe('climb-out (DCS: 270 kt at 83-85 % RPM gives 985-1480 ft/min)', () => {
  it('needs about 83-85 % RPM to climb at the DCS rate at 270 kt', () => {
    const mass = P.NORMAL_TOW - 300;
    const tas = kt(REF.climbOutIas_kt) / 3.6 * 1.01;
    const { drag } = P.dragAt(300, tas, mass, 1);
    const [vsLo, vsHi] = range('climbOutRate_fpm');
    const e = new Engine(MIG29A);
    const rpmFor = (vs: number): number => {
      const need = (drag + (mass * P.G0 * vs * FPM) / tas) / 2;
      let lo = 0;
      let hi = 1;
      for (let i = 0; i < 40; i++) {
        const mid = (lo + hi) / 2;
        e.settle(mid, false);
        e.computeThrust(tas / 340, 300);
        if (e.thrust < need) lo = mid;
        else hi = mid;
      }
      return e.rpm * 100;
    };
    const [rLo, rHi] = range('climbOutRpm_pct');
    expect(rpmFor(vsLo)).toBeGreaterThan(rLo - 3);
    expect(rpmFor(vsHi)).toBeLessThan(rHi + 3);
  });
});

describe('point performance', () => {
  it('stall speed, clean, 1 g at the AOA limit (ESTIMATED range)', () => {
    const v = P.stallIas(0, P.NORMAL_TOW) * 3.6;
    const [lo, hi] = range('stallIasClean_kmh');
    expect(v).toBeGreaterThan(lo);
    expect(v).toBeLessThan(hi);
  });

  it('maximum climb rate about 330 m/s (WP; AW 65,000 ft/min)', () => {
    const c = P.maxClimb(0, P.NORMAL_TOW);
    expect(c.rate).toBeGreaterThan(REF.climbRateMax * 0.9);
    expect(c.rate).toBeLessThan(REF.climbRateMax * 1.1);
  });

  it('maximum level speed at 11 km: Mach 2.3, 2,445 km/h (AW)', () => {
    const v = P.maxLevelSpeed(11000);
    expect(v.mach).toBeGreaterThan(REF.maxSpeedAltitudeMach - 0.1);
    expect(v.mach).toBeLessThan(REF.maxSpeedAltitudeMach + 0.1);
    expect(Math.abs(v.tas * 3.6 - REF.maxSpeedAltitude_kmh)).toBeLessThan(120);
  });

  it('maximum level speed at sea level: at least 1,200 km/h (AW), at most 1,550 km/h (ESTIMATED)', () => {
    const v = P.maxLevelSpeed(0);
    expect(v.tas * 3.6).toBeGreaterThan(REF.maxSpeedSeaLevel_kmh);
    expect(v.tas * 3.6).toBeLessThan(1550);
  });

  it('sustained turn rate at sea level, full afterburner (ESTIMATED range)', () => {
    const t = P.sustainedTurn(0, P.NORMAL_TOW - 1000);
    const [lo, hi] = range('sustainedTurn_degps');
    expect(t.rate).toBeGreaterThan(lo);
    expect(t.rate).toBeLessThan(hi);
  });

  it('touchdown at 140 kt needs about 11° AOA in landing configuration (DCS)', () => {
    const aoa = P.aoaFor(REF.touchdownIas_kt * KT, 13000, 1, 1, 1.5);
    expect(Math.abs(aoa - REF.touchdownAoa_deg)).toBeLessThan(1.5);
    expect(aoa).toBeLessThan(REF.touchdownAoaMax_deg);
  });

  it('approach configuration at the DCS minimum final speed (175 kt) stays well below the 15° base-leg AOA', () => {
    const aoa = P.aoaFor(REF.finalIasMin_kt * KT, 13000, 1, 1, 200);
    expect(aoa).toBeLessThan(REF.baseAoaMax_deg);
  });

  it('service ceiling near 18 km (WP; AW 18.5 km): climb capability falls to almost nothing there', () => {
    expect(P.maxClimb(17000, 12500).rate).toBeGreaterThan(0);
    expect(P.maxClimb(17000, 12500).rate).toBeLessThan(P.maxClimb(0, 12500).rate * 0.25);
  });
});

describe('level flight without afterburner', () => {
  // The aircraft has no supercruise (migflug.com/aircraft/mig-29). Before M6.2 the model reached Mach 1.23 at 10,500 m.
  it.each([6000, 8000, 10_000, 11_000])('stays at or below Mach 1.02 at %i m, and above 0.9', (h) => {
    const a = atmosphere(h).speedOfSound, holds = (m: number) => P.thrustAvail(h, m, false) >= P.dragAt(h, m * a, P.NORMAL_TOW - 1500, 1).drag;
    expect(holds(0.9)).toBe(true);
    expect(holds(1.02)).toBe(false);
  });
});
