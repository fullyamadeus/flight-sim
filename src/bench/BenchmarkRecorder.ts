/**
 * Collects per-frame timings and renderer counters during a benchmark run.
 * The first WARMUP seconds are excluded (shader compilation, first chunk builds).
 */
export const WARMUP = 2; // s

export interface BenchmarkResult {
  frames: number;
  seconds: number;
  avgFps: number;
  low1Fps: number;
  worstFrameMs: number;
  medianFrameMs: number;
  peakDrawCalls: number;
  peakTriangles: number;
  avgDrawCalls: number;
  avgTriangles: number;
}

export class BenchmarkRecorder {
  private frameMs: number[] = [];
  private calls = 0;
  private tris = 0;
  private peakCalls = 0;
  private peakTris = 0;
  private elapsed = 0;

  record(simTime: number, frameMs: number, drawCalls: number, triangles: number): void {
    if (simTime < WARMUP) return;
    this.frameMs.push(frameMs);
    this.elapsed += frameMs / 1000;
    this.calls += drawCalls;
    this.tris += triangles;
    this.peakCalls = Math.max(this.peakCalls, drawCalls);
    this.peakTris = Math.max(this.peakTris, triangles);
  }

  result(): BenchmarkResult {
    const n = this.frameMs.length;
    const sorted = [...this.frameMs].sort((a, b) => a - b);
    const pct = (p: number): number => (n ? sorted[Math.min(n - 1, Math.floor(p * n))] : 0);
    // "1 % low": average fps of the slowest 1 % of frames.
    const slow = sorted.slice(Math.floor(n * 0.99));
    const slowAvg = slow.length ? slow.reduce((a, b) => a + b, 0) / slow.length : 0;
    return {
      frames: n,
      seconds: this.elapsed,
      avgFps: this.elapsed > 0 ? n / this.elapsed : 0,
      low1Fps: slowAvg > 0 ? 1000 / slowAvg : 0,
      worstFrameMs: n ? sorted[n - 1] : 0,
      medianFrameMs: pct(0.5),
      peakDrawCalls: this.peakCalls,
      peakTriangles: this.peakTris,
      avgDrawCalls: n ? this.calls / n : 0,
      avgTriangles: n ? this.tris / n : 0,
    };
  }
}
