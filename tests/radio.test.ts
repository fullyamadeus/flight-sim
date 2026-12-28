import { describe, expect, it } from 'vitest';
import { GroundControl, type RadioState } from '../src/radio/GroundControl';
import type { StartKind } from '../src/sim/Simulation';
import { COCKPIT } from '../src/data/cockpit';
import { RadioChannel } from '../src/radio/RadioChannel';
import { CLIPS, PHRASES } from '../src/radio/phrases';
import { PHRASE_TIME } from '../src/sim/sys/warnings';
import { subtitle } from '../src/radio/subtitle';

const DT = 1 / 120;
const parked: RadioState = {
  weather: 'clear', radioPowered: true, starting: false, enginesRunning: 0, chocksIn: true,
  onGround: true, onRunway: false, onStand: true, gearDown: true, groundSpeed_mps: 0, verticalSpeed_mps: 0,
  heightAboveGround_m: 0, distanceToAirfield_m: 500, onFinal: false, zone: null, zoneAhead: null, crashed: false,
  radar: { toAim_m: 0, right_m: 0, height_m: 0, verticalSpeed_mps: 0, heading_deg: 71, track_deg: 71 },
};
const flying: Partial<RadioState> = {
  onGround: false, onRunway: false, onStand: false, enginesRunning: 2, chocksIn: false, gearDown: false,
  groundSpeed_mps: 200, heightAboveGround_m: 2000, distanceToAirfield_m: 15_000,
};

class Rig {
  gc: GroundControl;
  s: RadioState;
  heard: string[] = [];
  private last = 0;
  constructor(start: StartKind = 'cold', s: Partial<RadioState> = {}) {
    this.gc = new GroundControl(start, 71);
    this.s = { ...parked, ...s };
    this.run(DT);
  }
  run(seconds: number, change: Partial<RadioState> = {}): string[] {
    Object.assign(this.s, change);
    const from = this.heard.length;
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      this.gc.step(DT, this.s);
      const c = this.gc.channel.current;
      if (c && c.serial !== this.last) { this.last = c.serial; this.heard.push(c.phrase.id); }
    }
    return this.heard.slice(from);
  }
}

const files = Object.keys(import.meta.glob('../data/radio/audio/*.mp3')).map((f) => f.split('/').pop());

describe('phrase file', () => {
  it('has both texts and an existing clip for every line', () => {
    for (const p of PHRASES.values()) {
      expect(p.ru, p.id).toMatch(/[а-яё]/i);
      expect(p.en, p.id).toMatch(p.id === 'g.par.call' ? /^521/ : /[a-z]/i); // the call sign alone
      // The talk-down (M6.1) is not recorded yet: until then those lines are subtitles only.
      if (/^[gp]\.par\./.test(p.id) || p.id === 'p.par') continue;
      expect(CLIPS[p.id]?.length, p.id).toBeGreaterThan(0);
      for (const c of CLIPS[p.id]) {
        expect(c.seconds).toBeGreaterThan(0.5);
        expect(files).toContain(c.file);
      }
    }
    for (const id of Object.keys(CLIPS)) expect(PHRASES.has(id), id).toBe(true);
    expect(files.length).toBe(Object.values(CLIPS).flat().length);
  });
  it('has every voice warning of the cockpit with the same words, short enough for the warning unit', () => {
    const all = [...COCKPIT.warnings.flatMap((w) => (w.voice ? [[w.id, w.voice] as const] : [])), ...Object.entries(COCKPIT.voice)];
    expect(all.length).toBeGreaterThan(10);
    for (const [id, t] of all) {
      expect(PHRASES.get(`w.${id}`), id).toMatchObject(t);
      expect(CLIPS[`w.${id}`][0].seconds, id).toBeLessThan(PHRASE_TIME + 0.05);
    }
  });
});

describe('channel', () => {
  it('never overlaps and keeps an exchange together', () => {
    const c = new RadioChannel();
    const order: string[] = [];
    c.say({ id: 'p.start' }, { id: 'g.start.1' }, { id: 'p.start.rb' });
    c.say({ id: 'g.airborne' });
    let last = 0;
    for (let i = 0; i < 20 / DT; i++) {
      c.step(DT);
      if (c.current && c.current.serial !== last) { last = c.current.serial; order.push(c.current.phrase.id); }
    }
    expect(order).toEqual(['p.start', 'g.start.1', 'p.start.rb', 'g.airborne']);
  });
  it('lets an urgent line interrupt, and a warning interrupt that', () => {
    const c = new RadioChannel();
    c.say({ id: 'g.landed' });
    c.step(DT); c.step(1);
    c.say({ id: 'g.gear' });
    c.step(0.2);
    expect(c.current?.phrase.id).toBe('g.gear');
    c.say({ id: 'w.gear' });
    c.step(0.2);
    expect(c.current?.phrase.id).toBe('w.gear');
  });
  it('drops a line that waited too long', () => {
    const c = new RadioChannel();
    c.say({ id: 'g.border.in.FRG' });
    c.step(DT);
    c.say({ id: 'g.goaround' });
    for (let i = 0; i < 12 / DT; i++) { c.step(DT); expect(c.current?.phrase.id).not.toBe('g.goaround'); }
  });
  it('repeats of one phrase get a new serial and another take', () => {
    const c = new RadioChannel();
    c.say({ id: 'p.power.on' }); c.step(DT);
    const a = c.current!;
    for (let i = 0; i < 6 / DT; i++) c.step(DT);
    c.say({ id: 'p.power.on' }); c.step(DT);
    expect(c.current!.serial).toBeGreaterThan(a.serial);
    expect(c.current!.clip.file).not.toBe(a.clip.file);
  });
});

describe('ground crew', () => {
  it('all four requests are answered with a copy, then a report', () => {
    for (const [a, id] of [['powerOn', 'power.on'], ['powerOff', 'power.off'], ['chocksIn', 'chocks.in'], ['chocksOut', 'chocks.out']] as const) {
      const r = new Rig('cold', { radioPowered: false });
      r.gc.askedCrew(a, 'ack');
      r.run(4);
      r.gc.crewReports(a);
      r.run(20);
      expect(r.heard).toEqual([`p.${id}`, `g.${id}.ack.1`, `g.${id}.done`]);
    }
  });
  it('gives the reason of a refusal', () => {
    for (const [why, said] of [['engines', 'g.no.rpm'], ['moving', 'g.no.moving'], ['already', 'g.no.already'], ['busy', 'g.no.busy']] as const) {
      const r = new Rig();
      r.gc.askedCrew('chocksOut', why);
      expect(r.run(15)).toEqual(['p.chocks.out', said]);
    }
  });
});

describe('tower', () => {
  it('needs radio power, and the menu shows it', () => {
    const r = new Rig('cold', { radioPowered: false });
    r.gc.requestTower('start');
    expect(r.run(10)).toEqual([]);
    expect(r.gc.menu().filter((i) => i.enabled).map((i) => i.id)).toEqual(['powerOn', 'powerOff', 'chocksIn', 'chocksOut']);
  });
  it('clears start, taxi, take-off and landing on one flight', () => {
    const r = new Rig();
    r.gc.requestTower('start');
    expect(r.run(15)).toEqual(['p.start', 'g.start.1', 'p.start.rb']);
    r.run(DT, { enginesRunning: 2, chocksIn: false });
    r.gc.requestTower('taxi');
    expect(r.run(15)).toEqual(['p.taxi', 'g.taxi.1', 'p.taxi.rb']);
    r.run(DT, { onRunway: true, onStand: false, weather: 'rain' });
    r.gc.requestTower('takeoff');
    expect(r.run(20)).toEqual(['p.takeoff', 'g.takeoff.rain', 'p.takeoff.rb']);
    expect(r.run(20, flying)).toEqual(['g.airborne']);
    r.gc.requestTower('land');
    expect(r.run(20)).toEqual(['p.land', 'g.land.rain', 'p.land.rb']);
    expect(r.run(15, { gearDown: true, onFinal: true, verticalSpeed_mps: -3, heightAboveGround_m: 100, distanceToAirfield_m: 2000 })).toEqual([]);
    expect(r.run(3, { onGround: true, onRunway: true, groundSpeed_mps: 60, heightAboveGround_m: 0, verticalSpeed_mps: 0 })).toEqual([]);
    expect(r.run(15, { groundSpeed_mps: 20 })).toEqual(['g.landed']);
    expect(r.run(15, { onRunway: false, onStand: true, groundSpeed_mps: 0, enginesRunning: 0 })).toEqual(['g.home']);
    expect(r.run(60)).toEqual([]);
  });
  it('refuses what cannot work', () => {
    const r = new Rig();
    r.gc.requestTower('taxi');
    expect(r.run(15)).toEqual(['p.taxi', 'g.taxi.engines']);
    r.run(DT, { enginesRunning: 2 });
    r.gc.requestTower('taxi');
    expect(r.run(15)).toEqual(['p.taxi', 'g.taxi.chocks']);
    r.gc.requestTower('takeoff');
    expect(r.run(15)).toEqual(['p.takeoff', 'g.takeoff.runway']);
  });
  it('remarks on a take-off and a landing without clearance', () => {
    const r = new Rig('apron', { enginesRunning: 2 });
    expect(r.run(15, flying)).toEqual(['g.noclear.takeoff']);
    expect(r.run(15, { onGround: true, groundSpeed_mps: 20, gearDown: true, distanceToAirfield_m: 800 })).toEqual(['g.noclear.land']);
  });
  it('clears a start on the runway by itself; an airborne start is silent', () => {
    const r = new Rig('runway', { onRunway: true, enginesRunning: 2, chocksIn: false });
    expect(r.run(20)).toEqual(['g.takeoff.clear', 'p.takeoff.rb']);
    expect(r.run(15, flying)).toEqual(['g.airborne']);
    expect(new Rig('airborne', flying).run(30)).toEqual([]);
  });
  it('says nothing about a landing away from the airfield', () => {
    const r = new Rig('airborne', { ...flying, distanceToAirfield_m: 40_000 });
    expect(r.run(15, { onGround: true, groundSpeed_mps: 5 })).toEqual([]);
  });
  it('a hop on the runway is not a take-off', () => {
    const r = new Rig('apron', { enginesRunning: 2 });
    r.run(3, { onGround: false });
    expect(r.run(10, { onGround: true })).toEqual([]);
  });
  it('says the last call again', () => {
    const r = new Rig();
    r.gc.requestTower('again');
    expect(r.run(12)).toEqual(['p.again', 'g.again.none']);
    r.gc.requestTower('check');
    r.run(12);
    r.gc.requestTower('again');
    expect(r.run(12)).toEqual(['p.again', 'g.check.1']);
  });
  it('sends a distant pilot closer before the landing clearance', () => {
    const r = new Rig('airborne', { ...flying, distanceToAirfield_m: 90_000 });
    r.gc.requestTower('land');
    expect(r.run(15)).toEqual(['p.land', 'g.land.far']);
  });
});

describe('unasked calls', () => {
  it('warns of the gear on final, then sends the pilot around', () => {
    const r = new Rig('airborne', flying);
    expect(r.run(8, { onFinal: true, verticalSpeed_mps: -4, heightAboveGround_m: 250, distanceToAirfield_m: 4000 })).toEqual(['g.gear']);
    expect(r.run(12, { heightAboveGround_m: 80, distanceToAirfield_m: 1200 })).toEqual(['g.goaround', 'p.goaround.rb']);
  });
  it('does not warn of the gear in a low pass that climbs or with the gear down', () => {
    const low = { ...flying, onFinal: true, heightAboveGround_m: 100, distanceToAirfield_m: 3000 };
    expect(new Rig('airborne', { ...low, verticalSpeed_mps: 5 }).run(10)).toEqual([]);
    expect(new Rig('airborne', { ...low, verticalSpeed_mps: -4, gearDown: true }).run(10)).toEqual([]);
  });
  it('warns before and on entering foreign airspace, repeats, and confirms the exit', () => {
    const r = new Rig('airborne', flying);
    expect(r.run(20, { zoneAhead: 'SWE' })).toEqual(['g.border.near.SWE', 'p.border.rb']);
    expect(r.run(20, { zone: 'SWE' })).toEqual(['g.border.in.SWE']);
    expect(r.run(40)).toEqual(['g.border.in.SWE']);
    expect(r.run(20, { zone: null, zoneAhead: null })).toEqual(['g.border.out']);
  });
  it('a wandering track does not repeat the warning', () => {
    const r = new Rig('airborne', flying);
    r.run(15, { zoneAhead: 'POL' });
    for (let i = 0; i < 5; i++) {
      expect(r.run(3, { zoneAhead: null })).toEqual([]);
      expect(r.run(3, { zoneAhead: 'POL' })).toEqual([]);
    }
  });
  it('calls a crashed aircraft once and offers no menu', () => {
    const r = new Rig('airborne', flying);
    r.gc.requestTower('check');
    r.run(1);
    expect(r.run(40, { crashed: true, radioPowered: false })).toEqual(['g.crash']);
    expect(r.gc.menu()).toEqual([]);
  });
  it('a voice warning interrupts the controller, who then says it again, but only once', () => {
    const r = new Rig();
    r.gc.requestTower('check');
    r.run(4.5);
    r.gc.warn('gear');
    expect(r.run(2.5)).toEqual(['w.gear', 'g.check.1']);
    r.gc.warn('gear');
    expect(r.run(12)).toEqual(['w.gear']);
  });
});

describe('subtitles', () => {
  it('English by default, Russian, both or none', () => {
    const c = new RadioChannel();
    c.say({ id: 'g.start.1' }); c.step(DT);
    expect(subtitle(c.current, 'en')).toEqual({ speaker: 'Ground control', lines: ['521, cleared to start.'] });
    expect(subtitle(c.current, 'ru')!.lines).toEqual(['521-й, запуск разрешаю.']);
    expect(subtitle(c.current, 'both')!.lines).toHaveLength(2);
    expect(subtitle(c.current, 'off')).toBeNull();
  });
});

describe('for the checklist', () => {
  it('a call counts when it was answered, not when it was refused', () => {
    const r = new Rig();
    r.gc.requestTower('taxi');
    r.run(12);
    expect(r.gc.did).toEqual({ check: false, start: false, taxi: false, takeoff: false, land: false });
    r.gc.requestTower('check');
    r.run(12);
    expect(r.gc.did.check).toBe(true);
    r.gc.requestTower('start');
    r.run(3);
    expect(r.gc.did.start).toBe(false);
    r.run(5);
    expect(r.gc.did.start).toBe(true);
  });
  it('a silent pilot is never held up: every call ticks itself off once the flight has gone past it', () => {
    const r = new Rig('cold', { radioPowered: false });
    r.run(1, { starting: true });
    expect(r.gc.did).toMatchObject({ check: true, start: true, taxi: false });
    r.run(1, { enginesRunning: 2, chocksIn: false, onStand: false, groundSpeed_mps: 5 });
    expect(r.gc.did).toMatchObject({ taxi: true, takeoff: false });
    r.run(1, { onRunway: true, groundSpeed_mps: 40 });
    expect(r.gc.did).toMatchObject({ takeoff: true, land: false });
    r.run(10, flying);
    r.run(1, { onGround: true, groundSpeed_mps: 10 });
    expect(r.gc.did.land).toBe(true);
  });
});
