/**
 * The three digits of the distance readout. Each of the model's drums has only three printed faces: the one in the
 * window, the one above and the one below. Turned like a full drum, as the rig file says, they leave the window.
 * So the drum stands still, and the strip of digits in the texture moves over its faces.
 */
import { SkinnedMesh, type BufferAttribute, type Object3D } from 'three';

/** Joints of hundreds, tens and units in cockpit-rig.json. */
export const DISTANCE_DRUMS = ['PNP-72-12:PNP.CN1', 'PNP-72-12:PNP.CN2', 'PNP-72-12:PNP.CN3'] as const;

interface Drum { uv: BufferAttribute; /** Vertex, digit it shows at 0, and its place within the digit, 0 or 1. */ vertices: [number, number, number][]; top: number; cell: number; shown: number }

export class DigitDrums {
  private readonly drums: Drum[] = [];

  /** `joints`: number of each drum's joint, most significant digit first. */
  constructor(root: Object3D, joints: readonly number[]) {
    for (const j of joints) root.traverse((o) => {
      if (!(o instanceof SkinnedMesh)) return;
      const bone = o.skeleton.bones.findIndex((b) => b.name === `c${j}`);
      if (bone < 0) return;
      const uv = o.geometry.getAttribute('uv') as BufferAttribute, at = o.geometry.getAttribute('position'), skin = o.geometry.getAttribute('skinIndex');
      const own: number[] = [];
      for (let i = 0; i < skin.count; i++) if (skin.getX(i) === bone) own.push(i);
      // The printed faces are the last three quads: below, in the window, above.
      const quads = [own.slice(-12, -8), own.slice(-8, -4), own.slice(-4)];
      if (own.length < 12) return;
      const vs = (q: number[]): [number, number] => { const v = q.map((i) => uv.getY(i)); return [Math.min(...v), Math.max(...v)]; };
      const [top, bottom] = vs(quads[1]!), cell = bottom - top;
      const vertices = quads.flatMap((q, k) => { const y = q.map((i) => at.getY(i)), mid = (Math.min(...y) + Math.max(...y)) / 2; return q.map((i, n): [number, number, number] => [i, [1, 0, 9][k]!, y[n]! > mid ? 0 : 1]); });
      this.drums.push({ uv, vertices, top, cell, shown: 0 });
    });
  }

  get count(): number { return this.drums.length; }
  /** The digits shown, most significant first. */
  get shown(): number[] { return this.drums.map((d) => d.shown); }

  set(value: number): void {
    this.drums.forEach((d, k) => {
      const digit = Math.floor(value / 10 ** (this.drums.length - 1 - k)) % 10;
      if (digit === d.shown) return;
      d.shown = digit;
      for (const [i, offset, end] of d.vertices) d.uv.setY(i, d.top + (((digit + offset) % 10) + end) * d.cell);
      d.uv.needsUpdate = true;
    });
  }
}
