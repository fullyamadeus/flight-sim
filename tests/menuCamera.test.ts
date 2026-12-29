import { beforeAll, describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { MIG29A } from '../src/data/aircraft';
import { MAP } from '../src/data/map';
import { ClearanceField, surfacePoints } from '../src/render/ClearanceField';
import { MENU_CAMERA, MenuCamera } from '../src/render/MenuCamera';
import { atAircraft, standBoxes } from '../src/render/standScene';
import { AirfieldCollision } from '../src/sim/AirfieldCollision';
import { Simulation } from '../src/sim/Simulation';
import { heightAt } from '../src/world/heightfield';
import { ModelProbe } from './exteriorModel';

let field: ClearanceField;
let skin: Vector3[];
const sim = new Simulation(MIG29A, MAP, heightAt, 'cold');
const boxes = standBoxes(MAP);
const inverse = sim.prev.orientation.clone().invert();
const body = (w: Vector3) => w.clone().sub(sim.prev.position).applyQuaternion(inverse);
const camera = () => new MenuCamera(sim.prev, (p) => field.at(p), boxes, heightAt);

beforeAll(async () => {
  const probe = await ModelProbe.load(true); // with the missiles, as the menu shows it
  probe.pose(sim.exterior.curr);
  probe.model.weapons!.show([true, true], 10);
  probe.model.group.updateMatrixWorld(true);
  field = new ClearanceField(probe.model.group, atAircraft(MAP, sim.prev));
  skin = surfacePoints(probe.model.group);
});

/** A small repeatable random generator. */
function random(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

describe('distance field of the aircraft', () => {
  it('agrees with the distance to the model itself', () => {
    const r = random(3);
    for (let i = 0; i < 40; i++) {
      const p = new Vector3((r() - 0.5) * 16, (r() - 0.5) * 7, (r() - 0.5) * 24);
      // Only where no ladder or crew is nearer.
      const extra = Math.min(...atAircraft(MAP, sim.prev).map((q) => q.distanceTo(p)));
      const best = Math.min(extra, skin.reduce((m, q) => Math.min(m, q.distanceToSquared(p)), Infinity) ** 0.5);
      expect(field.at(p)).toBeLessThan(best + 0.4);
      if (best < MENU_CAMERA.aircraft + 1) expect(Math.abs(field.at(p) - best)).toBeLessThan(0.4);
    }
  });
});

describe('menu camera', () => {
  it('stays within its limits for many random inputs', () => {
    const solid = new AirfieldCollision(boxes);
    const r = random(1);
    const cam = camera();
    let lowest = Infinity;
    let nearest = Infinity;
    let farthest = 0;
    const wrong: string[] = []; // collected: an assertion per frame would take longer than the camera
    for (let i = 0; i < 3000; i++) {
      const kind = r();
      if (kind < 0.4) cam.turn((r() - 0.5) * 1.6, (r() - 0.6) * 0.9);
      else if (kind < 0.7) cam.zoom((r() - 0.6) * 12);
      else if (kind < 0.9) cam.drag((r() - 0.5) * 1.5, (r() - 0.5) * 1.5);
      cam.update([1 / 144, 1 / 60, 1 / 30, 0.25][Math.floor(r() * 4)]);
      const w = cam.world;
      const height = w.y - heightAt(w.x, w.z);
      const skinAt = field.at(body(w));
      const far = w.distanceTo(sim.prev.position);
      if (!(height >= MENU_CAMERA.ground - 1e-6)) wrong.push(`${i}: ${height} m above the ground`);
      if (!(skinAt >= MENU_CAMERA.aircraftLeast)) wrong.push(`${i}: ${skinAt} m from the aircraft`);
      const hit = solid.hit([w]);
      if (hit) wrong.push(`${i}: inside ${hit.kind}`);
      if (!(far < MENU_CAMERA.far + 10)) wrong.push(`${i}: ${far} m away`);
      // The corners of the near plane stay in free space as well.
      if (!(cam.near * Math.hypot(1, Math.tan((MENU_CAMERA.fov * Math.PI) / 360) * Math.hypot(1, 16 / 9)) < skinAt)) wrong.push(`${i}: near plane ${cam.near}, skin ${skinAt}`);
      lowest = Math.min(lowest, height);
      nearest = Math.min(nearest, skinAt);
      farthest = Math.max(farthest, far);
    }
    expect(wrong).toEqual([]);
    // The limits were really tried.
    expect(lowest).toBeLessThan(0.35);
    expect(nearest).toBeLessThan(0.9);
    expect(farthest).toBeGreaterThan(20);
  });

  it('looks at a point on the fuselage, within the length of the aircraft', () => {
    const cam = camera();
    for (const way of [1, -1]) {
      for (let i = 0; i < 200; i++) {
        cam.drag(way, 0);
        cam.update(1 / 30);
      }
      const ahead = new Vector3(0, 0, -1).applyQuaternion(cam.orientation).applyQuaternion(inverse);
      const at = body(cam.world);
      const t = -at.x / ahead.x;
      const z = at.z + t * ahead.z;
      expect(z).toBeGreaterThan(MENU_CAMERA.slide[0] - 0.1);
      expect(z).toBeLessThan(MENU_CAMERA.slide[1] + 0.1);
      expect(at.y + t * ahead.y).toBeCloseTo(0, 1);
    }
  });

  it('stops before the shelter behind the aircraft and is free in front of it', () => {
    const cam = camera();
    const go = (yaw: number) => {
      cam.reset();
      cam.turn(yaw - (142 * Math.PI) / 180, 0);
      for (let i = 0; i < 300; i++) {
        cam.zoom(3);
        cam.update(1 / 30);
      }
      return body(cam.world);
    };
    expect(go(0).z).toBeLessThan(23);
    expect(go(Math.PI).z).toBeLessThan(-20);
  });

  it('moves without jumps while it is turned round the aircraft at a steady pace', () => {
    const cam = camera();
    for (const zoom of [-8, 8]) for (const down of [0, -1]) {
      cam.reset();
      cam.turn(0, down);
      for (let i = 0; i < 60; i++) {
        cam.zoom(zoom / 8);
        cam.update(1 / 30);
      }
      const last = cam.world.clone();
      let worst = 0;
      for (let i = 0; i < 480; i++) {
        cam.turn((2 * Math.PI) / 480, 0);
        cam.update(1 / 60);
        if (i > 10) worst = Math.max(worst, last.distanceTo(cam.world));
        last.copy(cam.world);
      }
      expect(worst, `zoom ${zoom}, pitch ${down}`).toBeLessThan(1.5); // at 28 m the turn itself is 0.37 m a frame
    }
  });
});
