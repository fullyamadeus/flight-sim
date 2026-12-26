// Poses the MiG-29A cockpit: needles, switches, levers, lamps. Data: cockpit-rig.json. Same frame as the exterior model.
import { Matrix4, Quaternion, SkinnedMesh, Vector3, type Bone, type Object3D } from 'three';

interface Op { t: 'r' | 't' | 's'; ch: string; axis: number[]; c?: number[]; k?: number; o?: number; tab?: number[][] }
export interface CockpitRigData { eye: number[]; joints: { name: string; ops: Op[] }[]; lamps: Record<string, number> }

function lookup(tab: number[][], x: number): number {
  if (x <= tab[0][0]) return tab[0][1];
  for (let i = 1; i < tab.length; i++) if (x <= tab[i][0]) {
    const [x0, y0] = tab[i - 1], [x1, y1] = tab[i];
    return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return tab[tab.length - 1][1];
}
const RAD = Math.PI / 180, tmp = new Matrix4(), q = new Quaternion(), ax = new Vector3(), p = new Vector3(), c = new Vector3();
const HIDDEN = new Matrix4().makeScale(0, 0, 0);

export class CockpitRig {
  private readonly bones: Bone[];
  private readonly values = new Map<string, number>();
  private readonly byChannel = new Map<string, number[]>();
  private readonly dirty = new Set<number>();
  private readonly lampOn = new Set<string>();
  private stickHidden = false;
  readonly lampNames: readonly string[];
  constructor(root: Object3D, private readonly data: CockpitRigData) {
    this.bones = data.joints.map((_, i) => root.getObjectByName(`c${i}`) as Bone);
    if (this.bones.some((b) => !b)) throw new Error('cockpit.glb and cockpit-rig.json do not match');
    for (const b of this.bones) b.matrixAutoUpdate = false;
    root.traverse((o) => { if (o instanceof SkinnedMesh) o.frustumCulled = false; });
    data.joints.forEach((j, i) => { for (const o of j.ops) { const l = this.byChannel.get(o.ch) ?? []; if (!l.includes(i)) l.push(i); this.byChannel.set(o.ch, l); } this.dirty.add(i); });
    this.lampNames = Object.keys(data.lamps);
  }
  has(channel: string): boolean { return this.byChannel.has(channel); }
  get channels(): string[] { return [...this.byChannel.keys()]; }
  /** Sets a needle, switch or lever. Values and units: controls table and README. Only changed joints are recomputed. */
  set(channel: string, value: number): void {
    if (this.values.get(channel) === value) return;
    this.values.set(channel, value);
    for (const i of this.byChannel.get(channel) ?? []) this.dirty.add(i);
  }
  lamp(name: string, on: boolean): void {
    if (this.lampOn.has(name) === on) return;
    if (on) this.lampOn.add(name); else this.lampOn.delete(name);
    const i = this.data.lamps[name]; if (i !== undefined) this.dirty.add(i);
  }
  /** The control stick covers part of the panel; the player may hide it. */
  setStickVisible(on: boolean): void { this.stickHidden = !on; for (const i of this.byChannel.get('controls/flight/elevator') ?? []) this.dirty.add(i); }
  /** Recomputes every joint with the next update, also those posed from outside. */
  refresh(): void { this.data.joints.forEach((_, i) => this.dirty.add(i)); }
  /** Current matrix of a joint, for highlighting a control. */
  matrixOf(joint: number): Matrix4 { return this.bones[joint].matrix; }
  update(): void {
    for (const i of this.dirty) {
      const j = this.data.joints[i], m = this.bones[i].matrix.identity();
      if (j.name.startsWith('lamp:') && !this.lampOn.has(j.name.slice(5))) m.copy(HIDDEN);
      else if (this.stickHidden && j.ops.some((o) => o.ch === 'controls/flight/elevator')) m.copy(HIDDEN);
      else for (const o of j.ops) {
        const x = this.values.get(o.ch) ?? 0, v = (o.tab ? lookup(o.tab, x) : x * (o.k ?? 1)) + (o.o ?? 0);
        ax.fromArray(o.axis);
        if (o.t === 's') {                                   // bar gauge: stretch along the axis from c
          const k = Math.min(1, Math.max(1e-4, v)); c.fromArray(o.c!);
          m.multiply(tmp.makeTranslation(c.x, c.y, c.z)).multiply(tmp.makeScale(ax.x ? k : 1, ax.y ? k : 1, ax.z ? k : 1)).multiply(tmp.makeTranslation(-c.x, -c.y, -c.z));
          continue;
        }
        if (v === 0) continue;
        if (o.t === 't') tmp.makeTranslation(ax.x * v, ax.y * v, ax.z * v);
        else { tmp.makeRotationFromQuaternion(q.setFromAxisAngle(ax, v * RAD)); c.fromArray(o.c!); p.copy(c).applyMatrix4(tmp); tmp.setPosition(c.sub(p)); }
        m.multiply(tmp);
      }
      this.bones[i].matrixWorldNeedsUpdate = true;
    }
    this.dirty.clear();
  }
}
