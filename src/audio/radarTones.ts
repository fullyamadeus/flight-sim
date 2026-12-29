import type { WeaponTone } from '../weapons/WeaponSystem';

/** [Hz, start s, length s, peak]. All ESTIMATED: no recording or description of the real tones was found. */
type Beep = [number, number, number, number];
export const RADAR_TONES: Record<WeaponTone, readonly Beep[]> = {
  contact: [[620, 0, 0.05, 0.07]],
  lock: [[780, 0, 0.09, 0.2], [1040, 0.11, 0.16, 0.2]],
  lost: [[780, 0, 0.12, 0.2], [520, 0.14, 0.2, 0.2]],
  permit: [[1240, 0, 0.07, 0.16], [1240, 0.12, 0.07, 0.16]],
};

/** A short tone in the headset. */
export function radarTone(ctx: BaseAudioContext, bus: AudioNode, id: WeaponTone, at = ctx.currentTime): void {
  for (const [hz, from, length, peak] of RADAR_TONES[id]) {
    const o = ctx.createOscillator(), g = ctx.createGain(), t = at + from;
    o.frequency.value = hz;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    o.connect(g).connect(bus);
    o.start(t);
    o.stop(t + length + 0.02);
    o.onended = () => { o.disconnect(); g.disconnect(); };
  }
}
