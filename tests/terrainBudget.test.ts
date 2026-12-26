import { describe, expect, it } from 'vitest';
import { Frustum, Matrix4, PerspectiveCamera, Sphere, Vector3 } from 'three';
import { DEFAULT_LOD, selectNodes, TRIS_PER_CHUNK, childrenOf, makeNode } from '../src/world/quadtree';
import { buildChunkGeometry } from '../src/world/Terrain';
import { AIRFIELD_ELEVATION, heightAt, MAP_HALF, terrainHeight } from '../src/world/heightfield';
import { fromRunway, MAP } from '../src/data/map';
import { distanceTo } from '../src/core/polygon';

/** Terrain share of the frame budget on Low (see docs/PLAN.md). */
const TERRAIN_CALLS = 110;
const TERRAIN_TRIS = 110_000;

function visibleChunks(x: number, z: number, alt: number, pitchDeg: number, yawDeg: number): number {
  const cam = new PerspectiveCamera(60, 16 / 9, 1, 90_000);
  const ground = heightAt(x, z);
  cam.position.set(x, ground + alt, z);
  cam.rotation.order = 'YXZ';
  cam.rotation.set((pitchDeg * Math.PI) / 180, (yawDeg * Math.PI) / 180, 0);
  cam.updateMatrixWorld();
  const f = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
  // Conservative bounding sphere like the real chunks (height range 0..2.4 km).
  return selectNodes(x, z, alt).filter((n) =>
    f.intersectsSphere(new Sphere(new Vector3(n.cx, 1200, n.cz), Math.hypot(n.size / 2, n.size / 2, 1200))),
  ).length;
}

describe('terrain LOD', () => {
  it('stays within its share of the frame budget from every viewpoint', () => {
    let worst = 0;
    for (const [x, z] of [MAP.runway.centre, [0, 0], [10_000, -40_000], [MAP_HALF - 500, MAP_HALF - 500], [-90_000, 60_000]])
      for (const alt of [5, 50, 300, 1500, 5000, 12_000, 18_000])
        for (const pitch of [10, 0, -15, -45, -90])
          for (let yaw = 0; yaw < 360; yaw += 30) worst = Math.max(worst, visibleChunks(x, z, alt, pitch, yaw));
    expect(worst).toBeLessThanOrEqual(TERRAIN_CALLS);
    expect(worst * TRIS_PER_CHUNK).toBeLessThanOrEqual(TERRAIN_TRIS);
  });

  it('covers the map without overlaps (leaf areas sum to the visible area)', () => {
    const nodes = selectNodes(0, 0, 100, { ...DEFAULT_LOD, maxDistance: Infinity });
    const area = nodes.reduce((a, n) => a + n.size * n.size, 0);
    expect(area).toBeCloseTo(DEFAULT_LOD.rootSize ** 2, -3);
    expect(new Set(nodes.map((n) => n.key)).size).toBe(nodes.length);
  });

  it('refines near the camera and stays coarse far away', () => {
    const nodes = selectNodes(0, 0, 20);
    const near = nodes.find((n) => Math.abs(n.cx) <= n.size && Math.abs(n.cz) <= n.size)!;
    expect(near.level).toBe(DEFAULT_LOD.maxLevel);
    const far = nodes.reduce((a, n) => (Math.hypot(n.cx, n.cz) > Math.hypot(a.cx, a.cz) ? n : a));
    expect(far.level).toBeLessThan(5);
  });

  it('children tile their parent exactly', () => {
    const p = makeNode(3, 2, 5, DEFAULT_LOD.rootSize);
    const kids = childrenOf(p, DEFAULT_LOD.rootSize);
    expect(kids.reduce((a, k) => a + k.size * k.size, 0)).toBeCloseTo(p.size * p.size, 6);
    for (const k of kids) {
      expect(Math.abs(k.cx - p.cx)).toBeCloseTo(p.size / 4, 6);
      expect(Math.abs(k.cz - p.cz)).toBeCloseTo(p.size / 4, 6);
    }
  });
});

describe('terrain chunk geometry', () => {
  it('has the triangle count the budget assumes and a tight bounding sphere', () => {
    const n = makeNode(DEFAULT_LOD.maxLevel, 256, 256, DEFAULT_LOD.rootSize);
    const g = buildChunkGeometry(n);
    expect(g.index!.count / 3).toBe(TRIS_PER_CHUNK);
    const pos = g.getAttribute('position');
    const s = g.boundingSphere!;
    for (let i = 0; i < pos.count; i++) {
      const d = Math.hypot(pos.getX(i) - s.center.x, pos.getY(i) - s.center.y, pos.getZ(i) - s.center.z);
      expect(d).toBeLessThanOrEqual(s.radius + 1e-3);
    }
  });

  it('is level on the whole airfield: runway, starts and taxi route', () => {
    const [ox, oz] = MAP.airfield.position;
    const { starts, taxiRoute07 } = MAP.airfield.layout;
    for (let a = -1300; a <= 1300; a += 50) for (const r of [-25, 0, 25]) expect(heightAt(...fromRunway(a, r))).toBe(AIRFIELD_ELEVATION);
    for (const s of Object.values(starts)) expect(heightAt(ox + s.x, oz + s.z)).toBe(AIRFIELD_ELEVATION);
    for (const [x, z] of taxiRoute07) expect(heightAt(ox + x, oz + z)).toBe(AIRFIELD_ELEVATION);
  });

  it('has no step at the edge of the pad: the ground follows the skirt down to the terrain', () => {
    const [ox, oz] = MAP.airfield.position;
    const [x, z] = MAP.airfield.layout.pad[12]; // the eastern corner
    const n = Math.hypot(x, z);
    let last = AIRFIELD_ELEVATION;
    for (let d = -5; d < 700; d += 0.5) {
      const h = heightAt(ox + x + (x / n) * d, oz + z + (z / n) * d);
      expect(Math.abs(h - last)).toBeLessThan(0.2);
      last = h;
    }
  });

  it('never lets a terrain triangle rise through the pad, at any level of detail', () => {
    const [ox, oz] = MAP.airfield.position;
    const pad = MAP.airfield.layout.pad.map(([x, z]) => [ox + x, oz + z] as const);
    for (let level = 3; level <= DEFAULT_LOD.maxLevel; level++) {
      const step = DEFAULT_LOD.rootSize / 2 ** level / 20;
      // Every grid vertex whose cells can reach the pad must be sunk.
      const i0 = Math.floor((ox - 2300) / step) - 1;
      const k0 = Math.floor((oz - 1100) / step) - 1;
      for (let i = i0; i * step < ox + 1500 + 2 * step; i++)
        for (let k = k0; k * step < oz + 1100 + 2 * step; k++) if (distanceTo(pad, i * step, k * step) <= step * Math.SQRT2) expect(terrainHeight(i * step, k * step, step)).toBeLessThanOrEqual(AIRFIELD_ELEVATION - 2.5);
    }
  });

  it('is deterministic', () => {
    expect(heightAt(31_234.5, -77_000)).toBe(heightAt(31_234.5, -77_000));
  });
});
