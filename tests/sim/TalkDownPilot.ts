/**
 * Flies an approach in cloud with nothing but the controller's voice and the instruments: heading, height, vertical
 * speed and airspeed. It takes over by eye when the controller says so, about 1 km before the runway.
 */
import type { Weather } from '../../src/data/weather';
import type { Simulation } from '../../src/sim/Simulation';
import { RadioLink } from '../../src/radio/RadioLink';
import { DEG } from '../../src/sim/units';
import { KeyboardPilot, type CircuitResult } from './KeyboardPilot';

/** Seconds from the start of a line until the pilot does what it says. */
const REACTION = 1.2;
const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x));
const wrap180 = (d: number): number => ((((d + 180) % 360) + 360) % 360) - 180;

export class TalkDownPilot extends KeyboardPilot {
  readonly radio: RadioLink;
  readonly heard: { t: number; id: string; toAim: number; right: number; above: number }[] = [];
  private serial = 0;
  private pending: { at: number; id: string }[] = [];
  private heading: number;
  private height: number;
  private descending = false;
  private configured = false;
  /** Sink that has held the glide path so far, and what is added now to come back to it, m/s. */
  private sink = 4;
  private correction = 0;

  constructor(sim: Simulation, weather: Weather) {
    super(sim);
    this.radio = new RadioLink(sim, weather);
    this.phase = 'talkdown';
    this.heading = this.a.heading() / DEG;
    this.height = this.altimeter;
  }

  private get altimeter(): number {
    return this.a.position.y - this.a.sys.fieldElevation;
  }

  land(maxSeconds = 1500, each: () => void = () => {}): CircuitResult {
    this.radio.request('par');
    return this.fly(maxSeconds, () => {
      this.radio.step(1 / 120);
      this.listen();
      each();
    });
  }

  private listen(): void {
    const now = this.radio.speaking;
    if (now && now.serial !== this.serial) {
      this.serial = now.serial;
      this.pending.push({ at: this.t + REACTION, id: now.phrase.id });
      const r = this.radio.radar;
      this.heard.push({ t: this.t, id: now.phrase.id, toAim: r.toAim_m, right: r.right_m, above: r.height_m - r.toAim_m * Math.tan(2.67 * DEG) });
    }
    while (this.pending.length && this.pending[0].at <= this.t) this.obey(this.pending.shift()!.id);
  }

  private obey(id: string): void {
    const [, , what, n] = id.split('.');
    if (id === 'g.goaround') return this.goAround();
    if (!id.startsWith('g.par.')) return;
    if (what === 'h') this.heading = Number(n);
    else if (what === 'alt') this.height = Number(n);
    else if (what === 'config') this.configured = true;
    else if (what === 'descend') this.descending = true;
    else if (what === 'glide') this.correction = 0;
    else if (what === 'above' || what === 'below') {
      const s = what === 'above' ? 1 : -1;
      this.correction = s * clamp(Number(n) / 12, 0.6, 5);
      this.sink = clamp(this.sink + 0.12 * s, 2.5, 5.5);
    } else if (what === 'low') this.correction = -8;
    else if (what === 'again' || what === 'around') this.goAround();
    else if (what === 'end') this.setPhase('final');
  }

  private goAround(): void {
    this.descending = false;
    this.correction = 0;
    this.height = Math.max(600, this.altimeter);
    this.setPhase('talkdown');
  }

  protected override flyByVoice(s: ReturnType<KeyboardPilot['state']>): { pitch: number; roll: number } {
    const { a } = this;
    if (this.configured) {
      if (a.gear.state === 'up' && s.ias < 450) this.tap('KeyG');
      if (a.gear.state !== 'up' && a.flaps.selected !== 'landing' && s.ias < 420) this.tap('KeyV');
    }
    this.speed(this.configured ? 330 : 450, s);
    const vs = this.descending ? -(this.sink + this.correction) : clamp((this.height - this.altimeter) * 0.05, -20, 12);
    const gamma = Math.asin(clamp(vs / Math.max(30, a.tas), -0.3, 0.3)) / DEG;
    const max = this.descending ? 20 : 30;
    return { pitch: this.flightPathTo(gamma, s), roll: this.bankTo(clamp(1.8 * wrap180(this.heading - a.heading() / DEG), -max, max), s) };
  }
}
