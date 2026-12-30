/** Flies an intercept with nothing but the cues on the HUD and the instruments, by pressing keys. */
import { Intercept, type InterceptStart } from '../../src/intercept/Intercept';
import type { Approach } from '../../src/intercept/Intruder';
import { RadioLink } from '../../src/radio/RadioLink';
import type { Weather } from '../../src/data/weather';
import type { Simulation } from '../../src/sim/Simulation';
import { DEG } from '../../src/sim/units';
import { KeyboardPilot } from './KeyboardPilot';

const DT = 1 / 120;
const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x));
const wrap180 = (d: number): number => ((((d + 180) % 360) + 360) % 360) - 180;

export class CuePilot extends KeyboardPilot {
  readonly radio: RadioLink;
  readonly intercept: Intercept;
  readonly heard: { t: number; id: string }[] = [];
  /** Seconds in the air until the target was within 1 km, seen from behind. */
  reached = Infinity;
  /** Where the target was then: in East German airspace? */
  inTime = false;
  nearest = Infinity;
  private serial = 0;
  private lifted = 0;
  private height = 0;
  private wanted: { heading: number; ias: number; turn: number };

  /** `idle_s`: this long after take-off he only climbs straight ahead, whatever the cues say. */
  constructor(sim: Simulation, weather: Weather, start: InterceptStart, seed: number, private readonly idle_s = 0, approach: Approach | null = null) {
    super(sim);
    this.radio = new RadioLink(sim, weather);
    this.intercept = new Intercept(sim, start, seed, approach);
    this.wanted = { heading: sim.aircraft.heading() / DEG, ias: 700, turn: 0 };
    this.height = 3000;
    if (!sim.aircraft.weightOnWheels) this.phase = 'talkdown';
  }

  /** Flies until the target is reached and has been followed for `stay` seconds, or it is too late. */
  chase(maxSeconds = 1500, stay = 60, each: () => void = () => {}): this {
    const end = new Error('end');
    try {
      this.fly(maxSeconds, () => {
        const { sim, radio, intercept: i } = this, a = sim.aircraft;
        i.step(DT, radio);
        radio.step(DT);
        const now = radio.speaking;
        if (now && now.serial !== this.serial) { this.serial = now.serial; this.heard.push({ t: this.t, id: now.phrase.id }); }
        if (!a.weightOnWheels && this.phase === 'climbout' && a.heightAboveGround > 60) this.setPhase('talkdown');
        if (!a.weightOnWheels) this.lifted += DT;
        const d = a.position.distanceTo(i.intruder.position);
        this.nearest = Math.min(this.nearest, d);
        if (d < 1000 && i.guidance.phase === 'close' && this.reached === Infinity) { this.reached = this.lifted; this.inTime = i.phase === 'guiding' && i.entered; }
        each();
        if (this.lifted - this.reached > stay || i.phase === 'over') throw end;
      });
    } catch (e) { if (e !== end) throw e; }
    return this;
  }

  protected override flyByVoice(s: ReturnType<KeyboardPilot['state']>): { pitch: number; roll: number } {
    const { a } = this, cues = this.lifted > this.idle_s ? this.intercept.cues(this.radio) : null;
    if (a.gear.state === 'down') this.tap('KeyG');
    if (a.flaps.selected !== 'up') this.tap('KeyV');
    if (cues) { this.wanted = { heading: cues.heading_deg, ias: cues.ias_kmh, turn: cues.turn }; this.height = cues.altitude_m; }
    const up = this.height - a.position.y, far = up > 1500;
    // Climbs with full power and holds the speed with the pitch; near the height the other way round.
    this.speed(far ? Math.max(this.wanted.ias, s.ias + 60) : this.wanted.ias, s);
    const vs = far ? clamp((s.ias - 0.8 * this.wanted.ias) * 0.6, -5, 120) : clamp(up * 0.05, -20, 25);
    const gamma = Math.asin(clamp(vs / Math.max(30, a.tas), -0.3, 0.5)) / DEG;
    const left = wrap180(this.wanted.heading - a.heading() / DEG), turn = Math.abs(left) > 90 && this.wanted.turn ? this.wanted.turn * Math.abs(left) : left;
    return { pitch: this.flightPathTo(gamma, s), roll: this.bankTo(clamp(1.8 * turn, -38, 38), s) };
  }
}
