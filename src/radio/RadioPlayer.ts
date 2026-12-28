import { CLIPS } from './phrases';
import type { Spoken } from './RadioChannel';

/** Plays what the radio channel says. The radio sound is already in the clips. */
export class RadioPlayer {
  private readonly buffers = new Map<string, AudioBuffer>();
  private now: { buffer: AudioBuffer; bus: AudioNode; from: number; since: number; src: AudioBufferSourceNode | null; gain: GainNode | null } | null = null;
  private serial = 0;
  private paused = false;

  constructor(private readonly ctx: BaseAudioContext, private readonly radio: AudioNode, private readonly warnings: AudioNode) {}

  /** A clip that cannot be loaded stays silent; its subtitle still shows. */
  async load(fetchClip: (file: string) => Promise<ArrayBuffer>, onFile: () => void = () => {}): Promise<void> {
    await Promise.all(RadioPlayer.files.map(async (f) => {
      try {
        this.buffers.set(f, await this.ctx.decodeAudioData(await fetchClip(f)));
      } catch (e) {
        console.warn(`Radio clip ${f} not loaded`, e);
      }
      onFile();
    }));
  }

  static readonly files: readonly string[] = Object.values(CLIPS).flat().map((c) => c.file);

  /** Once per rendered frame. Returns true when a line starts. */
  update(s: Spoken | null): boolean {
    const serial = s?.serial ?? 0;
    if (serial === this.serial) return false;
    this.stop();
    this.serial = serial;
    const buffer = s && this.buffers.get(s.clip.file);
    if (!s || !buffer) return s !== null;
    this.now = { buffer, bus: s.phrase.who === 'warning' ? this.warnings : this.radio, from: 0, since: 0, src: null, gain: null };
    if (!this.paused) this.play();
    return true;
  }

  /** The flight stands still: the line goes on afterwards where it stopped. */
  setPaused(p: boolean): void {
    if (p === this.paused) return;
    this.paused = p;
    if (!this.now) return;
    if (p) {
      this.now.from += this.ctx.currentTime - this.now.since;
      this.silence();
    } else if (this.now.from < this.now.buffer.duration) this.play();
  }

  /** The flight is over, or the line was cut. */
  stop(): void {
    this.silence();
    this.now = null;
    this.serial = 0;
  }

  get playing(): boolean {
    return !!this.now?.src;
  }

  private play(): void {
    const n = this.now!;
    const src = this.ctx.createBufferSource();
    const gain = this.ctx.createGain();
    src.buffer = n.buffer;
    src.connect(gain);
    gain.connect(n.bus);
    src.onended = () => {
      src.disconnect();
      gain.disconnect();
      if (n.src === src) n.src = n.gain = null;
    };
    src.start(0, n.from);
    Object.assign(n, { src, gain, since: this.ctx.currentTime });
  }

  /** A short fade, so that a cut line does not click. */
  private silence(): void {
    const { src, gain } = this.now ?? {};
    if (!src || !gain) return;
    gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.004);
    src.stop(this.ctx.currentTime + 0.025);
    this.now!.src = this.now!.gain = null;
  }
}
