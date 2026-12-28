// Plays the mix from mix.ts with Web Audio. Create once; call unlock() from the first click or key press.
import { LOOPS, mixFor, type Group, type LoopId, type Shot, type SoundState } from './mix';
import type { ClickKind } from '../data/cockpit';

type Meta = Record<string, { loop?: [number, number] }>;
interface Voice { src: AudioBufferSourceNode; lp: BiquadFilterNode; gain: GainNode; pan: StereoPannerNode }
export const SHOTS = ['light-off', 'ab-light', 'chute', 'touchdown', 'gear-unlock', 'gear-lock', 'canopy-lock', 'air-release', 'contactor', 'crash'];
/** Engines and cockpit under radio speech, about −6 dB. ESTIMATED: set by measurement, see docs/PLAN.md (M5). */
export const BEHIND_SPEECH = 0.5;
export const CLICKS: ClickKind[] = ['toggle', 'button', 'knob', 'guard', 'lever'];

export class AircraftAudio {
  /** Radio speech goes to buses.voice, voice warnings to buses.warnings (src/radio/RadioPlayer.ts). */
  readonly buses: Record<Group, GainNode>;
  /** What comes last: weather joins here, beside the aircraft's own sounds. */
  readonly output: AudioNode;
  private readonly master: GainNode;
  private readonly outside = {} as Record<Group, { gain: GainNode; lp: BiquadFilterNode }>;
  private readonly buffers = new Map<string, { buf: AudioBuffer; start: number }>();
  private readonly voices = new Map<LoopId, Voice>();
  private last = new Map<ClickKind, number>();
  /** Set volumes of the buses, and how far engines and cockpit step back while somebody speaks. */
  private readonly levels = { engines: 1, cockpit: 1, warnings: 1, voice: 1 };
  private behind = 1;
  private volume = 1; private paused = false; private ready = false; private running = false;
  /** One-off sounds that are still playing. */
  private readonly shots = new Set<{ src: AudioBufferSourceNode; end: () => void }>();

  constructor(readonly ctx: BaseAudioContext, private readonly meta: Meta) {
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -9; limiter.knee.value = 6; limiter.ratio.value = 12; limiter.attack.value = 0.004; limiter.release.value = 0.18;
    this.master = ctx.createGain(); this.master.connect(limiter); limiter.connect(ctx.destination); this.output = limiter;
    const bus = (v: number) => { const g = ctx.createGain(); g.gain.value = v; g.connect(this.master); return g; };
    this.buses = { engines: bus(1), cockpit: bus(1), warnings: bus(1), voice: bus(1) };
    for (const g of ['engines', 'cockpit'] as const) {                 // canopy filter, one per group so volume settings stay separate
      const gain = ctx.createGain(), lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.5;
      gain.gain.value = 0; gain.connect(lp); lp.connect(this.buses[g]); this.outside[g] = { gain, lp };
    }
  }

  /** fetchFile returns the MP3 bytes for a sound name. Failure of one file only silences that sound. */
  async load(fetchFile: (name: string) => Promise<ArrayBuffer>, onFile: () => void = () => {}): Promise<void> {
    await Promise.all(Object.keys(this.meta).map(async (name) => {
      try {
        const buf = await this.ctx.decodeAudioData(await fetchFile(name));
        let start = 0;
        if (!this.meta[name].loop) {                                   // skip the encoder's leading silence, so clicks are immediate
          const d = buf.getChannelData(0); let i = 0; while (i < d.length && Math.abs(d[i]) < 0.004) i++;
          start = Math.max(0, i - 20) / buf.sampleRate;
        }
        this.buffers.set(name, { buf, start });
      } catch (e) { console.warn(`Sound ${name} not loaded`, e); }
      onFile();
    }));
    this.ready = true;
    if (this.running) this.startLoops();
  }

  /** Sources that are playing now, loops and one-off sounds. */
  get playing(): number { return this.voices.size + this.shots.size; }
  /** A flight begins: starts the loops, silent until the next update. If the sounds are still loading, they start when they are there. */
  start(): void { if (this.running) return; this.running = true; if (this.ready) this.startLoops(); }
  /** The flight is over: stops everything that plays and takes it out of the audio graph. */
  stop(): void {
    this.running = false;
    for (const s of [...this.shots]) { s.src.stop(); s.end(); }
    for (const v of this.voices.values()) { v.src.stop(); for (const n of [v.src, v.lp, v.gain, v.pan]) n.disconnect(); }
    this.voices.clear();
  }

  private startLoops(): void {
    for (const id of Object.keys(LOOPS) as LoopId[]) {
      const def = LOOPS[id], b = this.buffers.get(def.file), loop = this.meta[def.file]?.loop; if (!b || !loop) continue;
      const src = this.ctx.createBufferSource(), lp = this.ctx.createBiquadFilter(), gain = this.ctx.createGain(), pan = this.ctx.createStereoPanner();
      src.buffer = b.buf; src.loop = true; [src.loopStart, src.loopEnd] = loop; lp.type = 'lowpass'; lp.Q.value = 0.4; gain.gain.value = 0; pan.pan.value = def.pan;
      src.connect(lp); lp.connect(gain); gain.connect(pan); pan.connect(def.side === 'out' ? this.outside[def.group].gain : this.buses[def.group]);
      // Left and right share a file: starting half a loop apart keeps them from sounding like one engine.
      src.start(0, loop[0] + (id.endsWith('R') ? 0.5 : 0) * (loop[1] - loop[0]));
      this.voices.set(id, { src, lp, gain, pan });
    }
  }
  /** Browsers keep audio suspended until a user gesture. Safe to call often. */
  unlock(): void { if (this.ctx instanceof AudioContext && this.ctx.state === 'suspended') void this.ctx.resume(); }

  /** Once per rendered frame, with the interpolated state. at: context time, only for offline rendering. */
  update(s: SoundState, at = this.ctx.currentTime): void {
    if (!this.ready) return;
    const m = mixFor(s), top = this.ctx.sampleRate / 2.1;
    const to = (p: AudioParam, v: number, tau: number) => p.setTargetAtTime(v, at, tau);
    for (const [id, v] of this.voices) { const l = m.loops[id]; to(v.gain.gain, l.gain, 0.05); to(v.src.playbackRate, l.rate, 0.04); to(v.lp.frequency, Math.min(l.cut, top), 0.05); }
    for (const g of ['engines', 'cockpit'] as const) { to(this.outside[g].gain.gain, m.outGain, 0.04); to(this.outside[g].lp.frequency, Math.min(m.outCut, top), 0.04); }
    to(this.master.gain, this.paused ? 0 : this.volume * 0.9, 0.03);
  }
  shot(s: Shot, at = this.ctx.currentTime): void { this.play(s.id, this.buses.cockpit, s.gain, s.rate, s.pan, at); }
  /** Cockpit control moved. pan -1..1 from where it sits in the view; back = switched off or turned down (slightly lower). */
  click(kind: ClickKind, pan = 0, back = false, at = this.ctx.currentTime): void {
    let v = 1 + Math.floor(Math.random() * 3); if (v === this.last.get(kind)) v = (v % 3) + 1; this.last.set(kind, v);
    this.play(`${kind}-${v}`, this.buses.cockpit, 0.9 + Math.random() * 0.2, (back ? 0.92 : 1) * (0.98 + Math.random() * 0.04), pan * 0.6, at);
  }
  private play(name: string, bus: AudioNode, gain: number, rate: number, pan: number, at: number): void {
    const b = this.buffers.get(name); if (!b || !this.running || this.paused) return;
    const src = this.ctx.createBufferSource(), g = this.ctx.createGain(), p = this.ctx.createStereoPanner();
    src.buffer = b.buf; src.playbackRate.value = rate; g.gain.value = gain; p.pan.value = pan;
    src.connect(g); g.connect(p); p.connect(bus); src.start(at, b.start);
    const shot = { src, end: () => { for (const n of [src, g, p]) n.disconnect(); this.shots.delete(shot); } };
    this.shots.add(shot); src.onended = shot.end;
  }
  setVolume(which: Group | 'master', v: number): void { if (which === 'master') { this.volume = v; return; } this.levels[which] = v; this.level(which, 0.02); }
  /** Radio speech or a voice warning begins or ends: engines and cockpit make room for it. */
  speech(on: boolean): void { this.behind = on ? BEHIND_SPEECH : 1; for (const g of ['engines', 'cockpit'] as const) this.level(g, on ? 0.05 : 0.15); }
  private level(g: Group, tau: number): void { this.buses[g].gain.setTargetAtTime(this.levels[g] * (g === 'engines' || g === 'cockpit' ? this.behind : 1), this.ctx.currentTime, tau); }
  setPaused(p: boolean): void { this.paused = p; this.master.gain.setTargetAtTime(p ? 0 : this.volume * 0.9, this.ctx.currentTime, 0.03); }
}
