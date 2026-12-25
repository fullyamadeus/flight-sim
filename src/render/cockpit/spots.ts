import { Box3, Matrix4, SkinnedMesh, Vector3, type Object3D } from 'three';
import controlsJson from '../../../data/aircraft/mig29a-cockpit/cockpit-controls.json';
import { COCKPIT, allLamps, type Bilingual, type BoxDef, type CockpitData, type ControlDef, type DisplayDef, type GaugeDef, type LampDef, type ModelRef } from '../../data/cockpit';
import type { CockpitRig, CockpitRigData } from './cockpitRig';

/** A clickable place of the supplied model (cockpit-controls.json). */
export interface ModelControl {
  id: string;
  panel: string;
  kind: string;
  zones: { box?: BoxDef; set?: number; step?: number }[];
  parts: number[];
  box?: BoxDef;
}

export const MODEL_CONTROLS = controlsJson as unknown as ModelControl[];

export type SpotItem =
  | { kind: 'control'; id: string; def: ControlDef }
  | { kind: 'inert'; id: string; label: Bilingual }
  | { kind: 'lamp'; id: string; def: LampDef }
  | { kind: 'gauge'; id: string; def: GaugeDef }
  | { kind: 'display'; id: string; def: DisplayDef };

/** Something the centre dot can point at. */
export type Spot = SpotItem & {
  /** Model frame, carrier at rest. */
  box: Box3;
  /** Joint the box moves with, or -1. */
  carrier: number;
};

/** Pointing area: at least this wide on each side, m. */
const MIN_SIDE = 0.026;
const STICK = 'controls/flight/elevator';
const THROTTLE = /^controls\/engines\/engine/;

const toBox = (b: BoxDef): Box3 => new Box3(new Vector3(...b[0]), new Vector3(...b[1]));

export function findModelControl(ref: ModelRef): ModelControl | undefined {
  return MODEL_CONTROLS.find((m) => m.id === ref.control && (!ref.panel || m.panel === ref.panel));
}

/** Click area of a control as the data and the model give it, before growing. */
export function refBox(ref: ModelRef): Box3 {
  if (ref.box) return toBox(ref.box);
  const m = findModelControl(ref);
  const b = ref.zone === undefined ? m?.box : m?.zones[ref.zone]?.box;
  if (!b) throw new Error(`no click area for model control '${ref.control}'`);
  return toBox(b);
}

function grown(b: Box3): Box3 {
  const s = b.getSize(new Vector3());
  return b.expandByVector(new Vector3(Math.max(0, MIN_SIDE - s.x) / 2, Math.max(0, MIN_SIDE - s.y) / 2, Math.max(0, MIN_SIDE - s.z) / 2));
}

/** Rest-pose bounds of each lamp of the rig. */
export function lampBounds(root: Object3D, data: CockpitRigData): Map<string, Box3> {
  const byJoint = new Map(Object.entries(data.lamps).map(([name, j]) => [j, name]));
  const out = new Map<string, Box3>();
  const v = new Vector3();
  root.traverse((o) => {
    if (!(o instanceof SkinnedMesh)) return;
    const p = o.geometry.getAttribute('position');
    const j = o.geometry.getAttribute('skinIndex');
    for (let i = 0; i < p.count; i++) {
      const name = byJoint.get(j.getX(i));
      if (!name) continue;
      if (!out.has(name)) out.set(name, new Box3());
      out.get(name)!.expandByPoint(v.fromBufferAttribute(p, i));
    }
  });
  return out;
}

export class Spots {
  readonly all: Spot[] = [];
  private readonly m = new Matrix4();
  private readonly b = new Box3();

  constructor(private readonly rig: CockpitRig, data: CockpitRigData, lamps: Map<string, Box3>, cockpit: CockpitData = COCKPIT) {
    const joint = (name: string): number => {
      const i = data.joints.findIndex((j) => j.name === name);
      if (i < 0) throw new Error(`unknown cockpit joint '${name}'`);
      return i;
    };
    const stick = joint('Cockpit:RUS');
    const grip = joint('Cockpit:RUD2');
    this.stick = stick;
    const used = new Set<ModelControl>();
    for (const def of cockpit.controls)
      for (const ref of [def.model, ...(def.model.also ?? [])]) {
        const m = findModelControl(ref);
        if (m) used.add(m);
        this.all.push({ kind: 'control', id: def.id, def, box: grown(refBox(ref)), carrier: ref.carrier ? joint(ref.carrier) : -1 });
      }
    for (const m of MODEL_CONTROLS) {
      if (used.has(m) || !m.box) continue;
      const label = cockpit.inert[m.id];
      if (!label) throw new Error(`model control '${m.id}' has neither a use nor a name`);
      // The zones alone where there are any: the whole box also takes in the travel of the part, which can cover a neighbour.
      const zones = m.zones.flatMap((z) => (z.box ? [toBox(z.box)] : []));
      const box = zones.length ? zones.reduce((u, z) => u.union(z)) : toBox(m.box);
      const ops = m.parts.flatMap((p) => data.joints[p].ops);
      // The model's stick buttons without a moving part still sit on the stick.
      const c = box.getCenter(new Vector3());
      const onStick = ops.some((o) => o.ch === STICK) || (m.panel === 'Cockpit' && Math.abs(c.x) < 0.06 && c.z > -3.85 && c.y > 0.6);
      this.all.push({ kind: 'inert', id: m.id, label, box: grown(box), carrier: onStick ? stick : ops.some((o) => THROTTLE.test(o.ch)) ? grip : -1 });
    }
    for (const def of allLamps(cockpit)) {
      let box: Box3;
      if (def.lamp) box = lamps.get(def.lamp)!.clone();
      else if (def.plate) {
        const { lamp, row, rows } = def.plate;
        box = lamps.get(lamp)!.clone();
        const h = (box.max.y - box.min.y) / rows;
        box.max.y -= row * h;
        box.min.y = box.max.y - h;
      } else {
        const { centre, size } = def.quad!;
        box = new Box3().setFromCenterAndSize(new Vector3(...centre), new Vector3(size[0], size[1], 0.002));
      }
      this.all.push({ kind: 'lamp', id: def.id, def, box, carrier: -1 });
    }
    for (const def of cockpit.displays) this.all.push({ kind: 'display', id: def.id, def, box: new Box3().setFromPoints(def.quad.map((q) => new Vector3(...q))), carrier: -1 });
    for (const def of cockpit.gauges) this.all.push({ kind: 'gauge', id: def.id, def, box: toBox(def.box), carrier: -1 });
  }

  /** Joint of the control stick: what sits on it never blocks another control. */
  readonly stick: number;

  /** First place of a control, or else of an instrument or lamp with this id. */
  find(id: string): Spot | undefined {
    return this.all.find((s) => s.id === id && s.kind === 'control') ?? this.all.find((s) => s.id === id && s.kind === 'gauge') ?? this.all.find((s) => s.id === id && s.kind === 'lamp');
  }

  /** Where the box is now. The result is reused by the next call. */
  boxOf(s: Spot): Box3 {
    this.b.copy(s.box);
    if (s.carrier >= 0) this.b.applyMatrix4(this.m.copy(this.rig.matrixOf(s.carrier)));
    return this.b;
  }
}
