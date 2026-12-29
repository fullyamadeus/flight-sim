/** The dull thud of a far explosion, synthesised: a low sweep and dark noise. All values ESTIMATED. */
export interface BlastMix { gain: number; cut: number }

/** `distance`: from the hit to the listener, m. */
export function blastMix(distance: number, interior: boolean): BlastMix {
  return { gain: Math.min(1, Math.max(0.3, (1200 / Math.max(distance, 1)) ** 0.5)) * (interior ? 0.85 : 1), cut: (interior ? 160 : 260) + 700 * Math.exp(-distance / 1200) };
}

export function blast(ctx: BaseAudioContext, bus: AudioNode, m: BlastMix, at = ctx.currentTime): void {
  const out = ctx.createGain(), lp = ctx.createBiquadFilter(), length = 2.2;
  lp.type = 'lowpass'; lp.frequency.value = m.cut; out.gain.value = m.gain;
  lp.connect(out); out.connect(bus);
  const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * length), ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const noise = ctx.createBufferSource(), n = ctx.createGain(), o = ctx.createOscillator(), g = ctx.createGain();
  noise.buffer = buf;
  n.gain.setValueAtTime(0.0001, at); n.gain.exponentialRampToValueAtTime(1.5, at + 0.02); n.gain.exponentialRampToValueAtTime(0.001, at + length);
  o.frequency.setValueAtTime(95, at); o.frequency.exponentialRampToValueAtTime(38, at + 0.5);
  g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(1.1, at + 0.012); g.gain.exponentialRampToValueAtTime(0.001, at + 0.9);
  noise.connect(n); n.connect(lp); o.connect(g); g.connect(lp);
  noise.start(at); noise.stop(at + length); o.start(at); o.stop(at + 1);
  o.onended = () => { o.disconnect(); g.disconnect(); };
  noise.onended = () => { for (const x of [noise, n, lp, out]) x.disconnect(); };
}
