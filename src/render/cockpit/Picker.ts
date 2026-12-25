import { PerspectiveCamera, Raycaster, Vector2, Vector3 } from 'three';
import type { ControlDef, GaugeDef, LampDef } from '../../data/cockpit';
import type { Layout } from './layout';

export type Hit =
  | { kind: 'control'; id: string; def: ControlDef }
  | { kind: 'lamp'; id: string; def: LampDef }
  | { kind: 'gauge'; id: string; def: GaugeDef }
  | { kind: 'display'; id: string; ru: string; en: string; tipRu: string; tipEn: string };

/** Half-size of a control's clickable area on its panel, m. */
function hitBox(c: ControlDef): [number, number] {
  switch (c.kind) {
    case 'lever':
      return [0.022, 0.03];
    case 'frame':
      return [(c.span ?? 0.1) / 2, 0.007];
    case 'throttle':
      return [0.03, 0.12];
    case 'guard':
      return [0.013, 0.007];
    case 'knob':
      return [0.013, 0.013];
    case 'button':
    case 'lampButton':
      return [0.011, 0.011];
    default:
      return [0.01, 0.012];
  }
}

/**
 * Mouse picking in the cockpit: a ray from the cockpit camera meets the
 * panel planes; the nearest panel hit is tested against the hot spots on
 * it, controls first, then lamps, displays and gauges (for the tooltips).
 */
export class Picker {
  private readonly ray = new Raycaster();
  private readonly p = new Vector3();
  private readonly d = new Vector3();
  private readonly ndc = new Vector2();

  constructor(private readonly L: Layout) {}

  pick(camera: PerspectiveCamera, ndcX: number, ndcY: number): Hit | null {
    this.ray.setFromCamera(this.ndc.set(ndcX, ndcY), camera);
    const o = this.ray.ray.origin;
    const dir = this.ray.ray.direction;
    let best: { panel: string; u: number; v: number; t: number } | null = null;
    for (const pnl of this.L.panels.values()) {
      const den = dir.dot(pnl.n);
      if (den >= -1e-4) continue; // seen from behind or edge-on
      const t = this.d.copy(pnl.centre).sub(o).dot(pnl.n) / den;
      if (t <= 0 || (best && t >= best.t)) continue;
      this.p.copy(o).addScaledVector(dir, t).sub(pnl.centre);
      const u = this.p.dot(pnl.right);
      const v = this.p.dot(pnl.up);
      const [w, h] = pnl.def.size;
      if (Math.abs(u) > w / 2 + 0.01 || Math.abs(v) > h / 2 + 0.01) continue;
      best = { panel: pnl.def.id, u, v, t };
    }
    if (!best) return null;
    const { panel, u, v } = best;
    const L = this.L;
    let hit: Hit | null = null;
    let dist = Infinity;
    for (const c of L.controls) {
      if (c.panel !== panel) continue;
      const [hx, hy] = hitBox(c);
      const du = Math.abs(u - c.at[0]);
      const dv = Math.abs(v - c.at[1]);
      if (du > hx || dv > hy) continue;
      const dd = du / hx + dv / hy;
      if (dd < dist) {
        dist = dd;
        hit = { kind: 'control', id: c.id, def: c };
      }
    }
    if (hit) return hit;
    for (const l of L.lamps) {
      if (l.panel !== panel) continue;
      if (Math.abs(u - l.at[0]) <= l.size[0] / 2 && Math.abs(v - l.at[1]) <= l.size[1] / 2) return { kind: 'lamp', id: l.id, def: l };
    }
    for (const d of L.data.displays) {
      if (d.panel !== panel) continue;
      if (Math.abs(u - d.at[0]) <= d.size[0] / 2 && Math.abs(v - d.at[1]) <= d.size[1] / 2) return { kind: 'display', ...d };
    }
    for (const g of L.gauges) {
      if (g.panel !== panel) continue;
      if (Math.hypot(u - g.at[0], v - g.at[1]) <= g.r * 1.12) return { kind: 'gauge', id: g.id, def: g };
    }
    return null;
  }
}
