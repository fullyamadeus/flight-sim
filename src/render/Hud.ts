import { PerspectiveCamera, Quaternion, Vector3 } from 'three';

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
  warnings: string[];
  message: string | null;
  /** Velocity vector in world frame, for the flight path marker. */
  velocity: Vector3;
}

const COL = 'rgba(150, 235, 160, 0.92)';
const COL_DIM = 'rgba(150, 235, 160, 0.55)';
const WARN = 'rgba(255, 120, 95, 0.95)';

/**
 * Temporary HUD for M2, drawn on a 2D canvas over the 3D view at the same
 * 1280×720 resolution. In cockpit view the pitch ladder, horizon and flight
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

  constructor(parent: HTMLElement, readonly width: number, readonly height: number) {
    this.canvas = document.createElement('canvas');
    this.canvas.id = 'hud';
    this.canvas.width = width;
    this.canvas.height = height;
    parent.append(this.canvas);
    this.g = this.canvas.getContext('2d')!;
  }

  /** `camera` must have its world matrix updated (local floating-origin frame is fine). */
  draw(h: HudData, conformal: boolean, camera: PerspectiveCamera, camQuat: Quaternion, perfLine: string): void {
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

    if (conformal) this.drawConformal(h, camera, camQuat);

    // Speed (left) and altitude (right) boxes.
    const cy = H * 0.42;
    g.textAlign = 'right';
    this.box(W * 0.27, cy, 'V', `${Math.round(h.ias * 3.6)}`, 'km/h');
    g.fillText(`M ${h.mach.toFixed(2)}`, W * 0.27, cy + 28);
    g.fillText(`α ${h.aoa.toFixed(1)}°`, W * 0.27, cy + 50);
    g.fillText(`n ${h.g.toFixed(1)}`, W * 0.27, cy + 72);
    g.textAlign = 'left';
    this.box(W * 0.73, cy, 'H', `${Math.round(h.altitude)}`, 'm');
    g.fillText(`Vy ${h.verticalSpeed >= 0 ? '+' : ''}${h.verticalSpeed.toFixed(1)} m/s`, W * 0.73, cy + 28);
    if (h.radarAltitude !== null) g.fillText(`RV ${Math.round(h.radarAltitude)} m`, W * 0.73, cy + 50);

    // Heading at the top.
    g.textAlign = 'center';
    g.fillText(`${String(Math.round(h.heading) % 360).padStart(3, '0')}°`, W / 2, 26);
    this.headingTape(h.heading);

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

    // Warnings and messages.
    g.font = '18px "DejaVu Sans Mono", ui-monospace, monospace';
    g.fillStyle = WARN;
    h.warnings.forEach((w, i) => g.fillText(w, W / 2, H * 0.66 + i * 24));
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
    g.fillText(value, left ? x - 4 : x + w - 46, y);
    g.font = '12px "DejaVu Sans Mono", ui-monospace, monospace';
    g.fillStyle = COL_DIM;
    g.fillText(`${label} ${unit}`, left ? x - 4 : x + w - 46, y - 24);
    g.fillStyle = COL;
    g.font = '16px "DejaVu Sans Mono", ui-monospace, monospace';
  }

  private headingTape(hdg: number): void {
    const g = this.g;
    const W = this.width;
    const span = 40; // degrees shown
    const px = 400 / span;
    g.strokeStyle = COL_DIM;
    g.beginPath();
    for (let d = Math.ceil((hdg - span / 2) / 5) * 5; d <= hdg + span / 2; d += 5) {
      const x = W / 2 + (d - hdg) * px;
      const major = d % 10 === 0;
      g.moveTo(x, 44);
      g.lineTo(x, major ? 54 : 49);
      if (major) {
        const n = (((d % 360) + 360) % 360) / 10;
        g.fillText(String(n).padStart(2, '0'), x, 64);
      }
    }
    g.stroke();
  }

  private project(dirWorld: Vector3, camera: PerspectiveCamera): { x: number; y: number; ok: boolean } {
    this.p.copy(camera.position).addScaledVector(dirWorld, 1000).project(camera);
    return { x: (this.p.x * 0.5 + 0.5) * this.width, y: (-this.p.y * 0.5 + 0.5) * this.height, ok: this.p.z < 1 && this.p.z > -1 };
  }

  private drawConformal(h: HudData, camera: PerspectiveCamera, _q: Quaternion): void {
    const g = this.g;
    const W = this.width;
    const H = this.height;
    const hr = (h.heading * Math.PI) / 180;
    // Pitch ladder: lines every 5° near the horizon, every 10° beyond.
    g.save();
    g.beginPath();
    g.rect(W * 0.3, H * 0.08, W * 0.4, H * 0.72);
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

    // Boresight cross (aircraft datum) at screen centre.
    g.beginPath();
    g.moveTo(W / 2 - 14, H / 2);
    g.lineTo(W / 2 - 5, H / 2);
    g.moveTo(W / 2 + 5, H / 2);
    g.lineTo(W / 2 + 14, H / 2);
    g.moveTo(W / 2, H / 2 - 5);
    g.lineTo(W / 2, H / 2 - 12);
    g.stroke();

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
