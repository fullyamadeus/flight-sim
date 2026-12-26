import { BufferAttribute, BufferGeometry, CanvasTexture, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, SRGBColorSpace, Vector3, type Box3 } from 'three';
import { COCKPIT, allLamps, type LampColor, type LampDef } from '../../data/cockpit';

const FONT = '"DejaVu Sans Condensed", "DejaVu Sans", "Arial Narrow", sans-serif';
/** Texture: the AEKRAN on top, then one cell per painted lamp, unlit on the left and lit on the right. */
const W = 512;
const H = 1024;
const AEKRAN_H = 188;
const CELL = { w: 256, h: 50 };
/** Frame of the model's blank lamps, as a fraction of their width and height. */
const RIM = { x: 0.08, y: 0.13 };
/** Distance in front of the model's surface, m. */
const LIFT = 0.0008;

const LIT: Record<LampColor, [string, string]> = {
  red: ['#a01512', '#ffffff'],
  amber: ['#c8a51e', '#14120c'],
  green: ['#b5ad9c', '#0c8a18'],
  gear: ['#b5ad9c', '#0c8a18'],
  white: ['#e6e2d8', '#14120c'],
  flag: ['#f2f2ee', '#c42b20'],
};

type Quad = [Vector3, Vector3, Vector3, Vector3]; // top left, top right, bottom right, bottom left

/**
 * What the cockpit model has no part for: names on its five blank lamps, the
 * three failure flags and the AEKRAN text. One texture, two draw calls: a
 * shaded mesh for unlit faces and flags, an unshaded one for what glows.
 */
export class CockpitDisplays {
  readonly group = new Group();
  private readonly canvas = document.createElement('canvas');
  private readonly texture = new CanvasTexture(this.canvas);
  private readonly items: { def: LampDef; index: number }[] = [];
  private readonly shaded: Mesh;
  private readonly glow: Mesh;
  readonly glowMaterial = new MeshBasicMaterial();
  private shown = '';
  private text: string | null = null;

  constructor(lampBoxes: Map<string, Box3>) {
    this.canvas.width = W;
    this.canvas.height = H;
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.anisotropy = 8;
    // The distance flag comes last and shares the picture of another flag: the texture is full, and the others keep their place in it.
    const defs = allLamps().filter((l) => l.plate || l.quad).sort((a, b) => Number(a.id === 'distFlag') - Number(b.id === 'distFlag'));
    const cells = defs.length - 1, picture = (i: number): number => (i < cells ? i : defs.findIndex((d) => d.color === 'flag'));
    if (defs[cells]!.id !== 'distFlag' || AEKRAN_H + cells * CELL.h > H) throw new Error('too many painted lamps for the texture');
    const quads = defs.map((d) => (d.plate ? rowQuad(lampBoxes.get(d.plate.lamp)!, d.plate.row, d.plate.rows) : flagQuad(d)));
    defs.forEach((def, index) => {
      this.items.push({ def, index });
      if (index < cells) this.paintCell(def, index);
    });
    const cell = (i: number, lit: boolean): [number, number, number, number] => [lit ? CELL.w : 0, AEKRAN_H + picture(i) * CELL.h, CELL.w, CELL.h];
    this.shaded = new Mesh(quadGeometry(quads, quads.map((_, i) => cell(i, false))), new MeshLambertMaterial({ map: this.texture }));
    const d = COCKPIT.displays[0];
    const aekran = d.quad.map((q) => new Vector3(...q)) as Quad;
    lift(aekran, 0.001);
    this.glow = new Mesh(quadGeometry([...quads.map((q) => lifted(q)), aekran], [...quads.map((_, i) => cell(i, true)), [0, 0, W, AEKRAN_H]]), this.glowMaterial);
    this.glowMaterial.map = this.texture;
    for (const m of [this.shaded, this.glow]) {
      m.frustumCulled = false;
      this.group.add(m);
    }
    this.paintAekran('');
    this.show(new Set(), true);
  }

  /** `on`: ids of lit lamps and visible flags. `aekran`: its text, or null without power. */
  update(on: ReadonlySet<string>, aekran: string | null): void {
    this.show(on);
    const text = aekran ?? '';
    if (text !== this.text) this.paintAekran(text);
  }

  /** Draws only what is there: an unlit lamp has no lit face, a hidden flag no face at all. */
  private show(on: ReadonlySet<string>, force = false): void {
    const key = [...on].sort().join();
    if (key === this.shown && !force) return;
    this.shown = key;
    const shaded: number[] = [];
    const glow: number[] = [];
    for (const { def, index } of this.items) {
      const lit = on.has(def.id);
      if (def.color === 'flag') {
        if (lit) shaded.push(index);
      } else (lit ? glow : shaded).push(index);
    }
    glow.push(this.items.length); // the AEKRAN
    setQuads(this.shaded.geometry, shaded);
    setQuads(this.glow.geometry, glow);
  }

  private paintCell(l: LampDef, i: number): void {
    const g = this.canvas.getContext('2d')!;
    const y = AEKRAN_H + i * CELL.h;
    for (const lit of [false, true]) {
      const x = lit ? CELL.w : 0;
      const [bg, fg] = lit || l.color === 'flag' ? LIT[l.color] : ['#77705f', '#2b2a26'];
      g.save();
      g.beginPath();
      g.rect(x, y, CELL.w, CELL.h);
      g.clip();
      g.fillStyle = bg;
      g.fillRect(x, y, CELL.w, CELL.h);
      g.fillStyle = fg;
      if (l.color === 'flag') {
        for (let k = -CELL.h; k < CELL.w; k += 48) {
          g.beginPath();
          g.moveTo(x + k, y + CELL.h);
          g.lineTo(x + k + 24, y + CELL.h);
          g.lineTo(x + k + 24 + CELL.h, y);
          g.lineTo(x + k + CELL.h, y);
          g.fill();
        }
      } else {
        g.font = `600 36px ${FONT}`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(l.ru.replace(/\n/g, ' '), x + CELL.w / 2, y + CELL.h / 2 + 2, CELL.w * 0.94);
        g.fillStyle = '#0b0b0b'; // rule between two rows
        if (l.plate!.row > 0) g.fillRect(x, y, CELL.w, 3);
      }
      g.restore();
    }
    this.texture.needsUpdate = true;
  }

  private paintAekran(text: string): void {
    this.text = text;
    const g = this.canvas.getContext('2d')!;
    g.fillStyle = '#060606';
    g.fillRect(0, 0, W, AEKRAN_H);
    if (text) {
      g.fillStyle = '#ffae38';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = '600 64px "DejaVu Sans Mono", monospace';
      // Two lines where one would be squeezed.
      const words = text.split(' ');
      const lines = text.length > 11 && words.length > 1 ? [words.slice(0, Math.ceil(words.length / 2)).join(' '), words.slice(Math.ceil(words.length / 2)).join(' ')] : [text];
      lines.forEach((s, i) => g.fillText(s, W / 2, AEKRAN_H / 2 + (i - (lines.length - 1) / 2) * 76, W * 0.94));
    }
    this.texture.needsUpdate = true;
  }
}

/** Row `row` of `rows` inside the frame of a blank lamp. The lamps lean back: z changes with x, not with y. */
function rowQuad(b: Box3, row: number, rows: number): Quad {
  const at = (u: number, v: number): Vector3 => {
    const x = RIM.x + u * (1 - 2 * RIM.x);
    const y = RIM.y + v * (1 - 2 * RIM.y);
    // On the right of the panel, the outer edge is nearer the pilot.
    return new Vector3(b.min.x + x * (b.max.x - b.min.x), b.max.y - y * (b.max.y - b.min.y), b.min.z + x * (b.max.z - b.min.z));
  };
  const q: Quad = [at(0, row / rows), at(1, row / rows), at(1, (row + 1) / rows), at(0, (row + 1) / rows)];
  lift(q, LIFT);
  return q;
}

function flagQuad(l: LampDef): Quad {
  const { centre, size } = l.quad!;
  const p = (sx: number, sy: number): Vector3 => new Vector3(centre[0] + (sx * size[0]) / 2, centre[1] + (sy * size[1]) / 2, centre[2]);
  return [p(-1, 1), p(1, 1), p(1, -1), p(-1, -1)];
}

function lift(q: Quad, d: number): void {
  const n = q[3].clone().sub(q[0]).cross(q[1].clone().sub(q[0])).normalize();
  for (const p of q) p.addScaledVector(n, d);
}

function lifted(q: Quad): Quad {
  const c = q.map((p) => p.clone()) as Quad;
  lift(c, 0.0003);
  return c;
}

/** `uv`: pixel rectangles from the top left of the texture. */
function quadGeometry(quads: Quad[], uv: [number, number, number, number][]): BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const tex: number[] = [];
  quads.forEach((q, i) => {
    const n = q[3].clone().sub(q[0]).cross(q[1].clone().sub(q[0])).normalize();
    const [x, y, w, h] = uv[i];
    const e = 1; // keeps the neighbouring cell out of the filter
    const u0 = (x + e) / W, u1 = (x + w - e) / W, v0 = 1 - (y + e) / H, v1 = 1 - (y + h - e) / H;
    for (const p of q) {
      pos.push(p.x, p.y, p.z);
      nor.push(n.x, n.y, n.z);
    }
    tex.push(u0, v0, u1, v0, u1, v1, u0, v1);
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(tex), 2));
  g.setIndex(new BufferAttribute(new Uint16Array(quads.length * 6), 1));
  return g;
}

function setQuads(g: BufferGeometry, list: number[]): void {
  const ix = g.index!;
  list.forEach((q, i) => [0, 3, 2, 0, 2, 1].forEach((k, j) => ix.setX(i * 6 + j, q * 4 + k)));
  g.setDrawRange(0, list.length * 6);
  ix.needsUpdate = true;
}
