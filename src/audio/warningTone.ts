/** Peak level of the tone on the warnings bus. ESTIMATED: set against the mix at full afterburner, see docs/PLAN.md (M4.2). */
export const TONE_GAIN = 0.4;

/** The tone before a voice warning; the recorded voice begins 0.3 s later (M5). */
export function warningTone(ctx: BaseAudioContext, bus: AudioNode, at = ctx.currentTime): void {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.frequency.value = 880;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(TONE_GAIN, at + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 0.35);
  o.connect(g).connect(bus);
  o.start(at);
  o.stop(at + 0.4);
  o.onended = () => {
    o.disconnect();
    g.disconnect();
  };
}
