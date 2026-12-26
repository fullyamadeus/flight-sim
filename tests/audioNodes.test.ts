import { describe, expect, it } from 'vitest';
import { AircraftAudio } from '../src/audio/AircraftAudio';
import { SOUNDS } from '../src/audio/files';
import { LOOPS } from '../src/audio/mix';
import { warningTone } from '../src/audio/warningTone';

/** Counts what a real AudioContext would keep alive: nodes that are connected, and sources that play. */
class FakeContext {
  readonly connected = new Set<object>();
  readonly playing = new Set<object>();
  currentTime = 0;
  sampleRate = 48000;
  destination = {};
  private node(): Record<string, unknown> {
    const param = () => ({ value: 0, setTargetAtTime: () => {}, setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} });
    const n: Record<string, unknown> = {
      connect: (to: unknown) => (this.connected.add(n), to), disconnect: () => this.connected.delete(n),
      start: () => this.playing.add(n), stop: () => this.playing.delete(n),
    };
    for (const p of ['gain', 'frequency', 'Q', 'pan', 'playbackRate', 'threshold', 'knee', 'ratio', 'attack', 'release']) n[p] = param();
    return n;
  }
  createGain = () => this.node();
  createBiquadFilter = () => this.node();
  createBufferSource = () => this.node();
  createStereoPanner = () => this.node();
  createDynamicsCompressor = () => this.node();
  createOscillator = () => this.node();
  decodeAudioData = async () => ({ getChannelData: () => new Float32Array(10), sampleRate: 48000 });
}

function setup() {
  const ctx = new FakeContext();
  return { ctx, audio: new AircraftAudio(ctx as unknown as BaseAudioContext, SOUNDS) };
}
const load = (a: AircraftAudio) => a.load(async () => new ArrayBuffer(0));

describe('sounds between flights', () => {
  it('plays nothing before a flight and after the return to the menu, and leaves no nodes behind', async () => {
    const { ctx, audio } = setup();
    await load(audio);
    expect(audio.playing).toBe(0);
    const idle = ctx.connected.size;
    for (let round = 0; round < 5; round++) {
      audio.start();
      expect(ctx.playing.size).toBe(Object.keys(LOOPS).length);
      audio.shot({ id: 'crash', gain: 1, rate: 1, pan: 0 } as Parameters<AircraftAudio['shot']>[0]);
      audio.click('toggle');
      expect(audio.playing).toBe(Object.keys(LOOPS).length + 2);
      audio.stop();
      expect([audio.playing, ctx.playing.size, ctx.connected.size], `round ${round}`).toEqual([0, 0, idle]);
    }
    audio.click('toggle');
    expect(audio.playing).toBe(0);
  });

  it('starts the loops once the sounds are there, if the flight began first', async () => {
    const { ctx, audio } = setup();
    audio.start();
    expect(audio.playing).toBe(0);
    await load(audio);
    expect(ctx.playing.size).toBe(Object.keys(LOOPS).length);
    const { ctx: c2, audio: a2 } = setup();
    a2.start();
    a2.stop();
    await load(a2);
    expect(c2.playing.size).toBe(0);
  });

  it('takes a finished one-off sound and the warning tone out of the graph', async () => {
    const { ctx, audio } = setup();
    await load(audio);
    audio.start();
    const before = ctx.connected.size;
    audio.click('toggle');
    warningTone(ctx as unknown as BaseAudioContext, {} as AudioNode);
    for (const n of [...ctx.connected] as { onended?: () => void }[]) n.onended?.();
    expect(ctx.connected.size).toBe(before);
  });
});
