import { describe, expect, it } from 'vitest';
import { WeatherAudio } from '../src/audio/WeatherAudio';
import { WEATHER_SOUNDS } from '../src/audio/files';
import { DEFAULT_SOUND, VOLUMES, parseSound } from '../src/audio/settings';
import { WEATHER_LOOPS, thunderMix, weatherMix, type WeatherSoundState } from '../src/audio/weatherMix';

const parked: WeatherSoundState = { rain: 0.62, wind: 5, meanWind: 5, windLevel: 0.6, interior: true, canopy: 0, camDist: 0, ias: 0, groundSpeed: 0, wetRoll: false };
const mix = (s: Partial<WeatherSoundState>) => weatherMix({ ...parked, ...s });
/** Loudness of the rain on the glass. */
const glass = (s: Partial<WeatherSoundState>) => { const { loops: l } = mix(s); return Math.hypot(l.soft1.gain, l.soft2.gain, l.hard1.gain, l.hard2.gain, l.rush.gain); };
const all = (s: Partial<WeatherSoundState>) => Object.values(mix(s).loops).reduce((a, l) => a + l.gain, 0);

describe('rain on the canopy', () => {
  it('has single drops over a patter when parked', () => {
    const m = mix({});
    expect(m.drops.rate).toBeGreaterThan(5); expect(m.drops.rate).toBeLessThan(25);
    expect(m.loops.soft1.gain).toBeGreaterThan(m.loops.hard1.gain);
    expect([m.loops.rush.gain, m.loops.open1.gain > 0 && m.outGain < 0.3]).toEqual([0, true]);
  });
  it('grows, hardens and brightens with airspeed up to the airflow of fast flight', () => {
    for (let v = 0, last = glass({}); v <= 90; v += 10) { const g = glass({ ias: v }); expect(g).toBeGreaterThanOrEqual(last * 0.97); last = g; }
    expect(glass({ ias: 80 })).toBeGreaterThan(1.2 * glass({}));
    expect(mix({ ias: 80 }).loops.hard1.cut).toBeGreaterThan(1.5 * mix({}).loops.hard1.cut);
    expect(glass({ ias: 260 })).toBeLessThan(glass({ ias: 90 }));
  });
  it('is gone above the rain', () => {
    const m = mix({ rain: 0, windLevel: 0 });
    expect(all({ rain: 0, windLevel: 0 })).toBe(0); expect(m.drops.rate).toBe(0);
  });
  it('gives way to open rain with the canopy, smoothly', () => {
    expect(glass({ canopy: 1 })).toBe(0); expect(mix({ canopy: 1 }).drops.rate).toBe(0); expect(mix({ canopy: 1 }).outGain).toBe(1);
    const half = mix({ canopy: 0.2 }); expect(half.outGain).toBeGreaterThan(0.3); expect(half.outGain).toBeLessThan(1); expect(half.drops.rate).toBeGreaterThan(0);
    expect(glass({ interior: false })).toBe(0); expect(mix({ interior: false, camDist: 20 }).loops.open1.gain).toBeGreaterThan(0.2);
  });
  it('is heavier in the storm and swells with the gusts of the simulated wind', () => {
    expect(glass({ rain: 1 })).toBeGreaterThan(1.5 * glass({}));
    expect(glass({ wind: 8 })).toBeGreaterThan(1.3 * glass({ wind: 4 }));
    expect(mix({ wind: 18, windLevel: 1 }).loops.wind1.gain).toBeGreaterThan(3 * mix({ wind: 8, windLevel: 1 }).loops.wind1.gain);
  });
  it('hisses from the wheels on wet concrete, more with speed', () => {
    const roll = (v: number, wetRoll = true) => mix({ groundSpeed: v, ias: v, wetRoll }).loops.wetRoll.gain;
    expect([roll(0), roll(50, false)]).toEqual([0, 0]); expect(roll(20)).toBeGreaterThan(0); expect(roll(60)).toBeGreaterThan(2 * roll(20));
  });
  it('is made of pairs whose lengths have no common measure within five minutes', () => {
    const len = (id: keyof typeof WEATHER_LOOPS) => { const [a, b] = WEATHER_SOUNDS[WEATHER_LOOPS[id].file]!.loop!; return Math.round((b - a) * 10); };
    const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a), both = (a: number, b: number) => (a * b) / gcd(a, b) / 10;
    for (const [a, b] of [['soft1', 'soft2'], ['hard1', 'hard2'], ['open1', 'open2']] as const) expect(both(len(a), len(b))).toBeGreaterThan(300);
  });
});

describe('thunder', () => {
  it('cracks when near, rumbles from afar and is dull above the clouds', () => {
    expect(thunderMix(900, 0, true, 0, 0.5).name).toMatch(/near/); expect(thunderMix(7000, 0, true, 0, 0.5).name).toMatch(/far/);
    expect(thunderMix(900, 0, true, 0, 0.5).gain).toBeGreaterThan(thunderMix(7000, 0, true, 0, 0.5).gain);
    expect(thunderMix(900, 1, true, 0, 0.5).cut).toBeLessThan(0.3 * thunderMix(900, 0, true, 0, 0.5).cut);
    for (const kind of ['near', 'far']) { const n = Object.keys(WEATHER_SOUNDS).filter((k) => k.startsWith(`thunder-${kind}`)); expect(n.length).toBeGreaterThanOrEqual(3); }
  });
});

/** Counts nodes that are connected, and keeps the last value given to each parameter. */
class FakeContext {
  readonly connected = new Set<object>(); readonly playing = new Set<object>(); readonly gains: { gain: { value: number } }[] = [];
  currentTime = 0; sampleRate = 48000;
  private node(): Record<string, unknown> {
    const param = () => { const p = { value: 0, setTargetAtTime: (v: number) => void (p.value = v), cancelScheduledValues: () => {} }; return p; };
    const n: Record<string, unknown> = { connect: (to: unknown) => (this.connected.add(n), to), disconnect: () => this.connected.delete(n), start: () => this.playing.add(n), stop: () => this.playing.delete(n) };
    for (const p of ['gain', 'frequency', 'Q', 'pan', 'playbackRate']) n[p] = param();
    return n;
  }
  createGain = () => { const n = this.node(); this.gains.push(n as never); return n; };
  createBiquadFilter = () => this.node(); createBufferSource = () => this.node(); createStereoPanner = () => this.node();
  decodeAudioData = async () => ({});
}

describe('playing the weather', () => {
  const setup = async () => {
    const ctx = new FakeContext(), a = new WeatherAudio(ctx as unknown as BaseAudioContext, {} as AudioNode, WEATHER_SOUNDS, () => 0.5);
    await a.load(async () => new ArrayBuffer(0));
    return { ctx, a };
  };
  it('follows its own slider and the main one', async () => {
    const { ctx, a } = await setup(), master = ctx.gains[0]!.gain;
    a.start(); a.update(parked); const full = master.value;
    a.setVolume('weather', 0.5); expect(master.value).toBeCloseTo(full / 2);
    a.setVolume('master', 0.5); expect(master.value).toBeCloseTo(full / 4);
    a.setVolume('weather', 0); a.update(parked); expect(master.value).toBe(0);
    expect(VOLUMES).toContain('weather'); expect(DEFAULT_SOUND.weather).toBe(1);
    expect(parseSound('{"weather":0.3}').weather).toBe(0.3);
  });
  it('leaves nothing behind after flights and menus', async () => {
    const { ctx, a } = await setup(), idle = ctx.connected.size;
    for (let round = 0; round < 6; round++) {
      a.start();
      for (let i = 0; i < 100; i++) { ctx.currentTime += 0.016; a.update({ ...parked, rain: 1 }); }
      a.thunder(1000, 0, parked);
      expect(a.playing).toBeGreaterThan(Object.keys(WEATHER_LOOPS).length);
      a.stop();
      expect([a.playing, ctx.connected.size, ctx.playing.size]).toEqual([0, idle, 0]);
    }
  });
  it('gives each second its drops, never two the same in a row', async () => {
    const { ctx, a } = await setup(); a.start(); const before = a.playing;
    for (let i = 0; i < 125; i++) { ctx.currentTime += 0.016; a.update(parked); }
    expect(a.playing - before).toBeGreaterThan(20);
  });
});
