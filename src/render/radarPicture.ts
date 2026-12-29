import type { RadarPicture } from '../weapons/WeaponSystem';

const FONT = '"DejaVu Sans Mono", ui-monospace, monospace';
/** A size the picture can be laid out for, and that of its letters. */
export interface RadarBox { w: number; h: number; font: number }
export const SCREEN_BOX: RadarBox = { w: 200, h: 150, font: 13 };
/** Lower and with larger letters: it has only the lower part of the glass. */
export const HUD_BOX: RadarBox = { w: 236, h: 118, font: 16 };

const km = (v: number): string => (v < 10 ? v.toFixed(1) : String(Math.round(v)));

/** One word for what the radar does. */
export function radarWord(p: RadarPicture): string {
  switch (p.state) {
    case 'warmup': return `ПРОГРЕВ ${p.warmUp}`;
    case 'standby': return 'ЭКВ';
    case 'locking': return 'ЗАХВАТ';
    case 'lock': return 'АТАКА';
    default: return p.waiting ? 'ЗАХВАТ ?' : 'ОБЗОР';
  }
}

/**
 * The radar picture, the same for the HUD and the repeater screen, in `box` with its top left corner at the
 * origin of `g`. Range upwards, direction across. The caller sets the colours: `bright` for what matters, `dim` for scales.
 */
export function drawRadarPicture(g: CanvasRenderingContext2D, p: RadarPicture, box: RadarBox, bright: string, dim: string): void {
  const { w, h, font } = box, TOP = font * 1.5, BOTTOM = h - font * 1.4, high = BOTTOM - TOP, y = (d: number): number => BOTTOM - (Math.min(d, p.scale) / p.scale) * high;
  g.lineWidth = 1.5;
  g.textBaseline = 'middle';
  g.font = `${font}px ${FONT}`;
  g.fillStyle = bright;
  g.textAlign = 'left';
  g.fillText(radarWord(p), 0, 8);
  g.textAlign = 'right';
  g.fillText(p.armed ? `Р-27Р ${p.missiles} П${p.rounds}` : 'ОРУЖ ОТКЛ', w, 8);
  if (p.state === 'warmup' || p.state === 'standby') return;

  // Range scale at the left, scan zone over the whole width.
  g.strokeStyle = g.fillStyle = dim;
  g.beginPath();
  g.moveTo(30, TOP); g.lineTo(30, BOTTOM); g.lineTo(w - 6, BOTTOM);
  for (let i = 0; i <= 4; i++) { const at = BOTTOM - (high * i) / 4; g.moveTo(24, at); g.lineTo(30, at); }
  g.stroke();
  g.fillText(String(p.scale), 21, TOP + 1);
  g.fillText(String(p.scale / 2), 21, TOP + high / 2);
  const cx = (30 + w - 6) / 2, half = (w - 36) / 2, x = (az: number): number => cx + Math.max(-1, Math.min(1, az / p.zone.side)) * half;
  g.beginPath();
  for (const s of [-1, 0, 1]) { g.moveTo(cx + s * half, BOTTOM - 4); g.lineTo(cx + s * half, BOTTOM + 4); }
  g.stroke();

  if (p.launchZone) {
    const [near, far] = p.launchZone;
    g.fillStyle = dim;
    g.fillRect(31, y(far), 7, y(near) - y(far));
  }
  const m = p.mark;
  if (m) {
    g.strokeStyle = g.fillStyle = bright;
    g.lineWidth = 2;
    const px = x(m.azimuth), py = y(m.distance);
    g.beginPath();
    if (p.state === 'search') { g.moveTo(px - 9, py); g.lineTo(px + 9, py); g.moveTo(px, py - 5); g.lineTo(px, py + 5); }
    else {
      g.rect(px - 7, py - 7, 14, 14);
      g.moveTo(41, py); g.lineTo(50, py - 5); g.moveTo(41, py); g.lineTo(50, py + 5); // caret at the launch zone
    }
    g.stroke();
    g.lineWidth = 1.5;
    g.textAlign = 'left';
    g.fillText(`${km(m.distance)} km`, 32, BOTTOM + font);
    g.textAlign = 'right';
    g.fillText(`${m.closing >= 0 ? '+' : '−'}${Math.abs(Math.round(m.closing / 10) * 10)} km/h`, w, BOTTOM + font);
  }
  g.textAlign = 'center';
  g.fillStyle = bright;
  g.font = `bold ${font * 1.5}px ${FONT}`;
  if (p.permitted) g.fillText('ПР', w * 0.82, TOP + font);
  if (p.impact !== null) g.fillText(`${Math.ceil(p.impact)} s`, w * 0.82, TOP + font * 2.6);
  if (p.refused) {
    g.font = `${font}px ${FONT}`;
    g.fillText({ empty: 'ПУСТО', near: 'БЛИЗКО', far: 'ДАЛЕКО' }[p.refused], w * 0.82, TOP + font);
  }
}
