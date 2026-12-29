/** The R-27R (M6.3): its data, model, document, and its place under the wing. */
import { beforeAll, describe, expect, it } from 'vitest';
import { Box3, Mesh, Vector3, type Object3D } from 'three';
import blueprint from '../data/weapons/r27r/blueprint.svg?raw';
import glb from '../data/weapons/r27r/r27r.glb?inline';
import rig from '../data/aircraft/mig29a-exterior/mig29a-rig.json';
import { PRESET_NAMES, preset } from '../src/Graphics';
import { MIG29A } from '../src/data/aircraft';
import { MIG29A_FILE, leafOf, printed, sourceOf } from '../src/data/aircraftFile';
import { MAP } from '../src/data/map';
import { checkSources } from '../src/data/sourced';
import { R27R, R27R_FILE, R27R_RAW } from '../src/data/weapon';
import { surfacePoints } from '../src/render/ClearanceField';
import { WeaponLoad } from '../src/render/WeaponModel';
import { atAircraft } from '../src/render/standScene';
import { exteriorRest } from '../src/sim/Exterior';
import { Simulation } from '../src/sim/Simulation';
import { heightAt } from '../src/world/heightfield';
import { ModelProbe, loadScene } from './exteriorModel';

let scene: Object3D;
let probe: ModelProbe;
beforeAll(async () => {
  scene = await loadScene(glb);
  probe = await ModelProbe.load();
});
const mesh = (name: string) => scene.getObjectByName(name) as Mesh;
const triangles = (name: string) => mesh(name).geometry.index!.count / 3;
const load = () => new WeaponLoad(scene, R27R, preset('high').weapons);

describe('weapon data', () => {
  it('names a source for every number', () => {
    const { file: _, ...data } = R27R_RAW;
    expect(checkSources(data)).toEqual([]);
  });
});

describe('the model', () => {
  it('has the published size', () => {
    for (const name of ['full', 'lite']) {
      const p = mesh(name).geometry.getAttribute('position'), v = new Vector3(), all: Vector3[] = [];
      for (let i = 0; i < p.count; i++) all.push(v.clone().fromBufferAttribute(p, i));
      const box = new Box3().setFromPoints(all), { length, span, finSpan, diameter } = R27R.size;
      expect(box.max.z - box.min.z).toBeCloseTo(length, 2);
      const reach = (from: number, to: number) => 2 * Math.max(...all.filter((q) => q.z > from && q.z < to).map((q) => Math.hypot(q.x, q.y)));
      expect(reach(length / 2 - 0.7, length / 2)).toBeCloseTo(span, 2);
      expect(reach(-0.5, 0.1)).toBeCloseTo(finSpan, 2);
      expect(reach(-1.4, -1.35)).toBeCloseTo(diameter, 2);
    }
  });
  it('is cheap, and has a simpler version for the distance', () => {
    expect(triangles('full')).toBeLessThan(900);
    expect(triangles('lite')).toBeLessThan(200);
    const q = PRESET_NAMES.map((n) => preset(n).weapons);
    for (let i = 1; i < q.length; i++) {
      expect(q[i]!.full_m).toBeGreaterThan(q[i - 1]!.full_m);
      expect(q[i]!.reach_m).toBeGreaterThan(q[i - 1]!.reach_m);
    }
  });
  it('shows what is on the rails: nothing without weapons, the pylons for ever with them', () => {
    const l = load();
    l.show(null, 5);
    expect(l.visible).toBe(false);
    l.show([true, false], 5);
    expect([l.visible, l.missiles[0].visible, l.missiles[1].visible, l.pylons.visible]).toEqual([true, true, false, true]);
    l.show([true, true], preset('high').weapons.full_m + 1);
    expect([l.missiles[0].full.visible, l.missiles[0].lite.visible]).toEqual([false, true]);
  });
});

describe('the place under the wing', () => {
  /** Points of the right missile and its pylon, model frame of the aircraft. */
  const right = (what: 'missile' | 'all') => {
    const l = load();
    l.missiles[0].visible = false;
    l.pylons.visible = what === 'all';
    l.updateMatrixWorld(true);
    return surfacePoints(l).filter((p) => p.x > 0);
  };
  it('keeps the missile off the ground, wheels compressed and tail low at take-off', () => {
    const [, y, z] = [0, -2.024 + 0.25, 2.079]; // main tyre contact, strut compressed as far as it goes
    for (const pitch of [0, 13.6]) for (const roll of [0, 4]) {
      const a = (pitch * Math.PI) / 180, b = (roll * Math.PI) / 180;
      const low = Math.min(...right('missile').map((p) => (p.y - y) * Math.cos(a) - (p.z - z) * Math.sin(a) - (p.x - 1.67) * Math.sin(b)));
      expect(low, `pitch ${pitch}, bank ${roll}`).toBeGreaterThan(0.25);
    }
  });
  it('is clear of the gear, the flaps, the slats and the ailerons in every position', () => {
    const missile = right('missile'), moving = rig.joints.map((j) => j.name).filter((n) => /R$|\.R$|^Main.*R$/.test(n) && /(Main|gear|Flap|LERX|Aileron|Stab)/.test(n) && probe.parts.has(n));
    expect(moving).toEqual(expect.arrayContaining(['Main_tyre_R', 'FlapR', 'LERXR', 'reargeardoor.R']));
    for (const u of [0, 0.25, 0.5, 0.75, 1]) {
      probe.pose({ ...exteriorRest(), gearR: u, gearL: u, flap: u, slat: u, aileronR: u * 40 - 20, stabR: u * 40 - 30 });
      for (const n of moving) {
        const bone = probe.bones[rig.joints.findIndex((j) => j.name === n)]!;
        let best = Infinity;
        for (const v of probe.parts.get(n)!) {
          const w = v.clone().applyMatrix4(bone.matrix);
          for (const p of missile) best = Math.min(best, p.distanceToSquared(w));
        }
        expect(Math.sqrt(best), `${n} at ${u}`).toBeGreaterThan(0.08);
      }
    }
  });
  it('hangs under the wing: the pylon reaches it, the missile does not', () => {
    const wing = -0.108; // underside at the pylon, measured on the model
    expect(Math.max(...right('missile').map((p) => p.y))).toBeLessThan(wing - 0.05);
    expect(Math.max(...right('all').map((p) => p.y))).toBeGreaterThan(wing);
    expect(Math.max(...right('all').map((p) => p.y))).toBeLessThan(0);
  });
  it('is clear of the ladder and of the crew at the chocks', () => {
    const sim = new Simulation(MIG29A, MAP, heightAt, 'cold'), l = load();
    l.updateMatrixWorld(true);
    const missiles = surfacePoints(l).map((p) => p.add(new Vector3(0, -0.076, -1.479))); // into the body frame
    const best = Math.min(...atAircraft(MAP, sim.prev).map((q) => Math.min(...missiles.map((p) => p.distanceToSquared(q)))));
    expect(Math.sqrt(best)).toBeGreaterThan(0.15);
  });
});

describe('the document', () => {
  const rows = R27R_FILE.sections.flatMap((s) => s.rows);
  const text = (label: string) => printed(rows.find((r) => r.label === label)!, R27R_RAW);
  it('has a source for every figure', () => {
    expect(rows.length).toBeGreaterThan(12);
    for (const r of rows) {
      expect(leafOf(r, R27R_RAW).src, r.label).not.toBe('ESTIMATED');
      expect(sourceOf(r, R27R_FILE, R27R_RAW).length, r.label).toBeGreaterThan(15);
      expect(r.remark ?? '', r.label).not.toMatch(/\d/);
    }
  });
  it('shows the figures of the missile in the game', () => {
    expect(text('Length')).toBe('4.08 m');
    expect(text('At launch')).toBe(`${R27R.mass} kg`);
    expect(text('Top speed')).toBe('Mach 4.5');
  });
  it('is a game sheet, and only the short-range missiles are still marked as missing', () => {
    expect(R27R_FILE.disclaimer).toBe(MIG29A_FILE.disclaimer);
    const arms = MIG29A_FILE.sections.find((s) => s.title === 'Armament')!;
    expect(arms.note).toBeUndefined();
    expect(arms.rows.map((r) => [r.label, !!r.absent])).toEqual([['Gun', false], ['Medium range', false], ['Short range', true]]);
  });
  it('has a blueprint with Russian labels drawn as curves', () => {
    const labels = [...blueprint.matchAll(/aria-label="([^"]+)"/g)].map((m) => m[1]);
    for (const t of ['Длина 4,08 м', 'Ø 0,23 м', '0,772 м', '0,97 м', 'Вид сбоку', 'Вид спереди', 'Размещение на самолёте']) expect(labels).toContain(t);
    expect(blueprint).not.toContain('<text');
    expect(blueprint.length).toBeLessThan(300 * 1024);
  });
  it('has its photographs', () => {
    const files = Object.keys(import.meta.glob('../data/weapons/r27r/*.jpg', { query: '?url' })).map((p) => p.split('/').pop()!);
    expect(files.sort()).toEqual(R27R_FILE.photos.map((p) => p.file).sort());
  });
});
