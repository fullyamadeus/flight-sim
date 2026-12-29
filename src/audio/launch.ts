/** A missile leaves the aircraft, synthesised: the thump of the release, then the roar of its motor, which goes away ahead. All values ESTIMATED. */
export interface LaunchTimes { light_s: number; burn_s: number }

/** Returns what stops it at once. */
export function launch(ctx: BaseAudioContext, bus: AudioNode, t: LaunchTimes, interior: boolean, at = ctx.currentTime): () => void {
  const out = ctx.createGain(), length = Math.max(1, t.burn_s), lit = at + t.light_s, end = lit + length;
  out.gain.value = interior ? 0.9 : 1.1;
  out.connect(bus);

  // Thump: felt through the wing.
  const o = ctx.createOscillator(), og = ctx.createGain();
  o.frequency.setValueAtTime(110, at); o.frequency.exponentialRampToValueAtTime(42, at + 0.18);
  og.gain.setValueAtTime(0.0001, at); og.gain.exponentialRampToValueAtTime(1.2, at + 0.008); og.gain.exponentialRampToValueAtTime(0.001, at + 0.35);
  o.connect(og); og.connect(out);

  // Roar: loud and bright beside the cockpit, then weaker and duller with the distance.
  const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * length), ctx.sampleRate), d = buf.getChannelData(0);
  let low = 0;
  for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; low += (w - low) * 0.06; d[i] = w * 0.4 + low * 2.2; }
  const n = ctx.createBufferSource(), lp = ctx.createBiquadFilter(), g = ctx.createGain();
  n.buffer = buf; lp.type = 'lowpass';
  lp.frequency.setValueAtTime(interior ? 1500 : 3800, lit); lp.frequency.exponentialRampToValueAtTime(interior ? 220 : 420, lit + Math.min(length, 2.4));
  g.gain.setValueAtTime(0.0001, at); g.gain.setValueAtTime(0.0001, lit); g.gain.exponentialRampToValueAtTime(1.5, lit + 0.07);
  g.gain.exponentialRampToValueAtTime(0.35, lit + 0.9); g.gain.exponentialRampToValueAtTime(0.001, end);
  n.connect(lp); lp.connect(g); g.connect(out);

  o.start(at); o.stop(at + 0.4); n.start(lit); n.stop(end);
  let over = false;
  const free = (): void => { if (over) return; over = true; for (const x of [o, og, n, lp, g, out]) x.disconnect(); };
  n.onended = free;
  return () => { if (over) return; o.stop(); n.stop(); free(); };
}
