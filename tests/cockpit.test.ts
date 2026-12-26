/** The cockpit model (M4.2b): the tests listed in docs/m4.2b-cockpit/README.md. */
import { beforeAll, describe, expect, it } from 'vitest';
import { Euler, Matrix4, Mesh, SkinnedMesh, Vector3, type Material, type Object3D } from 'three';
import glb from '../data/aircraft/mig29a-cockpit/mig29a-cockpit.glb?inline';
import { MIG29A } from '../src/data/aircraft';
import { COCKPIT, allLamps, type ControlDef } from '../src/data/cockpit';
import { MAP } from '../src/data/map';
import { DEFAULT_BINDINGS } from '../src/input/bindings';
import { neutralFrame } from '../src/input/PilotInput';
import { COCKPIT_RIG, CockpitModel, EYE, channelOf, channelValue } from '../src/render/cockpit/CockpitModel';
import { Instruments, litLamps } from '../src/render/cockpit/instruments';
import { MODEL_CONTROLS, findModelControl, lampBounds, type Spot } from '../src/render/cockpit/spots';
import { CHECKLIST } from '../src/sim/Checklist';
import { Simulation, type StartKind } from '../src/sim/Simulation';
import { DEG, G0, KGFCM2, KMH } from '../src/sim/units';
import { heightAt } from '../src/world/heightfield';
import { loadScene } from './exteriorModel';

const DT = 1 / 120;
const SUN = new Vector3(0, 1, 0);
let root: Object3D;
let model: CockpitModel;
/** Rest-pose vertices per joint. */
const parts = new Map<number, Vector3[]>();

beforeAll(async () => {
  root = await loadScene(glb);
  model = new CockpitModel(root, new Map(), 58, 16 / 9, false);
  root.traverse((o) => {
    if (!(o instanceof SkinnedMesh)) return;
    const p = o.geometry.getAttribute('position');
    const j = o.geometry.getAttribute('skinIndex');
    for (let i = 0; i < p.count; i++) {
      const k = j.getX(i);
      if (!parts.has(k)) parts.set(k, []);
      parts.get(k)!.push(new Vector3().fromBufferAttribute(p, i));
    }
  });
});

const newSim = (kind: StartKind = 'runway') => new Simulation(MIG29A, MAP, heightAt, kind);
const show = (sim: Simulation, dt = 1): void => model.update(sim, SUN, 0, dt);
const joint = (name: string): number => {
  const i = COCKPIT_RIG.joints.findIndex((j) => j.name === name);
  expect(i, name).toBeGreaterThanOrEqual(0);
  return i;
};
const matrix = (name: string): Matrix4 => model.rig.matrixOf(joint(name)).clone();
/** Centre of a part, posed. */
function centre(name: string): Vector3 {
  const i = joint(name);
  const c = new Vector3();
  for (const v of parts.get(i)!) c.add(v);
  return c.divideScalar(parts.get(i)!.length).applyMatrix4(model.rig.matrixOf(i));
}
/** Clockwise turn of a part from its rest pose as the pilot sees it, deg, 0..360. */
function turned(name: string): number {
  const m = matrix(name);
  const x = new Vector3(1, 0, 0).transformDirection(m);
  return ((-Math.atan2(x.y, x.x) / DEG) % 360 + 360) % 360;
}
function near(angle: number, want: number, tol = 1): void {
  const d = ((((angle - want) % 360) + 540) % 360) - 180;
  expect(Math.abs(d), `${angle} against ${want}`).toBeLessThan(tol);
}

describe('files', () => {
  it('GLB, rig and controls match: 390 joints, every lamp and part', () => {
    expect(COCKPIT_RIG.joints).toHaveLength(390);
    for (let i = 0; i < 390; i++) expect(root.getObjectByName(`c${i}`), `c${i}`).toBeDefined();
    expect(root.getObjectByName('c390')).toBeUndefined();
    expect(MODEL_CONTROLS).toHaveLength(209);
    for (const m of MODEL_CONTROLS) for (const p of m.parts) expect(COCKPIT_RIG.joints[p], m.id).toBeDefined();
    const lamps = lampBounds(root, COCKPIT_RIG);
    expect(Object.keys(COCKPIT_RIG.lamps)).toHaveLength(144);
    for (const n of Object.keys(COCKPIT_RIG.lamps)) expect(lamps.has(n), n).toBe(true);
  });

  it('stays within 70k triangles and 15 draw calls', () => {
    let triangles = 0;
    let calls = 0;
    root.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      calls++;
      triangles += o.geometry.index!.count / 3;
    });
    // Without a canvas the painted lamps, flags and AEKRAN are not built: two more calls, 27 quads each at most.
    const own = allLamps().filter((l) => !l.lamp).length + COCKPIT.displays.length;
    expect(triangles + own * 2).toBeLessThanOrEqual(70_000);
    expect(calls + 2).toBeLessThanOrEqual(15);
  });
});

/** Fixed and moving structure in the rest pose, sorted into direction cells round `eye`, for many rays. */
class RayTable {
  private readonly dirs: Vector3[] = [];
  private readonly cells: number[][];
  private readonly tri: Vector3[][] = [];
  constructor(eye: Vector3) {
    const N = 1200; // evenly spread cell centres
    for (let i = 0; i < N; i++) {
      const y = 1 - (2 * i + 1) / N;
      const a = i * Math.PI * (3 - Math.sqrt(5));
      this.dirs.push(new Vector3(Math.cos(a) * Math.sqrt(1 - y * y), y, Math.sin(a) * Math.sqrt(1 - y * y)));
    }
    this.cells = this.dirs.map(() => []);
    const R = 5 * DEG; // every direction is closer than this to a cell centre
    root.traverse((o) => {
      if (!(o instanceof SkinnedMesh) || (o.material as Material).name !== 'panel') return;
      const p = o.geometry.getAttribute('position');
      const ix = o.geometry.index!;
      for (let i = 0; i < ix.count; i += 3) {
        const v = [0, 1, 2].map((k) => new Vector3().fromBufferAttribute(p, ix.getX(i + k)).sub(eye));
        const d = v.map((q) => q.clone().normalize());
        const axis = d[0].clone().add(d[1]).add(d[2]).normalize();
        const half = Math.max(...d.map((q) => axis.angleTo(q)));
        const cos = half > 80 * DEG ? -2 : Math.cos(half + R);
        const id = this.tri.push(v) - 1;
        for (let c = 0; c < N; c++) if (this.dirs[c].dot(axis) >= cos) this.cells[c].push(id);
      }
    });
  }
  private readonly o = new Vector3();
  private readonly n = new Vector3();
  hits(dir: Vector3): boolean {
    let cell = 0;
    let best = -2;
    for (let c = 0; c < this.dirs.length; c++) {
      const k = this.dirs[c].dot(dir);
      if (k > best) (best = k), (cell = c);
    }
    for (const id of this.cells[cell]) {
      const [a, b, c] = this.tri[id];
      const s1 = this.n.crossVectors(a, b).dot(dir);
      const s2 = this.n.crossVectors(b, c).dot(dir);
      const s3 = this.n.crossVectors(c, a).dot(dir);
      if (!((s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0))) continue;
      if (this.o.copy(a).add(b).add(c).dot(dir) > 0) return true;
    }
    return false;
  }
}

describe('reported faults', () => {
  it('closes the floor, sides and rear: nothing outside is seen below structure', () => {
    // tools/mig29a/cockpit/check_gaps.py does the same at 0.4° from four head positions.
    let leaks = 0;
    for (const eye of [EYE, new Vector3(-0.12, 1.02, -3.4)]) {
      const rays = new RayTable(eye);
      const d = new Vector3();
      for (let yaw = -180; yaw < 180; yaw++) {
        let above = false;
        for (let pitch = -20; pitch >= -89; pitch--) {
          d.set(Math.sin(yaw * DEG) * Math.cos(pitch * DEG), Math.sin(pitch * DEG), -Math.cos(yaw * DEG) * Math.cos(pitch * DEG));
          if (rays.hits(d)) above = true;
          else if (above) leaks++;
        }
      }
    }
    expect(leaks).toBeLessThanOrEqual(8); // of 50,400; single rays at edges, as in the README (9 of 156,000)
  }, 60_000);

  it('covers no lamp of the warning panel', () => {
    for (const [name, box] of lampBounds(root, COCKPIT_RIG)) {
      if (!name.startsWith('Tablo-1.')) continue;
      const c = box.getCenter(new Vector3()).sub(EYE);
      const d = c.length();
      const spot = model.picker.along(c.clone(), false);
      expect(spot === null || spot.kind === 'lamp' || spot.kind === 'inert', name).toBe(true);
      expect(occluder().distance(c.normalize()), name).toBeGreaterThan(d - 0.01);
    }
  });

  it('has a canopy frame that reaches the sills and follows the canopy', () => {
    const frame = parts.get(joint('EXT:Canopy'))!;
    const low = (side: number): number => Math.min(...frame.filter((v) => v.x * side > 0.25 && v.z < -2.5).map((v) => v.y));
    for (const s of [-1, 1]) expect(low(s)).toBeLessThan(0.95);
    const sim = newSim();
    show(sim);
    const shut = centre('EXT:Canopy').y;
    sim.aircraft.sys.canopy.position = 0;
    show(sim);
    expect(centre('EXT:Canopy').y).toBeGreaterThan(shut + 0.2);
    sim.aircraft.sys.canopy.lost = true;
    show(sim);
    expect(matrix('EXT:Canopy').determinant()).toBe(0);
  });
});

const occluder = (): { distance(d: Vector3): number } => (model.picker as unknown as { occluder: { distance(d: Vector3): number } }).occluder;

/** Controls whose part of the model is fixed: a place to click, nothing to move. */
const FIXED = ['elecAll', 'sysAll', 'compZero', 'flapsUp', 'flapsTo', 'flapsLdg', 'chute', 'afcsDamper', 'afcsRecover', 'afcsAltHold', 'afcsAttHold', 'afcsApproach', 'throttleStop', 'altSet', 'masterCaution', 'clockButton', 'ejectArm'];

describe('controls', () => {
  it('gives every control its own place on the model', () => {
    const seen = new Set<string>();
    for (const c of COCKPIT.controls)
      for (const ref of [c.model, ...(c.model.also ?? [])]) {
        if (ref.control) expect(findModelControl(ref), c.id).toBeDefined();
        const key = JSON.stringify([ref.control, ref.panel, ref.zone, ref.control ? null : ref.box]);
        expect(seen.has(key), `${c.id} shares ${key}`).toBe(false);
        seen.add(key);
      }
  });

  it('names every model control that has no use here, in both languages', () => {
    const inert = model.spots.all.filter((s) => s.kind === 'inert');
    expect(inert.length).toBeGreaterThan(130);
    for (const s of inert) if (s.kind === 'inert') expect(s.label.ru.length * s.label.en.length, s.id).toBeGreaterThan(0);
  });

  it('moves the part for every position', () => {
    expect(COCKPIT.controls.filter((c) => !channelOf(c)).map((c) => c.id).sort()).toEqual([...FIXED].sort());
    for (const c of COCKPIT.controls) {
      const channel = channelOf(c);
      if (!channel) continue;
      const joints = COCKPIT_RIG.joints.flatMap((j, i) => (j.ops.some((o) => o.ch === channel) ? [i] : []));
      expect(joints.length, c.id).toBeGreaterThan(0);
      const at = c.kind === 'knob' ? [c.range![0], (c.range![0] * 2 + c.range![1]) / 3, c.range![1]] : c.kind === 'button' ? [0, 1] : (c.positions ?? [0, 1]).map((_, i) => i);
      const poses = at.map((p) => {
        model.rig.set(channel, channelValue(c, p));
        model.rig.update();
        return joints.map((i) => model.rig.matrixOf(i).elements.map((e) => e.toFixed(5)).join()).join();
      });
      // A knob that turns all the way round ends where it began.
      expect(new Set(c.wrap ? poses.slice(0, 2) : poses).size, c.id).toBe(c.wrap ? 2 : at.length);
    }
  });

  it('follows the switches, in 0.08 s for a switch and 0.25 s for a lever', () => {
    const sim = newSim();
    const sw = sim.aircraft.sys.sw;
    show(sim);
    for (const [id, part, time] of [['radio', 'pde:pde.lever03', 0.08], ['canopy', 'Cockpit:RUF', 0.25]] as const) {
      const from = matrix(part);
      sw.set(id, 0);
      show(sim, time / 2);
      const half = matrix(part);
      show(sim, time / 2 + 1e-6);
      const end = matrix(part);
      show(sim, 1);
      expect(half.equals(from) || half.equals(end), id).toBe(false);
      matrix(part).elements.forEach((e, i) => expect(e).toBeCloseTo(end.elements[i], 5));
    }
  });

  it('moves stick, pedals, throttles, gear lever and airbrake switch the right way', () => {
    const sim = newSim('airborne');
    const ac = sim.aircraft;
    sim.step(DT, neutralFrame()); // puts the gear lever where the gear is: up
    show(sim);
    const rest = { stick: centre('Cockpit:RUS'), pedal: centre('Cockpit:PedalRight'), rud: centre('Cockpit:RUD1'), gear: centre('gc:gc.stick') };
    ac.stick.pitch = 1; // pulled
    ac.stick.roll = 1; // right
    ac.stick.yaw = 1; // right pedal forward
    show(sim);
    expect(centre('Cockpit:RUS').z).toBeGreaterThan(rest.stick.z + 0.02);
    expect(centre('Cockpit:RUS').x).toBeGreaterThan(rest.stick.x + 0.02);
    expect(centre('Cockpit:PedalRight').z).toBeLessThan(rest.pedal.z - 0.04);
    ac.throttle.set(1);
    show(sim);
    expect(centre('Cockpit:RUD1').z).toBeLessThan(rest.rud.z);
    ac.sys.sw.pos.gearLever = 0; // down
    show(sim);
    expect(centre('gc:gc.stick').y).toBeLessThan(rest.gear.y - 0.01);
    const slide = centre('Cockpit:RUD2.sbc').z;
    ac.sys.sw.set('airbrake', 1); // out: the slide goes aft on the throttle
    show(sim);
    expect(centre('Cockpit:RUD2.sbc').z).toBeCloseTo(slide + 0.002, 4);
  });

  it('works the airbrake from its switch and from the key alike', () => {
    const sim = newSim('airborne');
    const ac = sim.aircraft;
    const step = (n: number, airbrake = false): void => {
      for (let i = 0; i < n; i++) sim.step(DT, { ...neutralFrame(), airbrake: airbrake && i === 0 });
    };
    ac.sys.sw.step('airbrake', 1);
    step(60);
    expect(ac.airbrake.position).toBeGreaterThan(0);
    step(1, true); // the key takes it back in
    expect(ac.sys.sw.get('airbrake')).toBe(0);
    step(400);
    expect(ac.airbrake.position).toBe(0);
  });

  it('hides the stick with a key of its own', () => {
    expect(Object.values(DEFAULT_BINDINGS).filter((a) => a === 'hideStick')).toHaveLength(1);
    const sim = newSim();
    model.setStickVisible(false);
    show(sim);
    expect(matrix('Cockpit:RUS').determinant()).toBe(0);
    model.setStickVisible(true);
    show(sim);
    expect(matrix('Cockpit:RUS').determinant()).toBeCloseTo(1);
  });
});

describe('pointing', () => {
  const aim = (s: Spot, stick = true): Spot | null => model.picker.along(model.spots.boxOf(s).getCenter(new Vector3()).sub(EYE), stick);

  it('selects every control of the scripted cold start at the middle of its box, stick shown or hidden', () => {
    show(newSim('cold'));
    const ids = new Set<string>();
    for (const s of CHECKLIST.steps) {
      if (s.control) ids.add(s.control);
      for (const a of s.do) {
        if ('set' in a) ids.add(a.set[0]);
        if ('press' in a) ids.add(a.press);
        if ('hold' in a) ids.add(a.hold[0]);
      }
    }
    const missed: string[] = [];
    for (const id of ids) {
      const s = model.spots.find(id)!;
      expect(s, id).toBeDefined();
      for (const stick of [true, false]) {
        const hit = aim(s, stick);
        if (hit?.id !== id) missed.push(`${id} → ${hit?.id ?? 'nothing'}`);
      }
    }
    expect(missed).toEqual([]);
  });

  it('selects every other working control', () => {
    show(newSim('runway'));
    const missed = model.spots.all.filter((s) => s.kind === 'control' && s.def.working && aim(s)?.id !== s.id).map((s) => `${s.id} → ${aim(s)?.id ?? 'nothing'}`);
    expect(missed).toEqual([]);
  });

  it('finds nothing through a wall', () => {
    expect(model.picker.along(new Vector3(0, 0, 1))).toBeNull(); // the seat
    expect(model.picker.along(new Vector3(0, 1, 0))).toBeNull(); // the sky
  });
});

describe('instruments', () => {
  /** Channel values straight from the simulation. */
  function read(change: (sim: Simulation) => void, kind: StartKind = 'airborne'): void {
    const sim = newSim(kind);
    for (let i = 0; i < 12; i++) sim.step(DT, neutralFrame());
    change(sim);
    show(sim);
  }
  /** Freezes a getter or field of the simulation at `v`. */
  const fix = (o: object, key: string, v: unknown): void => void Object.defineProperty(o, key, { value: v, configurable: true, writable: true });

  // Needle angles for a quantity of the simulation. They follow the rig's own tables, so this tests the units,
  // signs and channels we feed it; that the tables fit the printed scales was checked on pictures.
  const DIALS: [string, string, (sim: Simulation, v: number) => void, [number, number][]][] = [
    ['airspeed', 'US-1600:US-1600.needle', (s, v) => fix(s.aircraft, 'ias', v * KMH), [[0, 0], [300, 108], [900, 324]]],
    ['altitude, long hand', 'UV-30-3:UV-30-3.needle1', (s, v) => fix(s.aircraft.sys, 'altimeterReading', v), [[0, 0], [250, 90], [1500, 180]]],
    ['altitude, short hand', 'UV-30-3:UV-30-3.needle2', (s, v) => fix(s.aircraft.sys, 'altimeterReading', v), [[0, 0], [7500, 90], [15000, 180]]],
    ['Mach', 'UMS-2.5:UMS-2.5.needle1', (s, v) => fix(s.aircraft, 'mach', v), [[0, 0], [0.75, 90], [1.5, 180]]],
    ['true airspeed', 'UMS-2.5:UMS-2.5.needle2', (s, v) => s.aircraft.velocity.set(0, 0, -v * KMH), [[0, 0], [750, 90], [1500, 180]]],
    ['engine speed, left', 'ITE-2:ITE-2.needle1', (s, v) => fix(s.aircraft.engines[0], 'rpm', v / 100), [[0, 46.95], [55, 219.1], [100, 0]]],
    ['engine speed, right', 'ITE-2:ITE-2.needle2', (s, v) => fix(s.aircraft.engines[1], 'rpm', v / 100), [[0, 46.95], [55, 219.1], [100, 0]]],
    ['gas temperature, left', 'ITG-1_L:ITG-1.needle', (s, v) => fix(s.aircraft.engines[0], 'egtC', v), [[200, 0], [650, 115], [1100, 230]]],
    ['gas temperature, right', 'ITG-1_R:ITG-1.needle', (s, v) => fix(s.aircraft.engines[1], 'egtC', v), [[200, 0], [650, 115], [1100, 230]]],
    ['voltage', 'Voltmetr:Voltmetr.needle', (s, v) => fix(s.aircraft.sys.elec, 'dcVolts', v), [[0, 0], [15, 120], [28, 224]]],
    ['brake pressure, left', 'M-2A:M-2A.needle1', (s, v) => (s.aircraft.sys.pneu.brake[0] = v * KGFCM2), [[0, 0], [8, 72], [16, 144]]],
    ['brake pressure, right', 'M-2A:M-2A.needle2', (s, v) => (s.aircraft.sys.pneu.brake[1] = v * KGFCM2), [[0, 0], [8, 72], [16, 144]]],
    ['radio altitude', 'RV-21:RV-21.Needle', (s, v) => fix(s.aircraft, 'heightAboveGround', v), [[150, 161.25], [300, 225], [600, 274]]],
    ['danger height', 'RV-21:RV-21.DAM', (s, v) => (s.aircraft.sys.sw.pos.raltBug = v), [[0, 0], [150, 161.25], [300, 225]]],
    ['clock, minutes', 'ACHS-1:CH_NMinutes_2', (s, v) => (s.aircraft.sys.clock = v), [[0, 0], [900, 90], [5400, 180]]],
    ['clock, hours', 'ACHS-1:CH_NHours_1', (s, v) => (s.aircraft.sys.clock = v), [[0, 0], [10800, 90], [54000, 90]]],
    ['stopwatch', 'ACHS-1:CH_NSecseconds', (s, v) => (s.aircraft.sys.stopwatchTime = v), [[0, 0], [15, 90], [75, 90]]],
  ];
  it.each(DIALS)('%s', (_name, part, put, points) => {
    for (const [v, angle] of points) {
      read((s) => put(s, v));
      near(turned(part), angle, 2);
    }
  });

  it('angle of attack and load turn opposite ways from zero, on tilted dials', () => {
    const at = (a: number, g: number): number[] => {
      read((s) => {
        fix(s.aircraft, 'alpha', a * DEG);
        fix(s.aircraft, 'nz', g);
      });
      return ['UAP-7:UAP-7.needle1', 'UAP-7:UAP-7.needle2'].map((p) => Math.acos((matrix(p).elements[0] + matrix(p).elements[5] + matrix(p).elements[10] - 1) / 2) / DEG);
    };
    for (const [a, g, x, y] of [[0, 0, 0, 0], [15, 5, 67.25, 67.75], [30, 9, 134.5, 121.95]]) {
      const [p, q] = at(a, g);
      expect(Math.abs(p - x)).toBeLessThan(1);
      expect(Math.abs(q - y)).toBeLessThan(1);
    }
  });

  it('attitude: nose up lowers the horizon, a right bank turns the aircraft symbol clockwise', () => {
    for (const [pitch, bank] of [[0, 0], [10, 30], [-20, -45]]) {
      read((s) => s.aircraft.orientation.setFromEuler(new Euler(pitch * DEG, 0, -bank * DEG, 'YXZ')));
      const front = new Vector3(0, 0, 1).transformDirection(matrix('KPP:KPP.PitchAngleScale'));
      expect(Math.asin(front.y) / DEG).toBeCloseTo((-pitch * 139.21875) / 90, 0);
      near(turned('KPP:KPP.Roll'), bank);
    }
  });

  it('heading: the card turns the present heading to the top, the arrow points to the course', () => {
    for (const [hdg, course] of [[0, 0], [90, 120], [250, 70]]) {
      read((s) => {
        s.aircraft.orientation.setFromEuler(new Euler(0, -hdg * DEG, 0, 'YXZ'));
        s.aircraft.sys.sw.pos.hsiCourse = course;
      });
      near(turned('PNP-72-12:PNP.CourseDisc'), -hdg);
      near(turned('PNP-72-12:PNP.NSetPathAngle'), course - hdg);
    }
  });

  it('vertical speed: zero to the left, climb turns the needle clockwise', () => {
    for (const [v, a] of [[0, 0], [10, 33.5], [-20, -49.5]]) {
      read((s) => (s.aircraft.velocity.y = v));
      near(turned('DA-200:DA-200.Needle2'), a, 1.5);
    }
  });

  it('turn needle leans into the turn; the ball swings away from the side force', () => {
    const tip = (): number => Math.max(...parts.get(joint('DA-200:DA-200.Needle1'))!.map((v) => v.clone().applyMatrix4(matrix('DA-200:DA-200.Needle1'))).filter((v) => v.y > 0.69).map((v) => v.x));
    const rest = (read((s) => s.aircraft.rates.set(0, 0, 0)), tip());
    read((s) => s.aircraft.rates.set(0, 0, 3 * DEG)); // nose right
    expect(tip()).toBeGreaterThan(rest + 0.005);
    const ball = (right: number): number => {
      read((s) => {
        s.aircraft.orientation.identity();
        s.aircraft.specificForce.set(right * G0, G0, 0);
      });
      return centre('DA-200:DA-200.skidball').x;
    };
    const mid = ball(0);
    expect(ball(0.1)).toBeLessThan(mid);
    expect(ball(-0.1)).toBeGreaterThan(mid);
  });

  it('bars: fuel, hydraulics and air follow their quantities', () => {
    const c = new Map<string, number>();
    for (const x of [1000, 2000, 3500]) {
      const sim = newSim('airborne');
      sim.aircraft.fuel = x;
      new Instruments().update(sim, (k, v) => c.set(k, v));
      expect(c.get('fuel-kg')).toBe(x);
      expect(c.get('hs/hs1-pressure')).toBeCloseTo(sim.aircraft.sys.hyd.mainKgf);
      expect(c.get('IKG/main')).toBeCloseTo(MIG29A.pneumatics.main_kgfcm2);
      show(sim);
      // The scale stretches along y: its height is the quantity.
      expect(matrix('ISTR4-2:ISTR4-2.tape').elements[5]).toBeCloseTo(x * 0.000249, 3);
    }
  });

  it('needs power where the real one does', () => {
    const c = new Map<string, number>();
    const sim = newSim('cold');
    sim.step(DT, neutralFrame());
    new Instruments().update(sim, (k, v) => c.set(k, v));
    for (const k of ['fuel-kg', 'hs/hs1-pressure', 'accelerations/Nz', 'electrical/v27']) expect(c.get(k), k).toBeLessThan(0.5);
    expect(c.get('RV-21/indicated-altitude-m')).toBe(-5);
  });

  it('sets only channels the rig has', () => {
    const known = new Set(model.rig.channels);
    new Instruments().update(newSim(), (k) => expect(known.has(k), k).toBe(true));
  });
});

describe('lamps', () => {
  const names = Object.keys(COCKPIT_RIG.lamps);

  it('has one place for every lamp, and the names exist', () => {
    const places = allLamps().map((l) => JSON.stringify(l.lamp ?? l.plate ?? l.quad));
    expect(new Set(places).size).toBe(places.length);
    for (const l of allLamps()) {
      expect([l.lamp, l.plate, l.quad].filter(Boolean), l.id).toHaveLength(1);
      if (l.lamp ?? l.plate) expect(names, l.id).toContain(l.lamp ?? l.plate!.lamp);
    }
    // The rows use the five blank lamps, and the blank lamps only.
    expect([...new Set(allLamps().flatMap((l) => (l.plate ? [l.plate.lamp] : [])))].sort()).toEqual(['06', '07', '09', '10', '11'].map((n) => `Tablo-1.${n}`));
  });

  it('lights them all in the lamp test, and none without power', () => {
    const sim = newSim();
    sim.aircraft.sys.sw.press('lampTest');
    const lit = litLamps(sim, 0, names);
    expect(lit.rig.size).toBe(names.length);
    for (const l of allLamps()) if (l.plate) expect(lit.own.has(l.id), l.id).toBe(true);
    const cold = litLamps(newSim('cold'), 0, names);
    expect(cold.rig.size).toBe(0);
    expect([...cold.own].every((id) => id.endsWith('Flag'))).toBe(true);
  });

  it('shows the gear: green legs when locked, the red lamp while moving, dark when up', () => {
    const sim = newSim();
    const legs = ['IP-52.gearnose', 'IP-52.gearleft', 'IP-52.gearright'];
    const on = (): Set<string> => litLamps(sim, 0, names).rig;
    expect(legs.every((l) => on().has(l)) && !on().has('IP-52.cp')).toBe(true);
    fixState(sim, 'retracting');
    expect(legs.some((l) => on().has(l))).toBe(false);
    expect(on().has('IP-52.cp')).toBe(true);
    fixState(sim, 'up');
    expect(on().has('IP-52.cp')).toBe(false);
  });

  it('the distance readout has three drums, and each printed face shows its digit', () => {
    expect(model.distance.count).toBe(3);
    model.distance.set(207);
    expect(model.distance.shown).toEqual([2, 0, 7]);
    model.distance.set(0);
    expect(model.distance.shown).toEqual([0, 0, 0]);
  });

  it('takes the flood lamps out of the scene when they are off', () => {
    const lights = (): number => model.scene.children.filter((o) => (o as { isSpotLight?: boolean }).isSpotLight).length;
    const sim = newSim();
    show(sim);
    expect(lights()).toBe(0);
    sim.aircraft.sys.sw.set('floodLights', 1);
    show(sim);
    expect(lights()).toBe(3);
    sim.aircraft.sys.sw.set('acftSys', 0); // no avionics bus
    show(sim);
    expect(lights()).toBe(0);
  });
});

function fixState(sim: Simulation, state: string): void {
  const g = sim.aircraft.gear;
  Object.defineProperty(g, 'state', { value: state, configurable: true });
  Object.defineProperty(g, 'downLocked', { value: false, configurable: true });
}

// Every kind the mapping relies on is a kind the data has.
it('keeps the click kind of every control', () => {
  const kinds = new Set(['toggle', 'button', 'knob', 'guard', 'lever']);
  for (const c of COCKPIT.controls as ControlDef[]) expect(kinds.has(c.click), c.id).toBe(true);
});
