import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FlightSession, SIM_DT } from '../src/app/FlightSession';
import { DEFAULT_OPTIONS, MISSION, TRIALS, isAvailable, optionsFromAddress, type OptionGroup } from '../src/app/sandbox';
import { MIG29A } from '../src/data/aircraft';
import { MAP } from '../src/data/map';
import { NIGHT_INTERCEPT as D, NIGHT_INTERCEPT_RAW } from '../src/data/mission';
import { checkSources } from '../src/data/sourced';
import { Intruder } from '../src/intercept/Intruder';
import type { Intercept } from '../src/intercept/Intercept';
import { clock, debriefOf, type Debrief } from '../src/intercept/debrief';
import { Mission, type Failure, type Stage } from '../src/intercept/Mission';
import type { ReportId } from '../src/radio/GroundControl';
import { RadioChannel } from '../src/radio/RadioChannel';
import type { RadioLink } from '../src/radio/RadioLink';
import { subtitle } from '../src/radio/subtitle';
import { MISSION_CHECKLIST, NIGHT_CHECKLIST } from '../src/sim/Checklist';
import { Simulation } from '../src/sim/Simulation';
import type { WeaponSystem } from '../src/weapons/WeaponSystem';
import { heightAt } from '../src/world/heightfield';

describe('mission button', () => {
  it('always starts at night, in the storm, cold and dark, with two missiles and the target on its way', () => {
    expect(MISSION.options).toEqual({ start: 'cold', time: 'night', weather: 'storm', weapons: 'r27r', intercept: 'full', mission: true });
    expect(optionsFromAddress('?mission')).toEqual(MISSION.options);
  });

  it('starts only what the game offers, and is not one of the trials', () => {
    for (const g of ['start', 'time', 'weather', 'weapons'] as OptionGroup[]) expect(isAvailable(g, MISSION.options[g]), g).toBe(true);
    expect(TRIALS.map((t) => t.label)).not.toContain(MISSION.label);
    for (const t of TRIALS) expect(t.options.mission).toBeUndefined();
  });

  it('has a source for every number of the script', () => expect(checkSources(NIGHT_INTERCEPT_RAW)).toEqual([]));
});

describe('the way in of the target', () => {
  it('is over the open sea until East Germany, whatever the seed', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const t = new Intruder(seed, D.approach);
      let first: string | null = null;
      while (!first && t.time < 1500) { t.step(1); first = MAP.airspace.at(t.position.x, t.position.z)?.id ?? null; }
      expect(first, `seed ${seed}`).toBe('GDR');
      expect(t.time).toBeGreaterThan(600);
    }
  });
});

/** The mission alone, with a flight made of plain values. */
class Rig {
  readonly a = { crashed: null as string | null, position: new Vector3(0, 10_000, 5000), orientation: new Quaternion(), roll: 0, bank: () => (this.a.roll * Math.PI) / 180, engines: [{ state: 'running' }, { state: 'running' }], fuel: 1853, bat: 1, sys: { sw: { get: () => this.a.bat } } };
  readonly sim = { aircraft: this.a, startKind: 'cold', onStand: false, ground: { touchdowns: 0, lastTouchdownIas: 271 / 3.6, lastTouchdownSink: 2.04 } };
  readonly i = { phase: 'waiting', destroyed: false, inside: true, breakOff: () => { this.i.phase = 'over'; }, leavesAt: () => 1296, intruder: { struck: null as number | null, position: new Vector3(0, 10_000, 0), velocity: new Vector3(0, 0, -195) } };
  readonly w = { missiles: 2, rails: [true, true], impact: null as number | null, radar: { state: 'silent', transmitting: false }, cannon: { rounds: 126, firing: false, bursts: [] as { rounds: number; atTarget: number }[] } };
  readonly channel = new RadioChannel();
  readonly radio = { powered: true, gc: { channel: this.channel, talkDown: { active: false } } };
  readonly m = new Mission(this.sim as unknown as Simulation, this.i as unknown as Intercept, this.w as unknown as WeaponSystem, D);
  readonly heard: string[] = [];
  private serial = 0;

  run(seconds: number): this {
    for (let n = 0; n < seconds * 20; n++) {
      this.m.step(0.05, this.radio as unknown as RadioLink);
      this.channel.step(0.05);
      const c = this.channel.current;
      if (c && c.serial !== this.serial) { this.serial = c.serial; this.heard.push(c.phrase.id); }
    }
    return this;
  }
  behind(m: number): this { this.a.position.z = m; return this; }
  report(id: ReportId): boolean { return this.m.report(id, this.radio as unknown as RadioLink); }
  rock(): this { for (const r of [25, -25, 25]) { this.a.roll = r; this.run(2); } this.a.roll = 0; return this; }
  burst(atTarget = 0): this { this.w.cannon.firing = true; this.w.cannon.bursts.push({ rounds: 10, atTarget }); this.run(0.5); this.w.cannon.firing = false; return this.run(0.2); }
  /** A missile reaches the target. */
  hit(): this { this.w.impact = null; this.i.destroyed = true; this.i.phase = 'over'; this.i.intruder.struck = 1000; return this; }
  /** Home, down and at the stand, everything off. */
  shutDown(): this { this.sim.ground.touchdowns++; this.sim.onStand = true; this.a.engines.forEach((e) => (e.state = 'off')); this.run(30); this.a.bat = 0; return this.run(D.debrief.shutdown_s + 1); }
  get debrief(): Debrief { return debriefOf(this.m, this.i as unknown as Intercept, this.w as unknown as WeaponSystem, this.sim as unknown as Simulation, D.debrief); }
  count(id: string): number { return this.heard.filter((h) => h === id).length; }

  /** Does everything right up to the beginning of a stage, and hears its order. */
  static at(stage: Stage): Rig {
    const r = new Rig();
    const go: [Stage, () => unknown][] = [
      ['start', () => r.run(12)],
      ['climb', () => { r.i.phase = 'handover'; r.run(1); r.i.phase = 'guiding'; }],
      ['identify', () => r.behind(900).run(8)],
      ['signal', () => { r.behind(300).run(11); r.report('identified'); r.run(14); }],
      ['answer', () => { r.rock(); r.report('call'); r.run(40); }],
      ['warning', () => { r.report('silent'); r.run(12); }],
      ['fallBack', () => { r.burst(); r.report('burst'); r.run(12); }],
      ['lock', () => { r.behind(2400).run(8); }],
      ['fire', () => { r.w.radar = { state: 'lock', transmitting: true }; r.run(10); }],
      ['hit', () => { r.w.missiles = 1; r.w.impact = 5; r.run(1); }],
      ['home', () => { r.w.impact = null; r.hit().run(15); }],
    ];
    for (const [s, act] of go) { act(); expect(r.m.stage).toBe(s); if (s === stage) break; }
    return r;
  }
}

describe('stages', () => {
  it('follow the script, with every line in its place', () => {
    const r = Rig.at('home');
    expect(r.heard).toEqual(['g.alert', 'c.identify', 'p.int.identified', 'c.signal', 'p.int.call', 'p.int.silent', 'c.warn', 'p.int.burst', 'c.back', 'c.lock', 'p.int.lock', 'c.fire', 'p.int.destroyed', 'c.home']);
    expect(r.m.outcome).toBe('destroyed');
    expect([...r.m.remarks]).toEqual([]);
    r.a.engines.forEach((e) => (e.state = 'off'));
    expect(r.run(5).m.stage).toBe('home'); // engines off somewhere else
    r.sim.onStand = true;
    expect(r.run(1).m.stage).toBe('done');
  });

  it('the alert is heard without power for the radio; the orders in the air wait for it', () => {
    const r = new Rig();
    r.radio.powered = false;
    r.run(12);
    expect(r.heard).toEqual(['g.alert']);
    r.i.phase = 'guiding';
    r.behind(900).run(60);
    expect(r.m.stage).toBe('identify');
    expect(r.heard).toEqual(['g.alert']);
    r.radio.powered = true;
    expect(r.run(5).heard).toContain('c.identify');
  });

  it('identify: only from behind, close enough, for ten seconds without a break, and with the report', () => {
    const r = Rig.at('climb');
    expect(r.behind(-800).run(20).m.stage).toBe('climb');
    r.behind(900).run(30);
    expect(r.m.stage).toBe('identify');
    expect(r.report('identified')).toBe(false);
    r.behind(400).run(8); r.behind(600).run(1); r.behind(400).run(8);
    expect(r.m.due).toBeNull();
    r.run(3);
    expect(r.m.due).toBe('identified');
    expect(r.run(60).m.stage).toBe('identify');
    expect(r.report('silent')).toBe(false);
    expect(r.report('identified')).toBe(true);
  });

  it('signal: wings and call, in either order, then 30 s of silence', () => {
    const wings = Rig.at('signal').rock().run(120), call = Rig.at('signal');
    call.report('call');
    expect(wings.m.stage).toBe('signal');
    expect(call.run(120).m.stage).toBe('signal');
    call.rock().run(25);
    expect(call.m.stage).toBe('signal');
    expect(call.run(10).m.stage).toBe('answer');
  });

  it('a turn, or wings rocked far away or slowly, is no signal', () => {
    const r = Rig.at('signal');
    r.a.roll = 30; r.run(30);
    for (const roll of [-25, 25, -25]) { r.a.roll = roll; r.run(10); }
    expect(r.m.did.rocked).toBe(false);
    r.a.roll = 0;
    expect(r.behind(1500).rock().m.did.rocked).toBe(false);
    expect(r.behind(300).rock().m.did.rocked).toBe(true);
  });

  it('warning: a burst after the order that does not hit, and the report', () => {
    const r = Rig.at('answer');
    r.burst(); // too early
    expect([...r.m.remarks]).toEqual(['burstEarly']);
    r.report('silent'); r.run(12);
    expect(r.m.did.burst).toBe(false);
    r.burst(3);
    expect(r.m.due).toBeNull();
    expect(r.m.failure).toBe('hitTarget');
    const good = Rig.at('warning').burst();
    expect(good.m.due).toBe('burst');
    expect(good.m.remarks.size).toBe(0);
  });

  it('signal, warning and fire are ordered only while the target is in East German airspace', () => {
    for (const [before, act, line] of [
      ['identify', (r: Rig) => { r.behind(300).run(11); r.report('identified'); }, 'c.signal'],
      ['answer', (r: Rig) => r.report('silent'), 'c.warn'],
      ['lock', (r: Rig) => { r.w.radar = { state: 'lock', transmitting: true }; }, 'c.fire'],
    ] as [Stage, (r: Rig) => void, string][]) {
      const r = Rig.at(before);
      r.i.inside = false;
      act(r);
      expect(r.run(40).heard, line).not.toContain(line);
      r.i.inside = true;
      expect(r.run(3).heard, line).toContain(line);
    }
  });

  it('fall back and lock wait for the distance and for the radar', () => {
    const r = Rig.at('fallBack');
    expect(r.behind(2200).run(30).m.stage).toBe('fallBack');
    r.behind(2400).run(8);
    r.w.radar = { state: 'search', transmitting: true };
    expect(r.run(30).m.stage).toBe('lock');
    expect(r.m.remarks.size).toBe(0);
  });

  it('a miss: fire again with the second missile', () => {
    const r = Rig.at('hit');
    r.w.impact = null;
    expect(r.run(6).m.stage).toBe('fire');
    expect(r.heard.at(-1)).toBe('c.again');
    r.w.missiles = 0; r.w.impact = 5; r.run(1);
    expect(r.m.stage).toBe('hit');
    expect(r.hit().run(15).m).toMatchObject({ stage: 'home', outcome: 'destroyed', failure: null });
  });

  it('repeats an order that is not followed, a few times and not without end', () => {
    for (const [stage, line] of [['identify', 'c.identify'], ['signal', 'c.signal'], ['warning', 'c.warn'], ['fallBack', 'c.back'], ['lock', 'c.lock'], ['fire', 'c.fire']] as [Stage, string][]) {
      const r = Rig.at(stage).run(900);
      expect(r.m.stage).toBe(stage);
      expect(r.count(line), line).toBe(1 + D.repeat.times);
    }
  });

  it('radar on before the order: told off a few times and noted; the cues stay with the order', () => {
    const r = Rig.at('climb');
    r.w.radar = { state: 'search', transmitting: true };
    r.run(200);
    expect(r.count('c.radarOff')).toBe(D.repeat.times);
    expect([...r.m.remarks]).toEqual(['radarEarly']);
    expect(r.m.firing).toBe(false);
  });

  it('leads the cues: out to the side for the burst, back for the shot', () => {
    const seen = (['climb', 'identify', 'answer', 'warning', 'fallBack', 'lock', 'fire', 'hit', 'home'] as Stage[]).map((s) => { const { m } = Rig.at(s); return [s, m.aside, m.firing]; });
    expect(seen.filter((s) => s[1]).map((s) => s[0])).toEqual(['warning']);
    expect(seen.filter((s) => s[2]).map((s) => s[0])).toEqual(['fallBack', 'lock', 'fire', 'hit']);
  });

  it('nothing goes on after a crash', () => {
    const r = Rig.at('identify');
    r.a.crashed = 'sea';
    const n = r.heard.length;
    expect(r.behind(300).run(200).m.stage).toBe('identify');
    expect(r.heard).toHaveLength(n);
    expect(r.m.menu(true)).toEqual([]);
  });
});

describe('failures', () => {
  /** Nothing is ordered any more, the cues are gone, and the way home is open. */
  const failed = (r: Rig, why: Failure, line?: string): void => {
    expect(r.m).toMatchObject({ failure: why, stage: 'home', ended: false });
    expect(r.i.phase).toBe('over');
    if (line) expect(r.count(line), line).toBe(1);
    const n = r.heard.length;
    r.run(400);
    expect(r.heard).toHaveLength(n);
    expect(r.m.firing || r.m.aside).toBe(false);
    expect(r.shutDown().m).toMatchObject({ failure: why, ended: true });
    expect(r.debrief).toMatchObject({ mark: 2, verdict: 'Failed', success: false });
  };

  it('not in the air: hurried once after 15 minutes, called off after 20, and the debrief at once', () => {
    const r = new Rig();
    r.radio.powered = false; // both are heard in a dark cockpit
    r.run(D.takeOff.hurry_s - 1);
    expect(r.heard).toEqual(['g.alert']);
    r.run(3);
    expect(r.heard).toEqual(['g.alert', 'g.hurry']);
    r.run(D.takeOff.limit_s - D.takeOff.hurry_s - 5);
    expect(r.m.failure).toBeNull();
    expect(r.heard).toHaveLength(2);
    r.run(4);
    expect(r.m).toMatchObject({ failure: 'tooLate', ended: false });
    expect(r.run(D.debrief.cancelled_s + 1).m.ended).toBe(true);
    expect(r.heard).toEqual(['g.alert', 'g.hurry', 'g.tooLate']);
    expect(r.debrief).toMatchObject({ mark: 2, result: 'Take-off too late' });
    expect([D.takeOff.hurry_s, D.takeOff.limit_s]).toEqual([15 * 60, 20 * 60]);
  });

  it('the limit ends with the take-off', () => {
    const r = new Rig().run(D.takeOff.limit_s - 5);
    r.i.phase = 'handover';
    expect(r.run(1000).m.failure).toBeNull();
  });

  it('a crash at any time, also on the way home: the debrief a few seconds later', () => {
    for (const s of ['start', 'identify', 'home'] as Stage[]) {
      const r = Rig.at(s);
      r.a.crashed = 'Crashed into the water';
      expect(r.run(1).m).toMatchObject({ failure: 'crash', ended: false });
      expect(r.run(D.debrief.crash_s).m.ended).toBe(true);
      expect(r.debrief).toMatchObject({ mark: 2, result: 'Aircraft lost', remarks: ['Crashed into the water.'] });
    }
  });

  it('the target leaves', () => {
    const r = Rig.at('identify');
    r.i.phase = 'over';
    expect(r.run(1).m.outcome).toBe('gone');
    failed(r, 'gone');
  });

  it('a missile before the order: also when it hits, and nobody praises it', () => {
    for (const hits of [false, true]) {
      const r = Rig.at('lock');
      r.w.missiles = 1; r.w.impact = 5; r.run(8);
      if (hits) { r.hit(); r.run(5); }
      expect(r.m.outcome).toBe(hits ? 'destroyed' : null);
      expect([...r.m.remarks]).toEqual(['launchEarly']);
      failed(r, 'noOrder', 'c.noOrder');
      expect(r.heard).not.toContain('c.home');
      expect(r.debrief.course.find(([l]) => l === 'Target hit')![1] === '—').toBe(!hits);
    }
  });

  it('a burst that hits the target before the order to destroy it, whether one was ordered or not', () => {
    for (const s of ['identify', 'warning', 'lock'] as Stage[]) {
      const r = Rig.at(s).burst(3).run(8);
      expect(r.m.remarks.has('burstAtTarget')).toBe(true);
      failed(r, 'hitTarget', 'c.hitTarget');
    }
  });

  it('after the order to destroy it, the cannon may hit it', () => {
    const r = Rig.at('fire').burst(3).run(8);
    expect(r.m).toMatchObject({ stage: 'fire', failure: null });
    expect(r.m.remarks.size).toBe(0);
  });

  it('both missiles gone without a hit', () => {
    const r = Rig.at('hit');
    r.w.missiles = 0; r.run(1);
    expect(r.m.failure).toBeNull(); // both still on their way
    r.w.impact = null; r.run(8);
    failed(r, 'empty', 'c.empty');
  });

  it('the first one counts, whatever follows', () => {
    const r = Rig.at('identify').burst(2).run(8);
    r.w.missiles = 0; r.run(8);
    r.a.crashed = 'Hard landing: gear collapsed';
    r.run(D.debrief.crash_s + 1);
    expect(r.m).toMatchObject({ failure: 'hitTarget', ended: true });
    expect(r.count('c.noOrder')).toBe(0);
    expect(r.debrief.remarks.at(-1)).toBe('Hard landing: gear collapsed.');
  });
});

describe('debrief', () => {
  it('a flight without a mistake: 5, and every figure from the flight', () => {
    const r = Rig.at('home').shutDown();
    expect(r.m.ended).toBe(true);
    const d = r.debrief;
    expect(d).toMatchObject({ success: true, mark: 5, verdict: 'Excellent', result: 'Target destroyed', remarks: [] });
    expect(d.course.every(([, v]) => /^\d+:\d\d$/.test(v))).toBe(true);
    const s = d.course.map(([, v]) => v.split(':').reduce((n, x) => n * 60 + Number(x), 0));
    expect(s).toEqual([...s].sort((a, b) => a - b));
    expect(Object.fromEntries(d.discipline)).toEqual({ 'Radar silence': 'Kept', 'Warning burst': 'On order, clear', Launch: 'On order', 'Time to border': '4:56' });
    expect(Object.fromEntries(d.figures)).toEqual({ 'Missiles used': '1 of 2', 'Rounds used': '24 of 150', 'Fuel left': '1,850 kg', Touchdown: '271 km/h, 2.0 m/s' });
  });

  it('one mark less for each noted mistake', () => {
    const play = (radar: boolean, burst: boolean): Debrief => {
      const r = Rig.at('identify');
      if (radar) { r.w.radar.transmitting = true; r.run(1); r.w.radar.transmitting = false; }
      if (burst) r.burst();
      return r.hit().shutDown().debrief;
    };
    expect([play(false, false), play(true, false), play(false, true), play(true, true)].map((d) => [d.mark, d.verdict])).toEqual([[5, 'Excellent'], [4, 'Good'], [4, 'Good'], [3, 'Satisfactory']]);
    expect(play(true, true).remarks).toEqual(['Radar on before the order.', 'Burst fired before the order.']);
    expect(play(true, true).discipline.slice(0, 2)).toEqual([['Radar silence', 'Broken'], ['Warning burst', 'Without an order']]);
  });

  it('a stage that was not reached has a dash', () => {
    const r = new Rig().run(D.takeOff.limit_s + 10);
    expect([...r.debrief.course, ...r.debrief.discipline].every(([, v]) => v === '—')).toBe(true);
    expect([clock(undefined), clock(Infinity), clock(0), clock(624.9), clock(2858)]).toEqual(['—', '—', '0:00', '10:24', '47:38']);
  });

  it('waits for the rest of the shutdown, but not for ever', () => {
    const r = Rig.at('home');
    r.sim.onStand = true; r.a.engines.forEach((e) => (e.state = 'off'));
    expect(r.run(D.debrief.leftOn_s - 5).m).toMatchObject({ stage: 'done', ended: false });
    expect(r.run(D.debrief.shutdown_s + 10).m.ended).toBe(true);
  });

  it('two photographs: at the report, and a second after the hit; none without the moment', () => {
    expect(Rig.at('identify').m.photos).toEqual([]);
    const r = Rig.at('fire');
    expect(r.m.photos.map((p) => p.id)).toEqual(['identified']);
    expect(clock(r.m.photos[0]!.time)).toBe(clock(r.m.began.signal));
    r.w.missiles = 1; r.w.impact = 5; r.run(1);
    expect(r.hit().run(0.9).m.photos).toHaveLength(1);
    expect(r.run(0.3).m.photos.map((p) => p.id)).toEqual(['identified', 'hit']);
    expect(r.run(20).m.photos).toHaveLength(2);
    expect(r.m.photos[1]!.time).toBe(r.m.times.hit);
  });
});

describe('radio menu and subtitles', () => {
  it('offers the reports from the contact to the burst; only the one that is due can be chosen', () => {
    expect(Rig.at('climb').m.menu(true)).toEqual([]);
    expect(Rig.at('fallBack').m.menu(true)).toEqual([]);
    const on = (s: Stage, act: (r: Rig) => void = () => {}, powered = true) => { const r = Rig.at(s); act(r); return r.m.menu(powered).filter((i) => i.enabled).map((i) => i.id); };
    expect(Rig.at('identify').m.menu(true).map((i) => i.id)).toEqual(['identified', 'call', 'silent', 'burst']);
    expect(on('identify')).toEqual([]);
    expect(on('identify', (r) => r.behind(300).run(11))).toEqual(['identified']);
    expect(on('signal')).toEqual(['call']);
    expect(on('answer')).toEqual(['silent']);
    expect(on('answer', () => {}, false)).toEqual([]);
    expect(on('warning', (r) => r.burst())).toEqual(['burst']);
  });

  it('the orders have a recording, so that subtitles off hides them; a line without one would still be shown', () => {
    const c = new RadioChannel();
    c.say({ id: 'c.fire' }); c.step(0.01);
    expect(c.current!.clip.file).toBe('c.fire.1.mp3');
    expect(subtitle(c.current, 'en')!.lines).toEqual(['521, destroy the target!']);
    expect(subtitle(c.current, 'off')).toBeNull();
    const silent = { ...c.current!, clip: { file: '', seconds: 2 } };
    expect(subtitle(silent, 'off')!.lines).toEqual(['521, destroy the target!']);
  });
});

describe('checklist', () => {
  it('has the intercept between take-off and landing, and nothing else is different', () => {
    expect(MISSION_CHECKLIST.phases.map((p) => p.id)).toEqual(['prep', 'start', 'afterStart', 'taxi', 'takeoff', 'intercept', 'landing', 'shutdown']);
    expect(MISSION_CHECKLIST.steps.filter((s) => s.phase !== 'intercept')).toEqual(NIGHT_CHECKLIST.steps);
    const phases = MISSION_CHECKLIST.steps.map((s) => s.phase);
    expect(phases.indexOf('intercept')).toBe(phases.lastIndexOf('takeoff') + 1);
    expect(phases.lastIndexOf('intercept')).toBe(phases.indexOf('landing') - 1);
  });

  it('goes on to the landing when the mission ends early', () => {
    const r = Rig.at('identify');
    r.i.phase = 'over'; r.run(1);
    const root = { sw: { acs: 1, weapon: 1 }, sys: { events: new Map<string, number>() }, ac: {}, sim: {}, gc: {}, mission: r.m };
    const read = (path: string): unknown => path.split('.').reduce<unknown>((v, k) => (v as Record<string, unknown>)[k], root);
    for (const s of MISSION_CHECKLIST.steps.filter((x) => x.phase === 'intercept')) for (const [path, , want] of s.done) expect(read(path), s.id).toBe(want);
  });
});

describe('in a flight', () => {
  const session = () => new FlightSession(new Simulation(MIG29A, MAP, heightAt, 'cold'));
  const run = (s: FlightSession, seconds: number, each: () => void = () => {}) => { for (let i = 0; i < seconds / SIM_DT; i++) { s.step(SIM_DT); each(); } };

  it('the alert sounds in the dark cockpit, and the target waits for the take-off', () => {
    const s = session(), heard = new Set<string>();
    s.begin(MISSION.options, 3);
    run(s, 15, () => { if (s.radio.speaking) heard.add(s.radio.speaking.phrase.id); });
    expect([...heard]).toEqual(['g.alert']);
    expect(s.radio.powered).toBe(false);
    expect(s.mission!.stage).toBe('start');
    expect(s.intercept!.intruder.time).toBe(0);
    expect(s.checklist.data).toBe(MISSION_CHECKLIST);
    const old = s.mission!;
    s.sim.aircraft.crashed = 'Crashed into the water';
    run(s, D.debrief.crash_s + 0.5);
    expect(old).toMatchObject({ failure: 'crash', ended: true });
    s.begin(MISSION.options, 4); // "Fly again"
    expect(s.mission).not.toBe(old);
    expect(s.mission).toMatchObject({ stage: 'alert', failure: null, ended: false, outcome: null, photos: [], times: {} });
    expect(s.mission!.remarks.size).toBe(0);
    expect(s.sim.aircraft.crashed).toBeNull();
    s.restart();
    expect(s.mission!.stage).toBe('alert');
    s.leave();
    expect(s.mission).toBeNull();
  });

  it('Sandbox and trials have no mission', () => {
    const s = session();
    for (const o of [DEFAULT_OPTIONS, ...TRIALS.map((t) => t.options)]) {
      s.begin(o, 3);
      expect(s.mission).toBeNull();
      expect(s.radio.menu().some((r) => r.group === 'command')).toBe(false);
      expect(s.checklist.data).not.toBe(MISSION_CHECKLIST);
    }
  });
});
