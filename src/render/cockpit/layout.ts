import { Matrix4, Vector3 } from 'three';
import { COCKPIT, allLamps, type CockpitData, type ControlDef, type GaugeDef, type LampDef, type PanelDef } from '../../data/cockpit';

/** Atlas pixels per metre of panel. */
export const PX_PER_M = 2000;
export const ATLAS_SIZE = 2048;

/** A panel with its orthonormal frame (right, up, normal) and its atlas rectangle. */
export interface Panel {
  def: PanelDef;
  centre: Vector3;
  right: Vector3;
  up: Vector3;
  n: Vector3;
  /** Panel-local (x right, y up, z out) to cockpit frame. */
  matrix: Matrix4;
  /** Atlas rectangle, pixels. */
  ax: number;
  ay: number;
  aw: number;
  ah: number;
}

export interface Layout {
  data: CockpitData;
  panels: Map<string, Panel>;
  controls: ControlDef[];
  gauges: GaugeDef[];
  lamps: LampDef[];
  /** Atlas rectangle of the HSI compass card. */
  hsiCard: { x: number; y: number; s: number };
}

function frame(def: PanelDef): Pick<Panel, 'centre' | 'right' | 'up' | 'n' | 'matrix'> {
  const n = new Vector3(...def.n).normalize();
  const up = new Vector3(...def.up);
  up.addScaledVector(n, -up.dot(n)).normalize();
  const right = new Vector3().crossVectors(up, n).normalize();
  const centre = new Vector3(...def.centre);
  const matrix = new Matrix4().makeBasis(right, up, n).setPosition(centre);
  return { centre, right, up, n, matrix };
}

/** Panel frames and a shelf-packed atlas layout. */
export function buildLayout(data: CockpitData = COCKPIT): Layout {
  const panels = new Map<string, Panel>();
  const items = data.panels.map((d) => ({ d, w: Math.ceil(d.size[0] * PX_PER_M), h: Math.ceil(d.size[1] * PX_PER_M) }));
  // Tallest first, rows left to right.
  const sorted = [...items].sort((a, b) => b.h - a.h);
  let x = 0;
  let y = 0;
  let rowH = 0;
  const place = (w: number, h: number): [number, number] => {
    if (x + w > ATLAS_SIZE) {
      x = 0;
      y += rowH + 4;
      rowH = 0;
    }
    const p: [number, number] = [x, y];
    x += w + 4;
    rowH = Math.max(rowH, h);
    return p;
  };
  for (const it of sorted) {
    const [ax, ay] = place(it.w, it.h);
    panels.set(it.d.id, { def: it.d, ...frame(it.d), ax, ay, aw: it.w, ah: it.h });
  }
  const [cx, cy] = place(256, 256);
  if (y + rowH > ATLAS_SIZE) throw new Error('cockpit atlas overflow');
  return { data, panels, controls: data.controls, gauges: data.gauges, lamps: allLamps(data), hsiCard: { x: cx, y: cy, s: 256 } };
}

/** Atlas pixel position of panel point (u, v). */
export function atlasPx(p: Panel, u: number, v: number): [number, number] {
  return [p.ax + (u + p.def.size[0] / 2) * PX_PER_M, p.ay + (p.def.size[1] / 2 - v) * PX_PER_M];
}

/** Cockpit-frame position of panel point (u, v) at height h above the panel. */
export function panelPoint(p: Panel, u: number, v: number, h = 0, out = new Vector3()): Vector3 {
  return out.copy(p.centre).addScaledVector(p.right, u).addScaledVector(p.up, v).addScaledVector(p.n, h);
}
