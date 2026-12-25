/** The exterior model (M4.1): the numbers of docs/m4.1-exterior/README.md, and every moving part against its simulation state. */
import { beforeAll, describe, expect, it } from 'vitest';
import { Box3, type MeshBasicMaterial } from 'three';
import rig from '../data/aircraft/mig29a-exterior/mig29a-rig.json';
import { MIG29A } from '../src/data/aircraft';
import { EXTERIOR, EXTERIOR_RAW } from '../src/data/exterior';
import { MAP } from '../src/data/map';
import { checkSources } from '../src/data/sourced';
import { FloatingOrigin } from '../src/core/FloatingOrigin';
import { neutralFrame, type ControlFrame } from '../src/input/PilotInput';
import { exteriorRest } from '../src/sim/Exterior';
import { Simulation, type StartKind } from '../src/sim/Simulation';
import { DEG, KMH } from '../src/sim/units';
import { heightAt } from '../src/world/heightfield';
import { ModelProbe, TYRES } from './exteriorModel';

const DT = 1 / 120;
let probe: ModelProbe;
beforeAll(async () => {
  probe = await ModelProbe.load();
});

const newSim = (kind: StartKind) => new Simulation(MIG29A, MAP, heightAt, kind);
function run(sim: Simulation, seconds: number, c: Partial<ControlFrame> = {}, onStep?: () => void): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    sim.step(DT, { ...neutralFrame(), ...c });
    onStep?.();
  }
}

describe('exterior model files', () => {
  it('gives every number of the exterior data a source', () => {
    expect(checkSources(EXTERIOR_RAW)).toEqual([]);
    expect(EXTERIOR.inlet.closeRpm_pct).toBe(MIG29A.engineStart.rampsCloseRpm_pct);
  });

  it('GLB and rig have the same joints, and the size is that of the README', () => {
    expect(rig.joints).toHaveLength(157);
    expect(probe.bones.filter(Boolean)).toHaveLength(157);
    expect(probe.scene.getObjectByName('j157')).toBeUndefined();
    const box = new Box3();
    for (const vs of probe.parts.values()) for (const v of vs) box.expandByPoint(v);
    [-5.729, -2.055, -8.919].forEach((v, i) => expect(Math.abs(box.min.getComponent(i) - v)).toBeLessThan(0.01));
    [5.729, 2.635, 8.457].forEach((v, i) => expect(Math.abs(box.max.getComponent(i) - v)).toBeLessThan(0.01));
  });

  it('stays within 30k triangles and 10 draw calls with flames, chute and shadow all shown', () => {
    const { triangles, calls } = probe.cost();
    expect(triangles).toBeGreaterThan(29_000);
    expect(triangles).toBeLessThanOrEqual(30_000);
    expect(calls).toBeLessThanOrEqual(10);
  });
});

describe('landing gear', () => {
  it('has the wheels in the bays when up and at the contact points when down', () => {
    probe.pose({ gearN: 0, gearL: 0, gearR: 0 });
    for (const t of TYRES) expect(probe.lowest(t).y).toBeGreaterThan(-0.5);
    probe.pose({});
    const want = [[0, -2.055, -1.61], [-1.669, -2.024, 2.079], [1.669, -2.024, 2.079]];
    TYRES.forEach((t, i) => {
      const p = probe.lowest(t);
      expect(Math.abs(p.y - want[i][1])).toBeLessThan(0.01);
      expect(Math.abs(p.z - want[i][2])).toBeLessThan(0.05);
      if (i) expect(Math.abs(p.x - want[i][0])).toBeLessThan(0.09); // half the tread: the wheel is cambered
    });
  });

  it.each(['cold', 'apron', 'runway'] as const)('parked (%s): every tyre is within 2 cm of the ground', (kind) => {
    const sim = newSim(kind);
    probe.follow(sim);
    for (const t of TYRES) {
      const p = probe.lowest(t, true);
      expect(Math.abs(p.y - sim.ground.surface(p.x, p.z).height)).toBeLessThan(0.02);
    }
    expect(sim.exterior.curr.strutL).toBeGreaterThan(0.05);
    expect(sim.exterior.curr.strutL).toBeLessThanOrEqual(0.25);
    expect(sim.exterior.curr.strutN).toBeLessThanOrEqual(0.3);
  });

  it('turns the main wheels at 23.5 rad/s rolling at 10 m/s, forwards', () => {
    const sim = newSim('runway');
    sim.aircraft.velocity.copy(sim.runwayFrame().dir).multiplyScalar(10);
    sim.step(DT, neutralFrame());
    const speed = Math.hypot(sim.aircraft.velocity.x, sim.aircraft.velocity.z);
    expect(speed).toBeCloseTo(10, 0);
    for (const i of [1, 2]) expect((sim.exterior.wheelSpeed[i] * 10) / speed).toBeCloseTo(23.5, 1);
    expect((sim.exterior.wheelSpeed[0] * 10) / speed).toBeCloseTo(10 / 0.285, 1);
    // Forwards: the top of the tyre moves towards the nose.
    for (const [t, ch] of [['Nose_tyre_L', 'spinN'], ['Main_tyre_L', 'spinL'], ['Main_tyre_R', 'spinR']] as const) {
      probe.pose({});
      const z0 = probe.point(t, (v) => v.y).z;
      probe.pose({ [ch]: 10 });
      expect(probe.point(t, (v) => v.y).z).toBeLessThan(z0 - 0.02);
    }
  });

  it('wraps the wheel angle at 360 without stepping back between two fixed steps', () => {
    const sim = newSim('runway');
    sim.aircraft.velocity.copy(sim.runwayFrame().dir).multiplyScalar(20);
    const s = exteriorRest();
    let last = 0;
    run(sim, 1, {}, () => {
      for (const alpha of [0.25, 0.75]) {
        const a = sim.exterior.interpolate(alpha, s).spinL;
        expect(a).toBeLessThan(360);
        expect((a - last + 360) % 360).toBeLessThan(30);
        last = a;
      }
    });
  });

  it('follows the gear state in mid-travel and stops the wheels once up', () => {
    const sim = newSim('airborne');
    const e = sim.exterior.curr;
    expect(e.gearL).toBe(0);
    run(sim, DT); // the lever takes its position from the gear on the first step
    run(sim, DT, { gear: true });
    run(sim, 3);
    const g = sim.aircraft.gear.position;
    expect(g).toBeGreaterThan(0.2);
    expect(g).toBeLessThan(0.8);
    for (const k of ['gearN', 'gearL', 'gearR'] as const) expect(e[k]).toBe(g);
    probe.follow(sim);
    const mid = probe.lowest('Main_tyre_L').y;
    run(sim, 6);
    probe.follow(sim);
    expect(probe.lowest('Main_tyre_L').y).toBeLessThan(mid);
    expect(e.gearN).toBe(1);
    expect(sim.exterior.wheelSpeed).toEqual([0, 0, 0]);
  });
});

describe('controls', () => {
  /** Vertical and sideways movement of a trailing edge against the neutral pose. */
  function moved(sim: Simulation, part: string) {
    probe.pose({});
    const a = probe.trailingEdge(part);
    probe.follow(sim);
    return probe.trailingEdge(part).sub(a);
  }

  it('stick back moves both stabilator trailing edges up', () => {
    const sim = newSim('runway');
    run(sim, 1, { pitch: 1, brake: 1 });
    for (const p of ['StabL', 'StabR']) expect(moved(sim, p).y).toBeGreaterThan(0.3);
    expect(sim.exterior.curr.stabL).toBeCloseTo(sim.aircraft.surface.de / DEG, 6);
    expect(sim.exterior.curr.stabR).toBe(sim.exterior.curr.stabL);
  });

  it('right roll moves the left aileron down and the right one up', () => {
    const sim = newSim('runway');
    run(sim, 1, { roll: 1, brake: 1 });
    expect(moved(sim, 'AileronL').y).toBeLessThan(-0.05);
    expect(moved(sim, 'AileronR').y).toBeGreaterThan(0.05);
    expect(sim.exterior.curr.aileronL).toBeCloseTo(sim.aircraft.surface.da / DEG, 6);
  });

  it('right pedal moves both rudder trailing edges right and turns the nosewheel right', () => {
    const sim = newSim('runway');
    run(sim, 1, { yaw: 1, brake: 1 });
    for (const p of ['RudderL', 'RudderR']) expect(moved(sim, p).x).toBeGreaterThan(0.1);
    expect(sim.exterior.curr.steerDeg).toBeCloseTo(sim.ground.noseSteer / DEG, 6);
    probe.pose({});
    const before = probe.leadingEdge('Nose_tyre_L').x;
    probe.pose({ steerDeg: sim.exterior.curr.steerDeg });
    expect(probe.leadingEdge('Nose_tyre_L').x).toBeGreaterThan(before + 0.05);
  });
});

describe('other moving parts follow the simulation', () => {
  it('flaps, with slats out whenever the flaps are down', () => {
    const sim = newSim('airborne');
    const e = sim.exterior.curr;
    expect([e.flap, e.slat]).toEqual([0, 0]);
    run(sim, DT, { flaps: true });
    run(sim, 0.5);
    expect(e.flap).toBe(sim.aircraft.flaps.position);
    expect(e.flap).toBeGreaterThan(0);
    expect(e.flap).toBeLessThan(0.6);
    expect(e.slat).toBeCloseTo(0.5, 1);
    run(sim, 3);
    expect(e.slat).toBe(1);
    probe.pose({});
    const te = probe.trailingEdge('FlapR').y;
    const le = probe.leadingEdge('LERXR').y;
    probe.follow(sim);
    expect(probe.trailingEdge('FlapR').y).toBeLessThan(te - 0.05);
    expect(probe.leadingEdge('LERXR').y).toBeLessThan(le - 0.02);
  });

  it('slats by angle of attack: in below 8°, out above 10°, in 1 s', () => {
    const sim = newSim('airborne');
    const a = sim.aircraft;
    const e = sim.exterior;
    const hold = (deg: number, t: number) => {
      a.alpha = deg * DEG;
      for (let i = 0; i < t / DT; i++) e.step(DT, a, sim.ground);
      return e.curr.slat;
    };
    expect(hold(7.9, 2)).toBe(0);
    expect(hold(12, 0.5)).toBeCloseTo(0.5, 1);
    expect(hold(12, 0.6)).toBe(1);
    expect(hold(7, 1.1)).toBe(0);
  });

  it('airbrake', () => {
    const sim = newSim('airborne');
    run(sim, DT, { airbrake: true });
    run(sim, 1.5);
    expect(sim.exterior.curr.airbrake).toBe(sim.aircraft.airbrake.position);
    expect(sim.exterior.curr.airbrake).toBeCloseTo(0.5, 1);
    probe.pose({});
    const y = probe.trailingEdge('AirbrakeU').y;
    probe.follow(sim);
    expect(probe.trailingEdge('AirbrakeU').y).toBeGreaterThan(y + 0.2);
  });

  it('canopy: open when cold, moving with the actuator, gone once it separates', () => {
    const sim = newSim('cold');
    const e = sim.exterior.curr;
    expect(e.canopy).toBe(1);
    probe.follow(sim);
    const open = probe.leadingEdge('Canopy').y;
    const c = sim.aircraft.sys.canopy;
    c.position = 0.5;
    sim.step(DT, neutralFrame());
    expect(e.canopy).toBeCloseTo(1 - c.position, 9);
    expect(e.canopy).toBeCloseTo(0.5, 1);
    probe.follow(sim);
    expect(probe.leadingEdge('Canopy').y).toBeLessThan(open - 0.3);
    c.lost = true;
    sim.step(DT, neutralFrame());
    probe.follow(sim);
    expect(probe.leadingEdge('Canopy').length()).toBe(0);
  });

  it('brake chute and its door', () => {
    const sim = newSim('runway');
    const e = sim.exterior.curr;
    const chute = probe.scene.children.find((c) => c.type === 'Group' && c.children.length === 2 && c.name === '')!;
    expect([e.chute, e.chuteDoor]).toEqual([0, 0]);
    run(sim, DT, { chute: true });
    run(sim, 0.75);
    expect(e.chuteDoor).toBe(1);
    expect(e.chute).toBe(sim.aircraft.chute.inflation);
    expect(e.chute).toBeCloseTo(0.5, 1);
    probe.follow(sim);
    expect(chute.visible).toBe(true);
    run(sim, DT, { chute: true });
    run(sim, 0.1);
    probe.follow(sim);
    expect(sim.aircraft.chute.state).toBe('jettisoned');
    expect(chute.visible).toBe(false);
  });

  it('nozzles: wide when off, 0.8 at idle, narrow at MIL, opening again with afterburner; flames fade in and out', () => {
    expect(newSim('cold').exterior.curr.nozzleL).toBe(1);
    const sim = newSim('runway');
    const a = sim.aircraft;
    const e = sim.exterior.curr;
    const hold = (dry: number, ab: number | null, t: number) => {
      a.throttle.set(dry, ab !== null, ab ?? 0);
      run(sim, t, { brake: 1 });
    };
    expect(e.nozzleL).toBeCloseTo(0.8, 2);
    hold(1, null, 0.5);
    expect(e.nozzleR).toBeGreaterThan(0.3); // still travelling
    hold(1, null, 11);
    expect(e.nozzleL).toBeLessThan(0.02);
    expect(e.flameL).toBe(0);
    a.sys.ext.chocks = true;
    hold(1, 0, 6);
    expect(e.nozzleL).toBeCloseTo(0.6, 1);
    expect(e.flameL).toBeCloseTo(0.4, 6);
    hold(1, 1, 6);
    expect(e.nozzleL).toBeCloseTo(1, 1);
    expect(e.flameR).toBeCloseTo(1, 6);
    hold(1, null, 0.1);
    expect(e.flameL).toBeCloseTo(1 - 0.1 / 0.3, 1);
    hold(1, null, 0.4);
    expect(e.flameL).toBe(0);
    // Petals close inwards.
    probe.pose({ nozzleL: 1 });
    const wide = probe.trailingEdge('NozzleL01').y;
    probe.pose({ nozzleL: 0 });
    expect(probe.trailingEdge('NozzleL01').y).toBeLessThan(wide - 0.05);
  });

  it('intake doors: shut on the ground with that engine running, open above 200 km/h or with it off', () => {
    const cold = newSim('cold');
    expect(cold.exterior.curr.inletL).toBe(0);
    const sim = newSim('runway');
    const a = sim.aircraft;
    const e = sim.exterior.curr;
    expect([e.inletL, e.inletR]).toEqual([1.44, 1.44]);
    a.engines[0].setCold(288);
    run(sim, 1, { brake: 1 });
    expect(e.inletL).toBeCloseTo(0.72, 1);
    run(sim, 1.2, { brake: 1 });
    expect([e.inletL, e.inletR]).toEqual([0, 1.44]);
    a.velocity.copy(sim.runwayFrame().dir).multiplyScalar(215 * KMH);
    run(sim, 2.2);
    expect(a.ias / KMH).toBeGreaterThan(200);
    expect(e.inletR).toBe(0);
  });

  it('interpolates between the fixed steps like the aircraft position', () => {
    const sim = newSim('airborne');
    run(sim, DT); // the lever takes its position from the gear on the first step
    run(sim, DT, { gear: true });
    run(sim, 1, { roll: 1 });
    const { prev, curr } = sim.exterior;
    const s = sim.exterior.interpolate(0.25, exteriorRest());
    expect(curr.gearN).toBeGreaterThan(prev.gearN);
    for (const k of ['gearN', 'stabL', 'aileronL'] as const) expect(s[k]).toBeCloseTo(prev[k] * 0.75 + curr[k] * 0.25, 9);
  });
});

describe('ground shadow', () => {
  it('lies 3 cm above the ground under the model, turned with it, fading out by 60 m', () => {
    const sim = newSim('runway');
    const a = sim.aircraft;
    const pose = { position: a.position.clone(), orientation: a.orientation.clone() };
    const m = probe.model;
    m.show(true);
    const ground = sim.ground.surface(a.position.x, a.position.z).height;
    const opacity = (h: number) => {
      m.updateShadow(pose, ground, h, new FloatingOrigin());
      return (m.shadow.material as MeshBasicMaterial).opacity;
    };
    expect(opacity(0)).toBe(0.5);
    expect(m.shadow.position.y - ground).toBeCloseTo(0.03, 6);
    expect(opacity(30)).toBeCloseTo(0.25, 6);
    expect(m.shadow.visible).toBe(true);
    opacity(61);
    expect(m.shadow.visible).toBe(false);
    m.show(false);
    opacity(0);
    expect(m.shadow.visible).toBe(false);
    expect(Math.cos(m.shadow.rotation.y + a.heading())).toBeCloseTo(1, 6);
  });
});
