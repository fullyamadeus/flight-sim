import raw from '../../data/radio/talkdown.json';
import type { Line, RadioChannel } from './RadioChannel';

export const TALKDOWN = raw;
const RAD = 180 / Math.PI;
const { lead: LEAD, final: FINAL, say: SAY } = TALKDOWN;
const GLIDE = Math.tan(TALKDOWN.glide_deg / RAD);

/** What the landing radar shows. */
export interface RadarFix {
  /** Along the runway line to the point where the glide path meets the runway, positive before it, m. */
  toAim_m: number;
  /** Beside the runway line, right positive as seen on the approach, m. */
  right_m: number;
  /** Wheels above the runway, m. */
  height_m: number;
  verticalSpeed_mps: number;
  heading_deg: number;
  track_deg: number;
}

const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x));
const wrap180 = (d: number): number => ((((d + 180) % 360) + 360) % 360) - 180;
const nearest = (list: readonly number[], v: number): number => list.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));
/** Compass heading as it is said: 010 .. 360. */
const compass = (d: number): number => ((Math.round(d) % 360) + 360) % 360 || 360;
const headingId = (d: number): string => `g.par.h.${String(d).padStart(3, '0')}`;

/** Height of the glide path, m. */
export const glideHeight = (toAim_m: number): number => Math.max(0, toAim_m * GLIDE);

/**
 * Leads an aircraft from anywhere near the airfield to the runway line, and down the glide path, by voice.
 * It only sees the radar and only speaks. The heading it orders already allows for the wind, which it takes from
 * the angle between heading and track.
 */
export class TalkDown {
  /** lead: headings and heights to the runway line. final: on the glide path. */
  phase: 'off' | 'lead' | 'final' = 'off';
  /** Heading and height last ordered. */
  heading: number | null = null;
  height: number | null = null;
  private straightIn = false;
  private configured = false;
  private side = 1;
  private drift: number | null = null;
  private sinceHeading = 0;
  private sinceHeight = 0;
  private quiet = 0;
  private sinceLow = Infinity;
  private saidKm = Infinity;

  constructor(private readonly channel: RadioChannel, private readonly runway_deg: number, private readonly clearance: () => Line[]) {}

  get active(): boolean {
    return this.phase !== 'off';
  }

  begin(f: RadarFix): void {
    this.phase = 'lead';
    this.heading = this.height = null;
    this.straightIn = this.configured = false;
    this.side = f.right_m < 0 ? -1 : 1;
    this.sinceHeading = this.sinceHeight = this.sinceLow = Infinity;
    this.saidKm = Infinity;
    this.quiet = 0;
  }

  /** Already near the glide path, on the line and short of the runway: this aircraft can be taken from there. */
  canJoin(f: RadarFix): boolean {
    const d = LEAD.direct, offLine = Math.abs(wrap180(f.track_deg - this.runway_deg));
    return f.toAim_m > d.from_m && f.toAim_m < FINAL.begin_m && Math.abs(f.right_m) < d.aside_m && offLine < d.track_deg && Math.abs(f.height_m - glideHeight(f.toAim_m)) < d.height_m;
  }

  /** The pilot has the order to descend and is talked down from where he is. */
  join(f: RadarFix): void {
    this.begin(f);
    this.phase = 'final';
    this.channel.say({ id: 'g.par.config' }, ...this.clearance());
  }

  stop(): void {
    this.phase = 'off';
    this.channel.drop((p) => p.live === true);
  }

  /** Round again: a new approach by the same controller. */
  again(f: RadarFix, call: string): void {
    this.channel.drop((p) => p.live === true);
    this.begin(f);
    this.channel.say({ id: call }, { id: 'p.goaround.rb', pause: 0.3 });
  }

  step(dt: number, f: RadarFix): void {
    const drift = wrap180(f.heading_deg - f.track_deg);
    this.drift = this.drift === null ? drift : this.drift + wrap180(drift - this.drift) * Math.min(1, dt / TALKDOWN.drift_s);
    if (this.phase === 'off') return;
    this.sinceHeading += dt;
    this.sinceHeight += dt;
    this.sinceLow += dt;
    if (this.phase === 'lead') this.lead(f);
    else this.final(dt, f);
  }

  private tooLow(): void {
    this.sinceLow = 0;
    this.channel.drop((p) => p.live === true);
    this.channel.say({ id: 'g.par.low' });
  }

  /** Heading that gives this track in the present wind. */
  private steer(track_deg: number): number {
    return track_deg + clamp(this.drift ?? 0, -15, 15);
  }

  private lead(f: RadarFix): void {
    // Also after a go-around, for a pilot who goes on sinking.
    if (f.height_m < LEAD.low_m && f.verticalSpeed_mps < -2 && this.sinceLow > FINAL.low.again_s && !this.channel.has('p.goaround.rb')) return this.tooLow();
    const before = f.toAim_m - LEAD.joinBefore_m;
    this.straightIn ||= before > 0 && Math.abs(f.right_m) < before * Math.tan(LEAD.maxAngle_deg / RAD);
    const offLine = Math.abs(wrap180(f.track_deg - this.runway_deg));
    if (this.straightIn && f.toAim_m < FINAL.begin_m) {
      if (Math.abs(f.right_m) > FINAL.widest_m || offLine > 45 || f.height_m > LEAD.height_m + FINAL.highest_m) return this.again(f, 'g.par.again');
      this.phase = 'final';
      this.channel.drop((p) => p.live === true);
      this.channel.say({ id: 'g.par.descend' });
      return;
    }
    if (!this.channel.idle) return;
    const lines: Line[] = [];

    let want: number;
    if (this.straightIn) want = this.runway_deg - clamp(Math.atan(f.right_m / LEAD.lookAhead_m) * RAD, -LEAD.maxAngle_deg, LEAD.maxAngle_deg);
    else {
      const ahead = f.toAim_m - LEAD.gate.toAim_m, right = this.side * LEAD.gate.aside_m - f.right_m;
      want = this.runway_deg + Math.atan2(right, ahead) * RAD;
    }
    const fine = this.straightIn && Math.abs(f.right_m) < LEAD.fineWithin_m;
    const exact = this.steer(want), h = fine ? this.fineHeading(exact) : compass(Math.round(exact / 10) * 10);
    // Measured from the exact heading, so that a value between two tens does not swing back and forth.
    const changed = this.heading === null || (h !== this.heading && Math.abs(wrap180(exact - this.heading)) > (fine ? FINAL.change_deg : LEAD.change_deg));
    const ignored = this.heading !== null && this.sinceHeading > LEAD.remind_s && Math.abs(wrap180(f.heading_deg - this.heading)) > LEAD.headingOff_deg;
    if ((changed && this.sinceHeading > LEAD.every_s) || ignored) lines.push(this.order(h));

    const y = f.toAim_m > 0 && this.straightIn ? LEAD.height_m : Math.hypot(f.toAim_m, f.right_m) < LEAD.descendWithin_m ? LEAD.height_m : LEAD.far_height_m;
    const off = f.height_m - y;
    const leaves = this.height !== null && Math.abs(off) > LEAD.heightOff_m && f.verticalSpeed_mps * Math.sign(off) > -2 && this.sinceHeight > LEAD.remind_s;
    if (y !== this.height || leaves) {
      this.height = y;
      this.sinceHeight = 0;
      lines.push({ id: `g.par.alt.${y}` });
    }
    if (lines.length) this.channel.say({ id: 'g.par.call' }, ...lines);
    if (this.straightIn && !this.configured && f.toAim_m < LEAD.config_m) {
      this.configured = true;
      this.channel.say({ id: 'g.par.config' }, ...this.clearance());
    }
  }

  private fineHeading(d: number): number {
    const { from, to, step } = SAY.fineHeadings_deg;
    return clamp(Math.round(d / step) * step, from, to);
  }

  private order(h: number): Line {
    this.heading = h;
    this.sinceHeading = 0;
    return { id: headingId(h) };
  }

  private final(dt: number, f: RadarFix): void {
    const above = f.height_m - glideHeight(f.toAim_m), aside = Math.abs(f.right_m);
    const { low, abort } = FINAL;
    if (f.toAim_m < abort.within_m && (aside > abort.aside_m + abort.asideShare * f.toAim_m || above > abort.above_m)) return this.again(f, 'g.par.around');
    if (f.toAim_m < low.within_m && f.height_m < glideHeight(f.toAim_m) * low.share && f.verticalSpeed_mps < 0 && this.sinceLow > low.again_s) return this.tooLow();
    if (f.toAim_m < FINAL.end_m) {
      this.stop();
      this.channel.say({ id: 'g.par.end' });
      return;
    }
    this.quiet = this.channel.idle ? this.quiet + dt : 0;
    if (this.quiet < FINAL.pause_s) return;
    const lines: Line[] = [];
    const km = Math.round((f.toAim_m - TALKDOWN.aimPastThreshold_m) / 1000);
    if (km < this.saidKm && SAY.distance_km.includes(km)) {
      this.saidKm = km;
      lines.push({ id: `g.par.km.${km}` });
    }
    lines.push({ id: aside <= Math.max(FINAL.onCourse_m, FINAL.onCourseShare * f.toAim_m) ? 'g.par.course' : `g.par.${f.right_m > 0 ? 'right' : 'left'}.${nearest(SAY.aside_m, aside)}` });
    const reach = Math.max(FINAL.lookAhead_m, FINAL.lookAheadShare * f.toAim_m);
    const exact = this.steer(this.runway_deg - clamp(Math.atan(f.right_m / reach) * RAD, -FINAL.maxAngle_deg, FINAL.maxAngle_deg)), h = this.fineHeading(exact);
    if (this.heading === null || (h !== this.heading && Math.abs(wrap180(exact - this.heading)) > FINAL.change_deg) || Math.abs(wrap180(f.heading_deg - h)) > FINAL.headingOff_deg) lines.push(this.order(h));
    const off = Math.abs(above);
    lines.push({ id: off <= Math.max(FINAL.onGlide_m, FINAL.onGlideShare * f.toAim_m) ? 'g.par.glide' : `g.par.${above > 0 ? 'above' : 'below'}.${nearest(SAY.glide_m, off)}` });
    this.channel.say(...lines);
  }
}
