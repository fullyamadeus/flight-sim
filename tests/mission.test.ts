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
import { Mission, type Stage } from '../src/intercept/Mission';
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
  readonly a = { crashed: null as string | null, position: new Vector3(0, 10_000, 5000), orientation: new Quaternion(), roll: 0, bank: () => (this.a.roll * Math.PI) / 180, engines: [{ state: 'running' }, { state: 'running' }] };
  readonly sim = { aircraft: this.a, startKind: 'cold', onStand: false };
  readonly i = { phase: 'waiting', destroyed: false, inside: true, intruder: { position: new Vector3(0, 10_000, 0), velocity: new Vector3(0, 0, -195) } };
  readonly w = { missiles: 2, impact: null as number | null, radar: { state: 'silent', transmitting: false }, cannon: { firing: false, bursts: [] as { rounds: number; atTarget: number }[] } };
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
      ['home', () => { r.w.impact = null; r.i.destroyed = true; r.i.phase = 'over'; r.run(15); }],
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
    expect(r.m.remarks.has('burstAtTarget')).toBe(true);
    r.burst();
    expect(r.m.due).toBe('burst');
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

  it('a miss: fire again with the second missile; without one it ends when the target has left', () => {
    const r = Rig.at('hit');
    r.w.impact = null;
    expect(r.run(6).m.stage).toBe('fire');
    expect(r.heard.at(-1)).toBe('c.again');
    r.w.missiles = 0; r.w.impact = 5; r.run(1);
    expect(r.m.stage).toBe('hit');
    r.w.impact = null;
    expect(r.run(60).m.stage).toBe('hit');
    r.i.phase = 'over';
    expect(r.run(1).m).toMatchObject({ stage: 'home', outcome: 'gone' });
  });

  it('a missile without the order is noted, and nobody praises the hit', () => {
    const r = Rig.at('identify');
    r.w.missiles = 1; r.run(1);
    r.i.destroyed = true; r.i.phase = 'over'; r.run(20);
    expect(r.m).toMatchObject({ stage: 'home', outcome: 'destroyed' });
    expect([...r.m.remarks]).toEqual(['launchEarly']);
    expect(r.heard).toContain('p.int.destroyed');
    expect(r.heard).not.toContain('c.home');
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
