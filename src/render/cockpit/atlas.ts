import { scaleAngle, type GaugeDef, type ScaleDef } from '../../data/cockpit';
import { ATLAS_SIZE, PX_PER_M, atlasPx, type Layout, type Panel } from './layout';

const LABEL = '#dfe3dc';
const FONT = '"DejaVu Sans Condensed", "DejaVu Sans", "Arial Narrow", sans-serif';
const BAND: Record<string, string> = { red: '#c8352a', yellow: '#d9b230', brown: '#8a5a2c', white: '#e8e8e0', green: '#4bb35a' };

/** Pixels for a length in metres. */
const px = (m: number): number => m * PX_PER_M;

/**
 * Paints the static cockpit atlas: panel faces with Russian labels, dial
 * faces, lamp legends, display windows and the HSI compass card. Drawn once.
 */
export function paintAtlas(L: Layout): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = ATLAS_SIZE;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
  for (const p of L.panels.values()) paintPanel(g, p);
  for (const t of L.data.titles) {
    const p = L.panels.get(t.panel)!;
    const [x, y] = atlasPx(p, t.at[0], t.at[1]);
    text(g, t.ru, x, y, 15, LABEL, true);
    const w = g.measureText(t.ru).width;
    g.strokeStyle = 'rgba(223,227,220,0.5)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(x - w / 2 - 30, y);
    g.lineTo(x - w / 2 - 6, y);
    g.moveTo(x + w / 2 + 6, y);
    g.lineTo(x + w / 2 + 30, y);
    g.stroke();
  }
  for (const ctl of L.controls) {
    const p = L.panels.get(ctl.panel)!;
    paintControl(g, p, ctl);
  }
  for (const gd of L.gauges) paintGauge(g, L.panels.get(gd.panel)!, gd);
  for (const l of L.lamps) {
    const p = L.panels.get(l.panel)!;
    const [x, y] = atlasPx(p, l.at[0], l.at[1]);
    const w = px(l.size[0]);
    const h = px(l.size[1]);
    if (l.color === 'flag') {
      // Mechanical failure flag: red and white stripes.
      g.save();
      g.beginPath();
      g.rect(x - w / 2, y - h / 2, w, h);
      g.clip();
      g.fillStyle = '#f2f2ee';
      g.fillRect(x - w / 2, y - h / 2, w, h);
      g.fillStyle = '#c42b20';
      for (let k = -h; k < w; k += 8) {
        g.beginPath();
        g.moveTo(x - w / 2 + k, y + h / 2);
        g.lineTo(x - w / 2 + k + 4, y + h / 2);
        g.lineTo(x - w / 2 + k + 4 + h, y - h / 2);
        g.lineTo(x - w / 2 + k + h, y - h / 2);
        g.fill();
      }
      g.restore();
      continue;
    }
    g.fillStyle = '#8c8c88';
    g.fillRect(x - w / 2, y - h / 2, w, h);
    g.strokeStyle = '#151515';
    g.lineWidth = 3;
    g.strokeRect(x - w / 2, y - h / 2, w, h);
    if (l.ru) {
      const lines = l.ru.split('\n');
      const size = Math.min(h / (lines.length + 0.4), 15);
      lines.forEach((ln, i) => text(g, ln, x, y + (i - (lines.length - 1) / 2) * size * 1.05, size, '#ffffff', true, w * 0.92));
    }
  }
  for (const d of L.data.displays) {
    const p = L.panels.get(d.panel)!;
    const [x, y] = atlasPx(p, d.at[0], d.at[1]);
    g.fillStyle = '#050505';
    g.fillRect(x - px(d.size[0]) / 2 - 4, y - px(d.size[1]) / 2 - 4, px(d.size[0]) + 8, px(d.size[1]) + 8);
  }
  paintCard(g, L.hsiCard.x, L.hsiCard.y, L.hsiCard.s);
  return c;
}

function text(g: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, color: string, bold = false, maxW?: number): void {
  g.font = `${bold ? '600 ' : ''}${size}px ${FONT}`;
  g.fillStyle = color;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  if (maxW) g.fillText(s, x, y, maxW);
  else g.fillText(s, x, y);
}

function paintPanel(g: CanvasRenderingContext2D, p: Panel): void {
  const { ax, ay, aw, ah } = p;
  g.fillStyle = p.def.color;
  g.fillRect(ax, ay, aw, ah);
  // Slight vignette and a worn edge: sober, not glossy.
  const grd = g.createRadialGradient(ax + aw / 2, ay + ah / 2, Math.min(aw, ah) * 0.2, ax + aw / 2, ay + ah / 2, Math.max(aw, ah) * 0.75);
  grd.addColorStop(0, 'rgba(255,255,255,0.03)');
  grd.addColorStop(1, 'rgba(0,0,0,0.28)');
  g.fillStyle = grd;
  g.fillRect(ax, ay, aw, ah);
  // Deterministic speckle (paint texture).
  let s = 1234567 + ax * 7 + ay * 13;
  g.fillStyle = 'rgba(0,0,0,0.06)';
  for (let i = 0; i < (aw * ah) / 260; i++) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    const x = ax + (s % aw);
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    g.fillRect(x, ay + (s % ah), 2, 2);
  }
  g.strokeStyle = 'rgba(0,0,0,0.6)';
  g.lineWidth = 6;
  g.strokeRect(ax + 3, ay + 3, aw - 6, ah - 6);
  // Corner screws.
  for (const [sx, sy] of [[ax + 14, ay + 14], [ax + aw - 14, ay + 14], [ax + 14, ay + ah - 14], [ax + aw - 14, ay + ah - 14]]) {
    g.fillStyle = '#1d2a2b';
    g.beginPath();
    g.arc(sx, sy, 6, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#5d6b6b';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(sx - 4, sy);
    g.lineTo(sx + 4, sy);
    g.stroke();
  }
}

function paintControl(g: CanvasRenderingContext2D, p: Panel, c: { at: [number, number]; kind: string; ru: string; positions?: [string, string][]; span?: number; style?: string }): void {
  const [x, y] = atlasPx(p, c.at[0], c.at[1]);
  // Mounting: a dark ring for switches and knobs, a bezel for buttons.
  if (c.kind === 'toggle' || c.kind === 'knob' || c.kind === 'lever') {
    g.fillStyle = '#111616';
    g.beginPath();
    g.arc(x, y, c.kind === 'lever' ? 22 : 13, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#6f7a78';
    g.lineWidth = 2;
    g.stroke();
  } else if (c.kind === 'button') {
    g.fillStyle = '#0c0e0e';
    g.fillRect(x - 14, y - 14, 28, 28);
  } else if (c.kind === 'frame') {
    g.strokeStyle = 'rgba(223,227,220,0.35)';
    g.lineWidth = 2;
    const w = px(c.span ?? 0.1);
    g.strokeRect(x - w / 2, y - 8, w, 16);
  } else if (c.kind === 'throttle') {
    // Throttle slot with STOP / МГ / МАКС / ФОРСАЖ marks.
    g.fillStyle = '#0b0d0d';
    const [, yTop] = atlasPx(p, c.at[0], 0.1);
    const [, yBot] = atlasPx(p, c.at[0], -0.115);
    g.fillRect(x - 7, yTop, 14, yBot - yTop);
    const marks: [number, string][] = [[-0.1, 'СТОП'], [-0.08, 'МГ'], [0.06, 'МАКС'], [0.09, 'ФОРС']];
    for (const [v, s] of marks) {
      const [, ym] = atlasPx(p, c.at[0], v);
      g.fillStyle = LABEL;
      g.fillRect(x - 22, ym - 1, 12, 2);
      text(g, s, x - 44, ym, 13, LABEL, true);
    }
    return;
  }
  if (!c.ru) return;
  const lines = c.ru.split('\n');
  const above = c.kind === 'lever' ? 34 : 26;
  const maxW = c.kind === 'toggle' || c.kind === 'guard' ? 42 : 80;
  lines.forEach((ln, i) => text(g, ln, x, y - above - (lines.length - 1 - i) * 12, 11, LABEL, true, maxW));
  // Position names for multi-position switches whose names are not just ON/OFF.
  const pos = c.positions;
  if (pos && pos.length >= 2 && !(pos.length === 2 && pos[1][0] === 'ВКЛ')) {
    const s = pos.map((q) => q[0]).filter(Boolean).join(' · ');
    text(g, s, x, y + (c.kind === 'lever' ? 32 : 22), 9, 'rgba(223,227,220,0.85)', false, c.kind === 'toggle' ? 44 : 110);
  } else if (pos) {
    text(g, 'ВКЛ', x, y + 21, 9, 'rgba(223,227,220,0.7)');
  }
}

/** Dial face: black disc, bezel, scales with ticks, bands and labels. */
function paintGauge(g: CanvasRenderingContext2D, p: Panel, gd: GaugeDef): void {
  const [x, y] = atlasPx(p, gd.at[0], gd.at[1]);
  const R = px(gd.r);
  g.fillStyle = '#26292a';
  g.beginPath();
  g.arc(x, y, R * 1.14, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#0c0d0e';
  g.beginPath();
  g.arc(x, y, R * 1.02, 0, Math.PI * 2);
  g.fill();
  if (gd.type === 'adi' || gd.type === 'hsi') {
    // Fixed marks around the ADI / HSI window.
    g.strokeStyle = '#e8e8e0';
    g.lineWidth = 3;
    for (const a of gd.type === 'adi' ? [-60, -30, -20, -10, 0, 10, 20, 30, 60] : [0, 45, 90, 135, 180, 225, 270, 315]) {
      const r = (a * Math.PI) / 180;
      const r0 = a === 0 ? R * 0.88 : R * 0.93;
      g.beginPath();
      g.moveTo(x + Math.sin(r) * r0, y - Math.cos(r) * r0);
      g.lineTo(x + Math.sin(r) * R, y - Math.cos(r) * R);
      g.stroke();
    }
    text(g, gd.ru, x, y + R * 1.32, 12, LABEL, true);
    return;
  }
  gd.scales.forEach((s) => paintScale(g, x, y, R, s));
  if (gd.text) text(g, gd.text, x, y + R * 0.42, Math.max(11, R * 0.17), '#d8d8d0');
  text(g, gd.ru, x, y + R * 1.3, 11, LABEL, true, R * 2.6);
}

function paintScale(g: CanvasRenderingContext2D, cx: number, cy: number, R: number, s: ScaleDef): void {
  const r = R * (s.radius ?? 0.92);
  const ox = cx + (s.pivot ? s.pivot[0] * R : 0);
  const oy = cy - (s.pivot ? s.pivot[1] * R : 0);
  const pt = (a: number, rr: number): [number, number] => {
    const t = (a * Math.PI) / 180;
    return [ox + Math.sin(t) * rr, oy - Math.cos(t) * rr];
  };
  const lo = s.from ?? s.map[0][0];
  const hi = s.map[s.map.length - 1][0];
  for (const [a, b, col] of s.bands ?? []) {
    g.strokeStyle = BAND[col] ?? col;
    g.lineWidth = r * 0.09;
    g.beginPath();
    const a0 = scaleAngle(s.map, a);
    const a1 = scaleAngle(s.map, b);
    for (let k = 0; k <= 24; k++) {
      const [px2, py2] = pt(a0 + ((a1 - a0) * k) / 24, r * 0.95);
      if (k === 0) g.moveTo(px2, py2);
      else g.lineTo(px2, py2);
    }
    g.stroke();
  }
  const ticks = s.ticks ?? [];
  if (!s.ticks && s.minor > 0) for (let v = lo; v <= hi + 1e-9; v += s.minor) ticks.push(+v.toFixed(6));
  g.strokeStyle = '#ececE4';
  const full = Math.abs(scaleAngle(s.map, hi) - scaleAngle(s.map, lo)) >= 359;
  for (const v of ticks) {
    if (full && s.skipLast && Math.abs(v - hi) < 1e-9) continue;
    const major = s.ticks ? true : Math.abs(v / s.major - Math.round(v / s.major)) < 1e-6;
    const a = scaleAngle(s.map, v);
    const [x0, y0] = pt(a, r * (major ? 0.82 : 0.9));
    const [x1, y1] = pt(a, r);
    g.lineWidth = major ? Math.max(2, r * 0.035) : Math.max(1, r * 0.018);
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(x1, y1);
    g.stroke();
  }
  const labels = s.labels ?? [];
  if (!s.labels && s.label > 0) for (let v = lo; v <= hi + 1e-9; v += s.label) labels.push(+v.toFixed(6));
  const size = Math.max(11, r * (s.radius && s.radius < 0.7 ? 0.3 : 0.2));
  for (const v of labels) {
    if (full && s.skipLast && Math.abs(v - hi) < 1e-9) continue;
    if (s.skipZeroLabel && v === 0) continue;
    const a = scaleAngle(s.map, v);
    const [tx, ty] = pt(a, r * 0.64);
    const n = v / s.labelDiv;
    text(g, String(Math.abs(n) < 1e-9 ? 0 : +n.toFixed(1)), tx, ty, size, '#f0f0e8', true);
  }
  for (const [v, col] of s.marks ?? []) {
    const a = scaleAngle(s.map, v);
    const [x0, y0] = pt(a, r * 0.74);
    const [x1, y1] = pt(a, r * 1.02);
    g.strokeStyle = BAND[col] ?? col;
    g.lineWidth = Math.max(3, r * 0.05);
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(x1, y1);
    g.stroke();
  }
}

/** HSI compass card: 5° ticks, numbers every 30° (in tens of degrees). */
function paintCard(g: CanvasRenderingContext2D, x0: number, y0: number, s: number): void {
  const cx = x0 + s / 2;
  const cy = y0 + s / 2;
  const R = s / 2 - 2;
  g.fillStyle = '#141617';
  g.beginPath();
  g.arc(cx, cy, R, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#eeeee6';
  for (let d = 0; d < 360; d += 5) {
    const t = (d * Math.PI) / 180;
    const major = d % 10 === 0;
    g.lineWidth = major ? 2.5 : 1.2;
    g.beginPath();
    g.moveTo(cx + Math.sin(t) * R * (major ? 0.82 : 0.88), cy - Math.cos(t) * R * (major ? 0.82 : 0.88));
    g.lineTo(cx + Math.sin(t) * R * 0.97, cy - Math.cos(t) * R * 0.97);
    g.stroke();
    if (d % 30 === 0) {
      g.save();
      g.translate(cx + Math.sin(t) * R * 0.66, cy - Math.cos(t) * R * 0.66);
      g.rotate(t);
      text(g, String(d / 10), 0, 0, 22, '#f2f2ea', true);
      g.restore();
    }
  }
  // Aircraft symbol in the middle (fixed relative to the card mesh is wrong, so it sits under a fixed needle; this is the card's centre hub).
  g.fillStyle = '#2a2d2e';
  g.beginPath();
  g.arc(cx, cy, R * 0.12, 0, Math.PI * 2);
  g.fill();
}
