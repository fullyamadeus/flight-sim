/** The controller of the landing radar, with an aircraft that is only a point which does what it is told. */
import { describe, expect, it } from 'vitest';
import { MAP, fromRunway } from '../src/data/map';
import { RadioChannel } from '../src/radio/RadioChannel';
import { subtitle } from '../src/radio/subtitle';
import { TALKDOWN, TalkDown, glideHeight, type RadarFix } from '../src/radio/TalkDown';
import { heightAt } from '../src/world/heightfield';

const DT = 1 / 30, RUNWAY = 71, D = Math.PI / 180;
const wrap = (d: number): number => ((((d + 180) % 360) + 360) % 360) - 180;
const AIM = TALKDOWN.aimPastThreshold_m - MAP.runway.length / 2;

/** Turns at 3 degrees a second, climbs and sinks at up to 15 m/s, in a steady wind. */
class Rig {
  readonly channel = new RadioChannel();
  readonly talk = new TalkDown(this.channel, RUNWAY, () => [{ id: 'g.land.storm' }]);
  heard: string[] = [];
  /** When each line began, s. */
  times: number[] = [];
  private t = 0;
  path: RadarFix[] = [];
  /** Metres added to the glide path flown, and to the heading, by a pilot who does not listen well. */
  high = 0;
  deaf = false;
  private serial = 0;
  private heading: number;
  private height: number;
  private down = false;
  constructor(public f: RadarFix, private readonly wind = { along: 0, across: 0 }) {
    this.heading = f.heading_deg;
    this.height = f.height_m;
    this.talk.begin(f);
  }
  run(until: () => boolean, max = 2400): this {
    for (let t = 0; t < max && !until(); t += DT) this.step();
    return this;
  }
  step(): void {
    this.t += DT;
    const { f } = this, v = this.talk.phase === 'final' ? 92 : 130;
    const turn = wrap(this.heading - f.heading_deg), h = f.heading_deg + Math.sign(turn) * Math.min(Math.abs(turn), 3 * DT);
    const forward = v * Math.cos((h - RUNWAY) * D) + this.wind.along, right = v * Math.sin((h - RUNWAY) * D) + this.wind.across;
    const goal = this.down ? glideHeight(f.toAim_m) + this.high : this.height;
    const vs = Math.max(-15, Math.min(15, (goal - f.height_m) / 3));
    this.f = { toAim_m: f.toAim_m - forward * DT, right_m: f.right_m + right * DT, height_m: f.height_m + vs * DT, verticalSpeed_mps: vs, heading_deg: h, track_deg: RUNWAY + Math.atan2(right, forward) / D };
    this.talk.step(DT, this.f);
    this.channel.step(DT);
    const c = this.channel.current;
    if (c && c.serial !== this.serial) {
      this.serial = c.serial;
      this.heard.push(c.phrase.id);
      this.times.push(this.t);
      const [, , what, n] = c.phrase.id.split('.');
      if (what === 'h' && !this.deaf) this.heading = Number(n);
      if (what === 'alt') this.height = Number(n);
      if (what === 'descend') this.down = true;
      if (what === 'again' || what === 'around') { this.down = false; this.height = 600; }
    }
    this.path.push(this.f);
  }
}
const fix = (toAim_m: number, right_m: number, height_m: number, heading_deg: number): RadarFix => ({ toAim_m, right_m, height_m, heading_deg, track_deg: heading_deg, verticalSpeed_mps: 0 });
const ended = (r: Rig) => () => r.heard.includes('g.par.end');

describe('talk-down', () => {
  const starts: [number, number, number, number][] = [[60_000, 0, 5000, 71], [30_000, -30_000, 4000, 180], [-90_000, -40_000, 9000, 250], [-5_000, 3_000, 800, 71], [5_000, -200, 300, 251], [-40_000, 60_000, 6000, 300], [15_000, 25_000, 2000, 0]];
  it.each(starts)('leads an aircraft from %i m before and %i m beside the runway to it, in still air and in wind', (d, right, h, hdg) => {
    for (const wind of [{ along: 0, across: 0 }, { along: -14, across: -12 }, { along: -14, across: 12 }]) {
      const r = new Rig(fix(d, right, h, hdg), wind);
      r.run(ended(r));
      expect(r.heard).toContain('g.par.end');
      expect(r.heard.filter((x) => /again|around|low/.test(x))).toEqual([]);
      expect(Math.abs(r.f.right_m)).toBeLessThan(35);
      expect(Math.abs(r.f.height_m - glideHeight(r.f.toAim_m))).toBeLessThan(20);
      expect(r.talk.active).toBe(false);
      const order = ['g.par.config', 'g.land.storm', 'g.par.descend', 'g.par.end'].map((x) => r.heard.indexOf(x));
      expect(order).toEqual([...order].sort((a, b) => a - b));
      // Well above the ground, and over the GDR once it is near the airfield.
      for (const p of r.path.filter((_, i) => i % 60 === 0)) {
        const [x, z] = fromRunway(AIM - p.toAim_m, p.right_m);
        if (p.toAim_m > 13_600) expect(p.height_m + MAP.airfield.elevation - heightAt(x, z)).toBeGreaterThan(300);
        if (Math.hypot(p.toAim_m, p.right_m) < 33_000 && Math.hypot(d, right) < 65_000) expect(MAP.airspace.at(x, z)?.id).toBe('GDR');
      }
    }
  }, 30_000);

  it('does not swing quickly between two headings on a long leg', () => {
    const r = new Rig(fix(-60_000, -20_000, 3000, 250));
    r.run(ended(r));
    const all = r.heard.map((id, i) => ({ id, t: r.times[i] }));
    const lead = all.slice(0, r.heard.indexOf('g.par.descend')).filter((x) => x.id.startsWith('g.par.h.'));
    for (let i = 2; i < lead.length; i++) if (lead[i].id === lead[i - 2].id) expect(lead[i].t - lead[i - 1].t, lead.map((l) => l.id).join(' ')).toBeGreaterThan(30);
  });

  it('says on which side the aircraft is, and how far', () => {
    const say = (right: number, above: number): string[] => {
      const r = new Rig(fix(7500, right, glideHeight(7500) + above, 71));
      r.talk.join(r.f);
      r.channel.reset();
      r.run(() => r.heard.some((x) => /glide|above|below/.test(x)), 20);
      return r.heard;
    };
    expect(say(110, 0)).toEqual(['g.par.km.7', 'g.par.right.100', expect.stringMatching(/^g\.par\.h\.0(5|6)/), 'g.par.glide']);
    expect(say(-190, 48)).toEqual(['g.par.km.7', 'g.par.left.200', expect.stringMatching(/^g\.par\.h\.0(7|8)/), 'g.par.above.50']);
    expect(say(0, -60)).toContain('g.par.below.50');
  });

  it('sends a pilot around who is far too high or beside the runway, and leads him in again', () => {
    const r = new Rig(fix(30_000, 0, 600, 71));
    r.high = 150;
    r.run(() => r.heard.includes('g.par.around'));
    expect(r.f.toAim_m).toBeGreaterThan(2_500);
    r.high = 0;
    r.run(ended(r));
    expect(r.heard.slice(-1)).toEqual(['g.par.end']);
    expect(r.heard.filter((x) => x === 'g.par.around')).toHaveLength(1);
  });

  it('gives up an approach that is not on the runway line where the descent begins', () => {
    const r = new Rig(fix(19_500, 900, 600, 100));
    r.deaf = true;
    r.run(() => r.heard.includes('g.par.again'), 300);
    expect(r.heard).toContain('g.par.again');
    expect(r.heard).not.toContain('g.par.descend');
  });

  it('does not start down with an aircraft that is still far too high', () => {
    const r = new Rig(fix(25_000, 0, 6000, 71));
    r.run(() => r.heard.some((x) => /again|descend/.test(x)), 400);
    expect(r.heard.at(-1)).toBe('g.par.again');
  });

  it('warns of a dangerous height at once', () => {
    const r = new Rig(fix(6000, 0, 100, 71));
    r.talk.join(r.f);
    r.talk.step(DT, { ...r.f, verticalSpeed_mps: -4 });
    r.channel.step(1);
    r.channel.step(DT);
    expect(r.channel.current?.phrase.id).toBe('g.par.low');
  });

  it('warns a pilot who goes on sinking after a go-around', () => {
    const r = new Rig(fix(3000, 0, 120, 71));
    for (let t = 0; t < 12; t += DT) { r.talk.step(DT, { ...r.f, verticalSpeed_mps: -6 }); r.channel.step(DT); if (r.channel.current?.phrase.id === 'g.par.low') return; }
    expect.unreachable('no warning');
  });

  it('shows the lines of one call as one subtitle, and never repeats one after a voice warning', () => {
    const c = new RadioChannel();
    c.say({ id: 'g.par.km.7' }, { id: 'g.par.right.100' }, { id: 'g.par.below.20' });
    c.step(DT);
    expect(subtitle(c.current, 'en')!.lines).toEqual(['Distance 7. 100 right of course. 20 below glide path.']);
    c.say({ id: 'w.gear' });
    const heard: string[] = [];
    for (let i = 0; i < 20 / DT; i++) { c.step(DT); const id = c.current?.phrase.id; if (id && heard.at(-1) !== id) heard.push(id); }
    expect(heard).toEqual(['w.gear']);
  });
});
