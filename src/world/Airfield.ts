import {
  BoxGeometry,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  ConeGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  PlaneGeometry,
  Quaternion,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { AIRFIELD_ELEVATION, heightAt } from './heightfield';
import { srgb } from './color';
import { MAP, pavedAreas } from '../data/map';

/**
 * Placeholder airfield at the map centre plus scattered scenery, standing in
 * for the object load of later milestones: runway (1 draw call), instanced
 * buildings (1), instanced trees (1).
 *
 * Runway, taxiway and apron come from the map data file (data/maps/). The
 * placeholder map has a generic runway, not a real airfield; Damgarten comes
 * with the real map in M4. The geometry assumes a north-south runway.
 */
export interface Anchored {
  object: { position: Vector3 };
  world: Vector3;
}

export function createAirfield(): { group: Group; anchors: Anchored[] } {
  const group = new Group();
  group.name = 'airfield';
  const anchors: Anchored[] = [];
  const base = new Vector3(MAP.runway.centre[0], AIRFIELD_ELEVATION, MAP.runway.centre[1]);

  // Runway, taxiway and apron merged into one mesh, 0.25 m above the flat ground.
  const parts: BufferGeometry[] = [];
  const rw = MAP.runway;
  const strip = (w: number, l: number, x: number, z: number): void => {
    const g = new PlaneGeometry(w, l);
    g.rotateX(-Math.PI / 2);
    g.translate(x - rw.centre[0], rw.surfaceOffset, z - rw.centre[1]);
    parts.push(g);
  };
  strip(rw.width, rw.length, rw.centre[0], rw.centre[1]); // runway
  // Taxiway, apron and links: the same rectangles the ground model drives on.
  for (const p of pavedAreas()) strip(p.hx * 2, p.hz * 2, p.x, p.z);
  // Polygon offset keeps the paved surface from z-fighting with the ground far away.
  const pavedMat = new MeshLambertMaterial({ color: srgb(0x5e5f5d), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const runway = new Mesh(mergeGeometries(parts), pavedMat);
  runway.name = 'runway';
  runway.receiveShadow = true;
  group.add(runway);
  anchors.push({ object: runway, world: base.clone() });

  const stand = createStandMarker();
  group.add(stand);
  anchors.push({ object: stand, world: base.clone() });

  // Buildings: hangars and blocks east of the runway.
  const rng = mulberry32(29);
  const box = new BoxGeometry(1, 1, 1);
  box.translate(0, 0.5, 0);
  const nBuild = 160;
  const buildings = new InstancedMesh(box, new MeshLambertMaterial({ color: srgb(0x8a877f) }), nBuild);
  const m = new Matrix4();
  const q = new Quaternion();
  const up = new Vector3(0, 1, 0);
  for (let i = 0; i < nBuild; i++) {
    const x = 520 + rng() * 900;
    const z = -1300 + rng() * 2600;
    const w = 12 + rng() * 40;
    const l = 12 + rng() * 60;
    const h = 5 + rng() * 12;
    q.setFromAxisAngle(up, rng() < 0.7 ? 0 : Math.PI / 2);
    m.compose(new Vector3(x, heightAt(x, z) - AIRFIELD_ELEVATION, z), q, new Vector3(w, h, l));
    buildings.setMatrixAt(i, m);
  }
  buildings.computeBoundingSphere();
  buildings.name = 'buildings';
  group.add(buildings);
  anchors.push({ object: buildings, world: base.clone() });

  // Trees: clumps of 8-triangle cones in a 9 km radius around the field.
  const cone = new ConeGeometry(1, 1, 4, 1, true);
  cone.translate(0, 0.5, 0);
  const nTrees = 3000;
  const trees = new InstancedMesh(cone, new MeshLambertMaterial({ color: srgb(0x2f3a26) }), nTrees);
  let placed = 0;
  while (placed < nTrees) {
    const cx = (rng() - 0.5) * 18000;
    const cz = (rng() - 0.5) * 18000;
    if (Math.abs(cx) < 900 && Math.abs(cz) < 2200) continue; // keep the field clear
    const clump = 20 + Math.floor(rng() * 40);
    for (let k = 0; k < clump && placed < nTrees; k++) {
      const x = cx + (rng() - 0.5) * 300;
      const z = cz + (rng() - 0.5) * 300;
      const s = 6 + rng() * 6;
      q.setFromAxisAngle(up, rng() * Math.PI);
      m.compose(new Vector3(x, heightAt(x, z) - AIRFIELD_ELEVATION - 0.5, z), q, new Vector3(s * 0.45, s * 1.6, s * 0.45));
      trees.setMatrixAt(placed++, m);
    }
  }
  trees.computeBoundingSphere();
  trees.name = 'trees';
  group.add(trees);
  anchors.push({ object: trees, world: base.clone() });

  return { group, anchors };
}

/**
 * The aircraft stand, where the cold start begins and the shutdown checklist
 * ends: a yellow box with a cross at the stopping point, a lead-in line from
 * the taxiway, and four orange flags that can be seen from the cockpit while
 * taxiing. One draw call. Positions are relative to the runway centre.
 */
export function createStandMarker(): Mesh {
  const rw = MAP.runway;
  const [sx, sz] = MAP.starts.cold.position;
  const x0 = sx - rw.centre[0];
  const z0 = sz - rw.centre[1];
  const half = 12; // m, clear of the wingtips
  const yellow = srgb(0xc2a02c);
  const orange = srgb(0xc4581f);
  const grey = srgb(0x9a9c98);
  const parts: BufferGeometry[] = [];
  const add = (g: BufferGeometry, c: Color): void => {
    const n = g.getAttribute('position').count;
    g.setAttribute('color', new Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3));
    parts.push(g);
  };
  /** Painted strip, just above the paving. */
  const line = (w: number, l: number, x: number, z: number): void => {
    const g = new PlaneGeometry(w, l);
    g.rotateX(-Math.PI / 2);
    g.translate(x, rw.surfaceOffset + 0.02, z);
    add(g, yellow);
  };
  for (const s of [-1, 1]) {
    line(2 * half, 0.4, x0, z0 + s * half);
    line(0.4, 2 * half, x0 + s * half, z0);
  }
  line(0.4, 6, x0, z0);
  const lead = x0 - MAP.taxiway.offset;
  line(Math.abs(lead), 0.4, x0 - lead / 2, z0);
  for (const i of [-1, 1])
    for (const j of [-1, 1]) {
      const x = x0 + i * half;
      const z = z0 + j * half;
      const pole = new BoxGeometry(0.12, 4, 0.12);
      pole.translate(x, rw.surfaceOffset + 2, z);
      add(pole, grey);
      // Two crossed panels, so the flag shows from every side.
      for (const [w, d] of [[1.6, 0.06], [0.06, 1.6]]) {
        const flag = new BoxGeometry(w, 1.1, d);
        flag.translate(x, rw.surfaceOffset + 3.4, z);
        add(flag, orange);
      }
    }
  const mat = new MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
  const mesh = new Mesh(mergeGeometries(parts), mat);
  mesh.name = 'stand';
  return mesh;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
