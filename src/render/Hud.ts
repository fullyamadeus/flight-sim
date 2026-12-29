import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
import type { RadarPicture } from '../weapons/WeaponSystem';
import { HUD_BOX, drawRadarPicture } from './radarPicture';

/** Everything the temporary HUD shows. Metric, as in Soviet service. */
export interface HudData {
  ias: number; // m/s
  mach: number;
  altitude: number; // m above the airfield (QFE)
  radarAltitude: number | null; // m above ground, below 1500 m
  verticalSpeed: number; // m/s
  heading: number; // deg 0..360
  pitch: number; // deg
  bank: number; // deg, right positive
  aoa: number; // deg
  g: number;
  rpm: [number, number]; // %
  afterburner: [boolean, boolean];
  throttle: string; // lever text
  gear: string;
  flaps: string;
  airbrake: number; // 0..1
  chute: string;
  brake: boolean;
  trim: number; // stabilator degrees, + = nose up
  fuel: number; // kg
  stick: { pitch: number; roll: number; yaw: number };
  mouseStick: boolean;
  /** Orders of the command post (M6.2): heading, height (as `altitude`), speed in km/h, distance to the target in km. */
  cues: { heading: number; turn: -1 | 0 | 1; altitude: number; ias: number; distance: number } | null;
  /** Radar and missiles (M6.3b); null without weapons or power. */
  radar: RadarPicture | null;
  /** Direction of the locked target in world frame, for the frame around it. */
  target: Vector3;
  warnings: string[];
  message: string | null;
  /** Velocity vector in world frame, for the flight path marker. */
  velocity: Vector3;
  /** Direction of the aircraft's nose (body −z) in world frame, for the boresight cross. */
  nose: Vector3;
}

/** How the HUD is drawn this frame. */
export interface HudOptions {
  /** Pitch ladder, horizon, boresight and flight path marker (cockpit view). */
  conformal: boolean;
  /** HUD symbology shown at all (needs avionics power in the cockpit). */
  symbology: boolean;
  /** Screen polygon of the combiner glass: the symbology is clipped to it. Null = whole screen. */
  clip: { x: number; y: number }[] | null;
  /** Status and controls overlay (I key, and always in chase view). */
  info: boolean;
  perf: string;
}

const COL = 'rgba(150, 235, 160, 0.92)';
const COL_DIM = 'rgba(150, 235, 160, 0.55)';
/** More, less, or right. */
const mark = (d: number, near: number): string => (d > near ? '▲' : d < -near ? '▼' : '=');
/** The radar is on the air: its picture takes the lower part of the glass. */
const scanning = (r: RadarPicture | null): boolean => r !== null && r.state !== 'warmup' && r.state !== 'standby';
const WARN = 'rgba(255, 120, 95, 0.95)';

/**
 * Temporary HUD for M2, drawn on a 2D canvas over the 3D view at the same
 * resolution. Everything here is laid out on 720 lines; a larger picture gets
 * the same layout, drawn sharper. In cockpit view the pitch ladder, horizon and flight
 * path marker are conformal; in chase view only the data blocks are shown.
 * Replaced by the real HUD symbology in M6.
 */
export class Hud {
  readonly canvas: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D;
  private readonly p = new Vector3();
  private readonly d = new Vector3();
  private readonly r = new Vector3();
  visible = true;
  /** Strength of the symbols, 1 = by day. Messages and the overlay stay as they are. */
  level = 1;
  /** Layout size: 720 lines, as wide as the picture's shape needs. */
  width = 0;
  height = 720;

  constructor(parent: HTMLElement, pixelWidth: number, pixelHeight: number) {
    this.canvas = document.createElement('canvas');
    this.canvas.id = 'hud';
    parent.append(this.canvas);
    this.g = this.canvas.getContext('2d')!;
    this.resize(pixelWidth, pixelHeight);
  }

  /** Size of the 3D picture, pixels. */
  resize(pixelWidth: number, pixelHeight: number): void {
    this.canvas.width = pixelWidth;
    this.canvas.height = pixelHeight;
    const k = pixelHeight / this.height;
    this.width = pixelWidth / k;
    this.g.setTransform(k, 0, 0, k, 0, 0);
  }

  /** `camera` must have its world matrix updated (local floating-origin frame is fine). */
  draw(h: HudData, o: HudOptions, camera: PerspectiveCamera, camQuat: Quaternion): void {
    const g = this.g;
    const W = this.width;
    const H = this.height;
    g.clearRect(0, 0, W, H);
    if (!this.visible) return;
    g.lineWidth = 1.5;
    g.strokeStyle = COL;
    g.fillStyle = COL;
    g.font = '16px "DejaVu Sans Mono", ui-monospace, monospace';
    g.textBaseline = 'middle';

    // Symbology area: the combiner's bounding box, or the screen.
    let ax = 0;
    let ay = 0;
    let aw = W;
    let ah = H;
    if (o.clip) {
      const xs = o.clip.map((p) => p.x);
      const ys = o.clip.map((p) => p.y);
      ax = Math.min(...xs);
      ay = Math.min(...ys);
      aw = Math.max(...xs) - ax;
      ah = Math.max(...ys) - ay;
    }
    const visible = o.symbology && aw > 40 && ah > 40 && ax < W && ay < H && ax + aw > 0 && ay + ah > 0;
    if (visible) {
      g.save();
      g.globalAlpha = this.level;
      if (o.clip) {
        g.beginPath();
        o.clip.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
        g.closePath();
        g.clip();
      }
      if (o.conformal) this.drawConformal(h, camera, camQuat, ax, ay, aw, ah);
      // On the combiner, the text blocks are drawn at a reduced scale so they fit the glass.
      const small = o.clip !== null;
      if (small) {
        const k = Math.max(0.45, Math.min(1, aw / 520));
        g.translate(ax + aw / 2, ay + ah / 2);
        g.scale(k, k);
        aw /= k;
        ah /= k;
        ax = -aw / 2;
        ay = -ah / 2;
      }
      // Speed (left) and altitude (right) boxes.
      const cy = ay + ah * (small ? 0.5 : 0.42);
      const lx = ax + aw * (small ? 0.3 : 0.27);
      const rx = ax + aw * (small ? 0.7 : 0.73);
      g.textAlign = 'right';
      this.box(lx, cy, 'V', `${Math.round(h.ias * 3.6)}`, 'km/h');
      g.fillText(`M ${h.mach.toFixed(2)}`, lx, cy + 28);
      g.fillText(`α ${h.aoa.toFixed(1)}°`, lx, cy + 50);
      if (!small || !scanning(h.radar)) g.fillText(`n ${h.g.toFixed(1)}`, lx, cy + 72); // its place goes to the radar picture
      g.textAlign = 'left';
      this.box(rx, cy, 'H', `${Math.round(h.altitude)}`, 'm');
      g.fillText(`Vy ${h.verticalSpeed >= 0 ? '+' : ''}${h.verticalSpeed.toFixed(1)} m/s`, rx, cy + 28);
      if (h.radarAltitude !== null) g.fillText(`RV ${Math.round(h.radarAltitude)} m`, rx, cy + 50);
      // Heading at the top.
      g.textAlign = 'center';
      g.fillText(`${String(Math.round(h.heading) % 360).padStart(3, '0')}°`, ax + aw / 2, ay + 26);
      this.headingTape(h.heading, ax + aw / 2, ay, Math.min(400, aw * 0.6));
      if (h.cues) this.drawCues(h, h.cues, ax + aw / 2, ay, Math.min(400, aw * 0.6), lx, rx, cy);
      if (h.radar) {
        g.save();
        // In the lower part of the glass; outside at the right, clear of the aircraft.
        if (small) g.translate(ax + aw / 2 - HUD_BOX.w / 2, cy + (scanning(h.radar) ? 63 : 104)); // one line, while it is silent
        else g.translate(rx - 6, cy + 74);
        drawRadarPicture(g, h.radar, HUD_BOX, COL, COL_DIM);
        g.restore();
      }
      g.restore();
    }
    if (!o.info) {
      this.messages(h, o.perf, false);
      return;
    }
    g.strokeStyle = COL;
    g.fillStyle = COL;

    // Status block, lower left.
    g.textAlign = 'left';
    g.font = '14px "DejaVu Sans Mono", ui-monospace, monospace';
    const lines = [
      `RPM ${h.rpm[0].toFixed(0)} / ${h.rpm[1].toFixed(0)} %  ${h.throttle}`,
      `GEAR ${h.gear}   FLAPS ${h.flaps}`,
      `AIRBRAKE ${h.airbrake > 0.98 ? 'OUT' : h.airbrake > 0.02 ? 'MOVING' : 'IN'}   CHUTE ${h.chute}`,
      `TRIM ${h.trim >= 0 ? '+' : ''}${h.trim.toFixed(1)}°   BRAKES ${h.brake ? 'ON' : 'off'}`,
      `FUEL ${Math.round(h.fuel)} kg`,
    ];
    lines.forEach((l, i) => g.fillText(l, 24, H - 118 + i * 20));

    // Controls indicator, lower right: stick cross and pedal bar.
    const sx = W - 80;
    const sy = H - 80;
    g.strokeStyle = COL_DIM;
    g.strokeRect(sx - 40, sy - 40, 80, 80);
    g.beginPath();
    g.moveTo(sx - 40, sy);
    g.lineTo(sx + 40, sy);
    g.moveTo(sx, sy - 40);
    g.lineTo(sx, sy + 40);
    g.stroke();
    g.fillStyle = COL;
    g.fillRect(sx + h.stick.roll * 40 - 4, sy + h.stick.pitch * 40 - 4, 8, 8); // back = down on the box
    g.fillRect(sx + h.stick.yaw * 40 - 2, sy + 48, 4, 8);
    g.font = '12px "DejaVu Sans Mono", ui-monospace, monospace';
    g.textAlign = 'center';
    g.fillStyle = COL_DIM;
    g.fillText(h.mouseStick ? 'MOUSE STICK' : 'STICK', sx, sy - 52);

    this.messages(h, o.perf, true);
  }

  private messages(h: HudData, perfLine: string, warnings: boolean): void {
    const g = this.g;
    const W = this.width;
    const H = this.height;
    g.textAlign = 'center';
    g.font = '18px "DejaVu Sans Mono", ui-monospace, monospace';
    g.fillStyle = WARN;
    if (warnings) h.warnings.forEach((w, i) => g.fillText(w, W / 2, H * 0.66 + i * 24));
    if (h.message) {
      g.font = '22px "DejaVu Sans Mono", ui-monospace, monospace';
      g.fillText(h.message, W / 2, H * 0.3);
    }

    g.font = '11px "DejaVu Sans Mono", ui-monospace, monospace';
    g.fillStyle = 'rgba(200, 205, 208, 0.6)';
    g.textAlign = 'right';
    g.fillText(perfLine, W - 10, 12);
  }

  private box(x: number, y: number, label: string, value: string, unit: string): void {
    const g = this.g;
    const left = g.textAlign === 'right';
    const w = 92;
    const x0 = left ? x - w : x - 6;
    g.strokeRect(x0, y - 14, w + 6, 28);
    g.font = '20px "DejaVu Sans Mono", ui-monospace, monospace';
    g.fillText(value, left ? x - 4 : x + w - (value.length > 4 ? 60 : 46), y); // above 10,000 m there is one more digit
    g.font = '12px "DejaVu Sans Mono", ui-monospace, monospace';
    g.fillStyle = COL_DIM;
    g.fillText(`${label} ${unit}`, left ? x - 4 : x + w - 46, y - 24);
    g.fillStyle = COL;
    g.font = '16px "DejaVu Sans Mono", ui-monospace, monospace';
  }

  /** The guidance link: a caret on the heading tape with the heading ordered, speed and height ordered above their boxes, distance to the target. */
  private drawCues(h: HudData, c: NonNullable<HudData['cues']>, cx: number, top: number, width: number, lx: number, rx: number, cy: number): void {
    const { g } = this, off = ((((c.heading - h.heading + 180) % 360) + 360) % 360) - 180, half = 20;
    // Beyond the end of the tape the caret waits at that end and points the way round.
    const side = c.turn || Math.sign(off), beyond = Math.abs(off) > half, x = cx + (beyond ? side * half : off) * (width / (2 * half)), y = top + 44;
    g.strokeStyle = g.fillStyle = COL;
    g.lineWidth = 2;
    g.beginPath();
    if (beyond) for (const d of [0, 9]) { g.moveTo(x + side * (d - 6), y - 8); g.lineTo(x + side * (d + 2), y - 1); g.lineTo(x + side * (d - 6), y + 6); }
    else { g.moveTo(x - 8, y - 12); g.lineTo(x, y); g.lineTo(x + 8, y - 12); g.closePath(); }
    g.stroke();
    g.lineWidth = 1.5;
    g.textAlign = 'center';
    g.fillText(`${beyond ? (side > 0 ? '→' : '←') : '·'} ${String(c.heading).padStart(3, '0')}°`, cx, top + 86);
    const distance = `Д ${c.distance < 10 ? c.distance.toFixed(1) : Math.round(c.distance)} km`;
    if (!scanning(h.radar)) g.fillText(distance, cx, cy + 96);
    g.textAlign = 'right';
    g.fillText(`${mark(c.ias - h.ias * 3.6, 15)} ${c.ias}`, lx - 4, cy - 44);
    g.textAlign = 'left';
    g.fillText(`${c.altitude} ${mark(c.altitude - h.altitude, 40)}`, rx, cy - 44);
    if (scanning(h.radar)) g.fillText(distance, rx, cy + 50);
  }

  private headingTape(hdg: number, cx: number, top: number, width: number): void {
    const g = this.g;
    const span = 40; // degrees shown
    const px = width / span;
    g.strokeStyle = COL_DIM;
    g.beginPath();
    for (let d = Math.ceil((hdg - span / 2) / 5) * 5; d <= hdg + span / 2; d += 5) {
      const x = cx + (d - hdg) * px;
      const major = d % 10 === 0;
      g.moveTo(x, top + 44);
      g.lineTo(x, top + (major ? 54 : 49));
      if (major) {
        const n = (((d % 360) + 360) % 360) / 10;
        g.fillText(String(n).padStart(2, '0'), x, top + 64);
      }
    }
    g.stroke();
  }

  private project(dirWorld: Vector3, camera: PerspectiveCamera): { x: number; y: number; ok: boolean } {
    this.p.copy(camera.position).addScaledVector(dirWorld, 1000).project(camera);
    return { x: (this.p.x * 0.5 + 0.5) * this.width, y: (-this.p.y * 0.5 + 0.5) * this.height, ok: this.p.z < 1 && this.p.z > -1 };
  }

  /**
   * Corner brackets around something in the cockpit, on top of the last
   * `draw`: `box` in pixels (left, top, right, bottom).
   */
  brackets(box: readonly [number, number, number, number], color: string, alpha: number): void {
    const g = this.g;
    const [l, t, r, b] = box;
    const arm = Math.max(5, Math.min(14, Math.min(r - l, b - t) * 0.3));
    g.save();
    g.globalAlpha = alpha;
    g.beginPath();
    for (const [x, y, sx, sy] of [[l, t, 1, 1], [r, t, -1, 1], [r, b, -1, -1], [l, b, 1, -1]]) {
      g.moveTo(x + sx * arm, y);
      g.lineTo(x, y);
      g.lineTo(x, y + sy * arm);
    }
    // A dark edge keeps them readable on light parts.
    g.lineWidth = 4;
    g.strokeStyle = 'rgba(0, 0, 0, 0.6)';
    g.stroke();
    g.lineWidth = 2;
    g.strokeStyle = color;
    g.stroke();
    g.restore();
  }

  private drawConformal(h: HudData, camera: PerspectiveCamera, _q: Quaternion, ax: number, ay: number, aw: number, ah: number): void {
    const g = this.g;
    const hr = (h.heading * Math.PI) / 180;
    // Pitch ladder: lines every 5° near the horizon, every 10° beyond.
    g.save();
    g.beginPath();
    g.rect(ax + aw * 0.12, ay + ah * 0.12, aw * 0.76, ah * (scanning(h.radar) ? 0.53 : 0.8)); // the radar picture has the lower part
    g.clip();
    g.strokeStyle = COL;
    g.font = '13px "DejaVu Sans Mono", ui-monospace, monospace';
    g.textAlign = 'left';
    this.r.set(Math.cos(hr), 0, Math.sin(hr)); // right of heading, horizontal
    for (let e = -90; e <= 90; e += 5) {
      if (Math.abs(e) > 30 && e % 10 !== 0) continue;
      const er = (e * Math.PI) / 180;
      this.d.set(Math.sin(hr) * Math.cos(er), Math.sin(er), -Math.cos(hr) * Math.cos(er));
      const half = e === 0 ? 0.16 : 0.07; // rad-ish half width at unit distance
      const a = this.project(this.d.clone().addScaledVector(this.r, -half), camera);
      const b = this.project(this.d.clone().addScaledVector(this.r, half), camera);
      if (!a.ok || !b.ok) continue;
      g.setLineDash(e < 0 ? [8, 6] : []);
      g.beginPath();
      if (e === 0) {
        g.moveTo(a.x, a.y);
        g.lineTo(b.x, b.y);
      } else {
        // Gap in the middle, like a real ladder.
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        g.moveTo(a.x, a.y);
        g.lineTo(a.x + (mx - a.x) * 0.55, a.y + (my - a.y) * 0.55);
        g.moveTo(b.x, b.y);
        g.lineTo(b.x + (mx - b.x) * 0.55, b.y + (my - b.y) * 0.55);
        g.fillText(String(Math.abs(e)), b.x + 6, b.y);
      }
      g.stroke();
    }
    g.setLineDash([]);
    g.restore();

    // Boresight cross (aircraft datum): straight ahead along the body axis.
    const bs = this.project(this.d.copy(h.nose), camera);
    const W = bs.x * 2;
    const H = bs.y * 2;
    g.beginPath();
    g.moveTo(W / 2 - 14, H / 2);
    g.lineTo(W / 2 - 5, H / 2);
    g.moveTo(W / 2 + 5, H / 2);
    g.lineTo(W / 2 + 14, H / 2);
    g.moveTo(W / 2, H / 2 - 5);
    g.lineTo(W / 2, H / 2 - 12);
    g.stroke();

    // The locked target.
    if (h.radar?.launchZone) {
      const t = this.project(this.d.copy(h.target), camera);
      if (t.ok) {
        g.lineWidth = 2;
        g.strokeRect(t.x - 13, t.y - 13, 26, 26);
        g.lineWidth = 1.5;
      }
    }

    // Flight path marker.
    if (h.velocity.lengthSq() > 25) {
      const v = this.project(this.d.copy(h.velocity).normalize(), camera);
      if (v.ok) {
        g.beginPath();
        g.arc(v.x, v.y, 7, 0, Math.PI * 2);
        g.moveTo(v.x - 7, v.y);
        g.lineTo(v.x - 18, v.y);
        g.moveTo(v.x + 7, v.y);
        g.lineTo(v.x + 18, v.y);
        g.moveTo(v.x, v.y - 7);
        g.lineTo(v.x, v.y - 14);
        g.stroke();
      }
    }
  }
}
