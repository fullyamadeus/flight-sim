import { Random } from '../core/random';

/** The rattle of the cannon, synthesised: for every round a hard crack and a blow that is felt through the airframe. All values ESTIMATED. */
/** So many rounds, each a little different, then it repeats. */
const ROUNDS = 10;

/** One turn of the loop; it joins onto itself without a click. `rate_rpm`: rounds per minute. */
export function rattleWave(sampleRate: number, rate_rpm: number): Float32Array<ArrayBuffer> {
  const n = Math.round((ROUNDS * 60 * sampleRate) / rate_rpm), out = new Float32Array(n), r = new Random(30);
  for (let k = 0; k < ROUNDS; k++) {
    const from = Math.round((k * n) / ROUNDS), loud = r.between(0.85, 1), low = r.between(68, 78);
    // What has not died away runs on into the next round, past the end of the loop to its beginning.
    for (let i = 0; i < 0.09 * sampleRate; i++) {
      const t = i / sampleRate, rise = Math.min(1, t / 0.0008);
      const crack = r.between(-1, 1) * (0.75 * Math.exp(-t / 0.004) + 0.14 * Math.exp(-t / 0.02));
      const blow = 0.7 * Math.exp(-t / 0.02) * Math.sin(2 * Math.PI * (low * t + 1.1 * (1 - Math.exp(-t / 0.006))));
      out[(from + i) % n]! += loud * rise * (crack + blow);
    }
  }
  const peak = out.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  return out.map((v) => v / peak);
}

/** It rattles until the function that this returns is called; even the shortest burst is one round long. */
export function rattle(ctx: BaseAudioContext, bus: AudioNode, rate_rpm: number, interior: boolean, at = ctx.currentTime): () => void {
  const wave = rattleWave(ctx.sampleRate, rate_rpm), buf = ctx.createBuffer(1, wave.length, ctx.sampleRate);
  buf.copyToChannel(wave, 0);
  const n = ctx.createBufferSource(), lp = ctx.createBiquadFilter(), g = ctx.createGain();
  n.buffer = buf; n.loop = true;
  // Through the closed cockpit the crack is duller, the blow remains.
  lp.type = 'lowpass'; lp.frequency.value = interior ? 1900 : 7000;
  g.gain.setValueAtTime(interior ? 1.5 : 1.3, at);
  n.connect(lp); lp.connect(g); g.connect(bus);
  n.onended = () => { for (const x of [n, lp, g]) x.disconnect(); };
  n.start(at);
  let over = false;
  return () => {
    if (over) return;
    over = true;
    const end = Math.max(ctx.currentTime, at + 60 / rate_rpm);
    g.gain.setTargetAtTime(0, end, 0.03);
    n.stop(end + 0.25);
  };
}
