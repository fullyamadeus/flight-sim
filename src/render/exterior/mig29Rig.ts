// Poses the MiG-29A model from simulation state. Data: mig29a-rig.json (built by build_mig29.py).
// Model frame: x right, y up, z aft (nose = -z), metres.
import { Bone, Matrix4, Quaternion, SkinnedMesh, Vector3, type Object3D } from 'three';

export type Channel =
  | 'rudder' | 'stabL' | 'stabR' | 'aileronL' | 'aileronR' | 'flap' | 'slat' | 'airbrake' | 'chuteDoor'
  | 'gearN' | 'gearL' | 'gearR' | 'steerDeg' | 'strutN' | 'strutL' | 'strutR' | 'spinN' | 'spinL' | 'spinR'
  | 'inletL' | 'inletR' | 'canopy' | 'nozzleL' | 'nozzleR';

/** One rotation or translation. Ops of a joint multiply in order, outermost first. */
interface Op { t: 'r' | 't'; ch: Channel; axis: number[]; c?: number[]; k?: number; tab?: number[][] }
export interface RigData { joints: { name: string; ops: Op[] }[] }

/** Raw channel values; see README.md for units and signs. */
export type RigState = Record<Channel, number>;
export const restState = (): RigState => ({
  rudder: 0, stabL: 0, stabR: 0, aileronL: 0, aileronR: 0, flap: 0, slat: 0, airbrake: 0, chuteDoor: 0,
  gearN: 1, gearL: 1, gearR: 1, steerDeg: 0, strutN: 0, strutL: 0, strutR: 0, spinN: 0, spinL: 0, spinR: 0,
  inletL: 0, inletR: 0, canopy: 0, nozzleL: 0, nozzleR: 0,
});

function lookup(tab: number[][], x: number): number {
  if (x <= tab[0][0]) return tab[0][1];
  for (let i = 1; i < tab.length; i++) {
    if (x <= tab[i][0]) {
      const [x0, y0] = tab[i - 1], [x1, y1] = tab[i];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return tab[tab.length - 1][1];
}

const RAD = Math.PI / 180;
const tmp = new Matrix4(), q = new Quaternion(), axis = new Vector3(), p = new Vector3();

/** Writes the matrix of one joint (model space) into out. */
export function jointMatrix(ops: Op[], s: RigState, out: Matrix4): Matrix4 {
  out.identity();
  for (const o of ops) {
    const v = o.tab ? lookup(o.tab, s[o.ch]) : s[o.ch] * (o.k ?? 1);
    if (v === 0) continue;
    axis.fromArray(o.axis);
    if (o.t === 't') tmp.makeTranslation(axis.x * v, axis.y * v, axis.z * v);
    else {
      tmp.makeRotationFromQuaternion(q.setFromAxisAngle(axis, v * RAD));
      p.fromArray(o.c!);                       // rotate about c: T(c) R T(-c)
      const c = p.clone();
      p.applyMatrix4(tmp);
      tmp.setPosition(c.sub(p));
    }
    out.multiply(tmp);
  }
  return out;
}

export class Mig29Rig {
  readonly state = restState();
  private readonly bones: Bone[];
  constructor(root: Object3D, private readonly data: RigData) {
    const bones = data.joints.map((_, i) => root.getObjectByName(`j${i}`) as Bone);
    if (bones.some((b) => !b)) throw new Error('mig29a.glb and mig29a-rig.json do not match');
    this.bones = bones;
    for (const b of bones) b.matrixAutoUpdate = false;
    // Moving parts leave the rest-pose bounds, so cull the aircraft as a whole instead.
    root.traverse((o) => { if (o instanceof SkinnedMesh) o.frustumCulled = false; });
  }
  /** Call once per rendered frame after changing state. */
  update(): void {
    this.data.joints.forEach((j, i) => {
      if (!j.ops.length) return;
      jointMatrix(j.ops, this.state, this.bones[i].matrix);
      this.bones[i].matrixWorldNeedsUpdate = true;
    });
  }
}
