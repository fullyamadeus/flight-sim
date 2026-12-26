import type { BenchmarkResult } from '../bench/BenchmarkRecorder';

/** Goal in fps on Low. Triangles and draw calls come from the preset. */
const FPS_GOAL = 30;

export interface FrameSample {
  frameMs: number;
  drawCalls: number;
  triangles: number;
}

export interface ExtraInfo {
  chunks: number;
  chunksCached: number;
  geometries: number;
  textures: number;
  altitude: number;
  speed: number;
  simTime: number;
  benchDuration: number;
  benchDone: boolean;
  view: string;
}

/**
 * DOM overlay (not drawn with WebGL, so it never shows up in the counters).
 * Text refreshes every 250 ms; fps is averaged over that window; draw calls
 * and triangles show the last frame and the window's peak.
 */
export class StatsOverlay {
  private readonly el: HTMLDivElement;
  private readonly report: HTMLDivElement;
  private windowStart = performance.now();
  private frames = 0;
  private peakCalls = 0;
  private peakTris = 0;
  private worstMs = 0;

  constructor(parent: HTMLElement, private readonly gpu: string, private readonly budget: { triangles: number; drawCalls: number }) {
    this.el = document.createElement('div');
    this.el.id = 'stats';
    this.report = document.createElement('div');
    this.report.id = 'report';
    this.report.hidden = true;
    parent.append(this.el, this.report);
  }

  update(s: FrameSample, x: ExtraInfo): void {
    this.frames++;
    this.peakCalls = Math.max(this.peakCalls, s.drawCalls);
    this.peakTris = Math.max(this.peakTris, s.triangles);
    this.worstMs = Math.max(this.worstMs, s.frameMs);
    const now = performance.now();
    const span = now - this.windowStart;
    if (span < 250) return;

    const fps = (this.frames * 1000) / span;
    const row = (label: string, value: string, bad = false): string =>
      `<div class="row${bad ? ' bad' : ''}"><span>${label}</span><b>${value}</b></div>`;
    const bench = x.benchDone ? 'done — R to rerun' : `${Math.min(x.simTime, x.benchDuration).toFixed(0)} / ${x.benchDuration} s`;
    this.el.innerHTML =
      row('FPS', fps.toFixed(1), fps < FPS_GOAL) +
      row('Frame', `${(span / this.frames).toFixed(1)} ms (max ${this.worstMs.toFixed(1)})`) +
      row('Draw calls', `${s.drawCalls} (peak ${this.peakCalls}) / ${this.budget.drawCalls}`, this.peakCalls >= this.budget.drawCalls) +
      row('Triangles', `${fmtK(s.triangles)} (peak ${fmtK(this.peakTris)}) / ${fmtK(this.budget.triangles)}`, this.peakTris >= this.budget.triangles) +
      row('Terrain chunks', `${x.chunks} shown, ${x.chunksCached} cached`) +
      row('Geometries', `${x.geometries}, textures ${x.textures}`) +
      row('Alt / speed', `${x.altitude.toFixed(0)} m / ${x.speed.toFixed(0)} m/s`) +
      row('Benchmark', bench) +
      `<div class="hint">${x.view} view · C view · R restart · H hide · Esc exit</div>` +
      `<div class="gpu">${escapeHtml(this.gpu)}</div>`;

    this.windowStart = now;
    this.frames = 0;
    this.peakCalls = 0;
    this.peakTris = 0;
    this.worstMs = 0;
  }

  showReport(r: BenchmarkResult): void {
    const pass = r.avgFps >= FPS_GOAL && r.peakDrawCalls < this.budget.drawCalls && r.peakTriangles < this.budget.triangles;
    const line = (k: string, v: string, ok?: boolean): string =>
      `<tr${ok === false ? ' class="bad"' : ''}><td>${k}</td><td>${v}</td></tr>`;
    this.report.innerHTML =
      `<h2>Benchmark ${pass ? 'PASS' : 'FAIL'}</h2><table>` +
      line('Average fps', r.avgFps.toFixed(1), r.avgFps >= FPS_GOAL) +
      line('1 % low fps', r.low1Fps.toFixed(1)) +
      line('Median frame', `${r.medianFrameMs.toFixed(2)} ms`) +
      line('Worst frame', `${r.worstFrameMs.toFixed(1)} ms`) +
      line('Draw calls avg / peak', `${r.avgDrawCalls.toFixed(0)} / ${r.peakDrawCalls}`, r.peakDrawCalls < this.budget.drawCalls) +
      line('Triangles avg / peak', `${fmtK(r.avgTriangles)} / ${fmtK(r.peakTriangles)}`, r.peakTriangles < this.budget.triangles) +
      line('Frames measured', `${r.frames} in ${r.seconds.toFixed(1)} s`) +
      `</table><p>${escapeHtml(this.gpu)}</p><p class="hint">Note: browsers cap at the display refresh rate (often 60 fps). Result also in the console and in window.benchResult.</p>`;
    this.report.hidden = false;
  }

  hideReport(): void {
    this.report.hidden = true;
  }

  toggle(): void {
    this.el.hidden = !this.el.hidden;
  }
}

function fmtK(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : n.toFixed(0);
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
}
