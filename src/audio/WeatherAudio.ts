// Plays the weather: loops of rain and wind, single drops at random moments, and thunder. Beside AircraftAudio, on the same output.
import { WEATHER_LOOPS, thunderMix, weatherMix, type WeatherLoopId, type WeatherSoundState } from './weatherMix';

export type WeatherMeta = Record<string, { loop?: [number, number]; slot?: number; count?: number }>;
interface Voice { src: AudioBufferSourceNode; lp: BiquadFilterNode; gain: GainNode; pan: StereoPannerNode; phase: number }
/** Drops are given to the audio clock this far ahead, s, so that a slow frame leaves no gap. */
const AHEAD = 0.12;
/** At most so many drops sound at once. */
const MOST_DROPS = 36;
/** What is left of the weather while a warning sounds. */
const BEHIND = 0.12;

export class WeatherAudio {
  private readonly master: GainNode;
  /** Steps back while a warning sounds. */
  private readonly behind: GainNode;
  /** Where `behind` rests: lower while somebody speaks. */
  private rest = 1;
  /** The canopy: what is outside passes through it. */
  private readonly canopy: { gain: GainNode; lp: BiquadFilterNode };
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly voices = new Map<WeatherLoopId, Voice>();
  private readonly shots = new Set<{ src: AudioBufferSourceNode; end: () => void }>();
  /** When the drops that sound now will be over, on the audio clock. */
  private drops: number[] = [];
  private nextDrop = 0; private lastDrop = -1;
  private volume = 1; private total = 1; private paused = false; private ready = false; private running = false;
  /** Part of full loudness: less in the main menu. */
  level = 1;

  constructor(readonly ctx: BaseAudioContext, out: AudioNode, private readonly meta: WeatherMeta, private readonly random: () => number = Math.random) {
    this.master = ctx.createGain(); this.master.gain.value = 0; this.behind = ctx.createGain(); this.behind.gain.value = 1; this.master.connect(this.behind); this.behind.connect(out);
    const gain = ctx.createGain(), lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.5;
    gain.gain.value = 0; gain.connect(lp); lp.connect(this.master); this.canopy = { gain, lp };
  }

  async load(fetchFile: (name: string) => Promise<ArrayBuffer>, onFile: () => void = () => {}): Promise<void> {
    await Promise.all(Object.keys(this.meta).map(async (name) => {
      try { this.buffers.set(name, await this.ctx.decodeAudioData(await fetchFile(name))); } catch (e) { console.warn(`Sound ${name} not loaded`, e); }
      onFile();
    }));
    this.ready = true;
    if (this.running) this.startLoops();
  }

  get playing(): number { return this.voices.size + this.shots.size; }
  start(): void { if (this.running) return; this.running = true; this.nextDrop = 0; if (this.ready) this.startLoops(); }
  /** Stops everything and takes it out of the audio graph. */
  stop(): void {
    this.running = false;
    for (const s of [...this.shots]) { s.src.stop(); s.end(); }
    for (const v of this.voices.values()) { v.src.stop(); for (const n of [v.src, v.lp, v.gain, v.pan]) n.disconnect(); }
    this.voices.clear();
  }

  private startLoops(): void {
    for (const id of Object.keys(WEATHER_LOOPS) as WeatherLoopId[]) {
      const def = WEATHER_LOOPS[id], buf = this.buffers.get(def.file), loop = this.meta[def.file]?.loop; if (!buf || !loop) continue;
      const src = this.ctx.createBufferSource(), lp = this.ctx.createBiquadFilter(), gain = this.ctx.createGain(), pan = this.ctx.createStereoPanner();
      src.buffer = buf; src.loop = true; [src.loopStart, src.loopEnd] = loop; lp.type = 'lowpass'; lp.Q.value = 0.4; gain.gain.value = 0; pan.pan.value = def.pan;
      src.connect(lp); lp.connect(gain); gain.connect(pan); pan.connect(def.out ? this.canopy.gain : this.master);
      src.start(0, loop[0] + this.random() * (loop[1] - loop[0]));
      this.voices.set(id, { src, lp, gain, pan, phase: this.random() * 2 * Math.PI });
    }
  }

  /** Once per rendered frame. at: context time, only for offline rendering. */
  update(s: WeatherSoundState, at = this.ctx.currentTime): void {
    if (!this.ready || !this.running) return;
    const m = weatherMix(s), top = this.ctx.sampleRate / 2.1;
    const to = (p: AudioParam, v: number, tau: number): void => void p.setTargetAtTime(v, at, tau);
    for (const [id, v] of this.voices) {
      const l = m.loops[id], { sway } = WEATHER_LOOPS[id], w = sway ? Math.sin((2 * Math.PI * at) / sway + v.phase) : 0;
      to(v.gain.gain, l.gain * (1 + 0.28 * w), 0.09); to(v.src.playbackRate, l.rate * (1 + 0.02 * w), 0.15); to(v.lp.frequency, Math.min(l.cut, top), 0.09);
    }
    to(this.canopy.gain.gain, m.outGain, 0.05); to(this.canopy.lp.frequency, Math.min(m.outCut, top), 0.05);
    to(this.master.gain, this.gainNow(), 0.04);
    if (!this.paused) this.rainDrops(m.drops, at);
  }

  /** Each drop has its own moment, sound, pitch, loudness and place: that, not the loops, makes the ear believe it. */
  private rainDrops(d: { rate: number; gain: number; cut: number }, at: number): void {
    const { slot = 0.1, count = 0 } = this.meta['drops'] ?? {}, buf = this.buffers.get('drops');
    if (!buf || !count || d.rate < 0.05 || d.gain < 0.01) { this.nextDrop = 0; return; }
    this.drops = this.drops.filter((end) => end > at);
    if (this.nextDrop < at) this.nextDrop = at + this.random() / d.rate;
    for (; this.nextDrop < at + AHEAD; this.nextDrop += -Math.log(1 - this.random()) / d.rate) {
      if (this.drops.length >= MOST_DROPS) continue;
      let k = Math.floor(this.random() * count); if (k === this.lastDrop) k = (k + 1) % count; this.lastDrop = k;
      const near = this.random() ** 2.6;                               // many faint ones, few that fall right over the head
      const rate = 0.68 + 0.75 * this.random();
      this.drops.push(this.nextDrop + slot / rate);
      this.play(buf, this.nextDrop, { gain: d.gain * (0.13 + 0.87 * near), rate, cut: d.cut * (0.6 + 0.9 * this.random()), pan: this.random() * 1.8 - 0.9, from: k * slot, sec: slot });
    }
  }

  /** A warning sounds: the weather, above all thunder, makes room for it. */
  giveWay(at = this.ctx.currentTime): void {
    this.behind.gain.cancelScheduledValues(at); this.behind.gain.setTargetAtTime(BEHIND, at, 0.012); this.behind.gain.setTargetAtTime(this.rest, at + 0.45, 0.2);
  }

  /** Radio speech or a voice warning begins or ends. */
  speech(on: boolean, at = this.ctx.currentTime): void {
    this.rest = on ? 0.5 : 1;
    this.behind.gain.cancelScheduledValues(at); this.behind.gain.setTargetAtTime(this.rest, at, on ? 0.05 : 0.15);
  }

  /** Lightning at this distance is heard now. */
  thunder(distance: number, above: number, s: Pick<WeatherSoundState, 'interior' | 'canopy'>, at = this.ctx.currentTime): void {
    const m = thunderMix(distance, above, s.interior, s.canopy, this.random()), buf = this.buffers.get(m.name);
    if (buf && this.running && !this.paused) this.play(buf, at, { gain: m.gain, rate: m.rate, cut: Math.min(m.cut, this.ctx.sampleRate / 2.1), pan: this.random() - 0.5, from: 0.025 });
  }

  private play(buf: AudioBuffer, at: number, o: { gain: number; rate: number; cut: number; pan: number; from: number; sec?: number }): void {
    const { ctx } = this, src = ctx.createBufferSource(), lp = ctx.createBiquadFilter(), g = ctx.createGain(), p = ctx.createStereoPanner();
    src.buffer = buf; src.playbackRate.value = o.rate; lp.type = 'lowpass'; lp.Q.value = 0.4; lp.frequency.value = o.cut; g.gain.value = o.gain; p.pan.value = o.pan;
    src.connect(lp); lp.connect(g); g.connect(p); p.connect(this.master);
    if (o.sec) src.start(at, o.from, o.sec); else src.start(at, o.from);
    const shot = { src, end: () => { if (!this.shots.delete(shot)) return; for (const n of [src, lp, g, p]) n.disconnect(); } };
    this.shots.add(shot); src.onended = shot.end;
  }

  private gainNow(): number { return this.paused ? 0 : this.total * this.volume * this.level * 0.9; }
  setVolume(which: 'master' | 'weather', v: number): void { if (which === 'master') this.total = v; else this.volume = v; this.master.gain.setTargetAtTime(this.gainNow(), this.ctx.currentTime, 0.03); }
  setPaused(p: boolean): void { this.paused = p; this.master.gain.setTargetAtTime(this.gainNow(), this.ctx.currentTime, 0.03); }
}
