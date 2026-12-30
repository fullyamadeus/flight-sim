import { describe, expect, it } from 'vitest';
import { FlightSession, SIM_DT } from '../src/app/FlightSession';
import { CHOICES, DEFAULT_OPTIONS, choose, loadOptions, optionsFromAddress, saveOptions, type FlightOptions, type OptionGroup } from '../src/app/sandbox';
import { MIG29A } from '../src/data/aircraft';
import { MAP } from '../src/data/map';
import type { TimeOfDay } from '../src/data/timeOfDay';
import type { Weather } from '../src/data/weather';
import { Instruments } from '../src/render/cockpit/instruments';
import { Simulation, type StartKind } from '../src/sim/Simulation';
import { PageStack } from '../src/ui/menu/PageStack';
import { heightAt } from '../src/world/heightfield';
import before from './fixtures/starts-before-m4.4b.json';
import { rounded, snapshot } from './snapshot';

const STARTS: StartKind[] = ['cold', 'apron', 'runway', 'airborne'];
const session = () => new FlightSession(new Simulation(MIG29A, MAP, heightAt, 'cold'));
const options = (start: StartKind): FlightOptions => ({ ...DEFAULT_OPTIONS, start });
const fly = (s: FlightSession, seconds: number, until: () => boolean = () => false) => {
  for (let i = 0; i < seconds / SIM_DT && !until(); i++) s.step(SIM_DT);
};

/** State that did not exist when the fixture was written: the air mass the tyres that hold on in wind (M4.5b), and the weapons (M6.3b). All of it rests in clear weather without weapons. */
const NEW = ['weather', 'flowShare', 'hold', 'startWeather', 'seed', 'stores', 'radarMode', 'radarLock'];
const old = (sim: Simulation) => rounded(snapshot(sim, NEW));

/** The one thing changed on purpose since the fixture, in M4.5a: the course arrow starts along runway 07 instead of at 0. */
const course = { 'aircraft.sys.sw.pos.hsiCourse': String(MAP.runway.heading_deg) };

describe('starts from the menu', () => {
  // The fixture was written by the code before the menu existed (commit 99fc530).
  it.each(STARTS)('%s gives the same state as before M4.4b, at once and after 10 s', (start) => {
    const s = session();
    s.begin(options(start));
    expect(old(s.sim)).toEqual({ ...before[start].start, ...course });
    fly(s, 10);
    expect(old(s.sim)).toEqual({ ...before[start].after10s, ...course });
  });

  it('depends on the weather and its seed: the same seed gives the same flight, each new flight gets another', () => {
    const run = (weather: Weather, seed?: number) => {
      const s = session();
      s.begin({ ...options('airborne'), weather }, seed);
      fly(s, 5);
      return snapshot(s.sim);
    };
    expect(run('clear', 1)).toEqual(run('clear', 2));
    expect(run('storm', 7)).toEqual(run('storm', 7));
    expect(run('storm', 7)).not.toEqual(run('storm', 8));
    expect(run('storm')).not.toEqual(run('storm'));
    expect(run('storm', 7)['aircraft.position.x']).not.toEqual(run('clear')['aircraft.position.x']);
  });

  it('begins with lights on in rain and storm by day, except cold and dark', () => {
    for (const weather of ['clear', 'scattered', 'overcast', 'rain', 'storm'] as const) for (const start of STARTS) {
      const s = session();
      s.begin({ ...options(start), weather });
      const lit = (weather === 'rain' || weather === 'storm') && start !== 'cold';
      expect(s.sim.aircraft.sys.sw.get('floodLights') === 0.3, `${weather} ${start}`).toBe(lit);
    }
  });

  it('is dry and still again after a flight in the storm', () => {
    const s = session();
    s.begin({ ...options('airborne'), weather: 'storm' });
    fly(s, 3);
    s.leave();
    expect(snapshot(s.sim)).toEqual(snapshot(session().sim));
  });

  it('a scripted flight gives identical results at all four times of day, with the same switch positions', () => {
    const run = (time: TimeOfDay) => {
      const s = session();
      s.begin({ ...options('runway'), time });
      const { sw } = s.sim.aircraft.sys;
      for (const [id, v] of Object.entries({ instLights: 0.5, floodLights: 0.2, panelLights: 0.5, navLights: 1, landLights: 2 })) sw.pos[id] = v;
      s.sim.aircraft.sys.events.clear();
      s.keyboard.keyDown('KeyR');
      fly(s, 3);
      s.keyboard.keyUp('KeyR');
      fly(s, 14);
      s.keyboard.keyDown('KeyS');
      fly(s, 3);
      s.keyboard.keyUp('KeyS');
      s.keyboard.keyDown('KeyD');
      fly(s, 5);
      return snapshot(s.sim);
    };
    const day = run('day');
    expect(Number(day['time'])).toBeCloseTo(25, 5);
    for (const t of ['dawn', 'dusk', 'night'] as const) expect(run(t), t).toEqual(day);
  });
});

/** A flight that leaves as much behind as possible, ended by a crash. */
function wreck(s: FlightSession): void {
  s.begin(options('cold'));
  s.sim.crew.request('powerOn', s.sim.aircraft);
  fly(s, 12);
  s.begin(options('airborne'));
  const { keyboard: kb, input } = s;
  const { sys } = s.sim.aircraft;
  for (const id of ['canopy', 'floodLights', 'hsiCourse', 'altSet']) sys.sw.step(id, 1);
  s.clicker.press(sys.sw.def('lampTest'), 1);
  input.mouse.enabled = true;
  input.moveMouse(0.4, 0.3);
  for (const k of ['KeyR', 'BracketRight', 'KeyE', 'KeyX', 'KeyV', 'KeyG']) kb.keyDown(k);
  s.checklist.skip();
  fly(s, 3);
  kb.keyDown('KeyW');
  s.advance(0.013);
  fly(s, 120, () => s.sim.aircraft.crashed !== null);
  s.checklist.update(s.root());
  kb.keyDown('KeyO');
  s.paused = true;
  expect(s.sim.aircraft.crashed).not.toBeNull();
}

describe('back to the menu', () => {
  it('after a crash, a cold start is a fresh cold start, and so are its next 10 s', () => {
    const used = session();
    wreck(used);
    used.leave();
    expect(used.flying).toBe(false);
    used.input.mouse.enabled = false; // a setting, not a part of the flight
    used.begin(options('cold'));
    const fresh = session();
    fresh.begin(options('cold'));
    expect(snapshot(used)).toEqual(snapshot(fresh));
    for (const s of [used, fresh]) {
      s.sim.crew.request('powerOn', s.sim.aircraft);
      fly(s, 10);
    }
    expect(snapshot(used)).toEqual(snapshot(fresh));
  });

  it('shows the parked aircraft again, and restart repeats the same start', () => {
    const used = session();
    wreck(used);
    used.restart();
    expect(used.sim.startKind).toBe('airborne');
    expect(old(used.sim)).toEqual({ ...before.airborne.start, ...course });
    used.leave();
    expect(snapshot(used.sim)).toEqual(snapshot(session().sim));
  });

  it('the restart key asks first in a flight, but not after a crash', () => {
    const s = session();
    s.begin(options('cold'));
    expect(s.asksBeforeRestart).toBe(true);
    wreck(s);
    expect(s.sim.aircraft.crashed).not.toBeNull();
    expect(s.asksBeforeRestart).toBe(false);
    s.restart();
    expect(s.asksBeforeRestart).toBe(true);
  });

  it('a new aircraft does not show the attitude of the last one on its dead gyros', () => {
    const s = session();
    const read = (i: Instruments) => {
      const out: Record<string, number> = {};
      i.update(s.sim, (k, v) => (out[k] = v));
      return out;
    };
    const used = new Instruments();
    s.begin(options('airborne'));
    s.keyboard.keyDown('KeyD');
    fly(s, 1);
    expect(Math.abs(read(used)['KPP/roll-indicated-deg'])).toBeGreaterThan(5);
    s.leave();
    expect(read(used)).toEqual(read(new Instruments()));
  });
});

describe('sandbox choices', () => {
  const store = (o: Record<string, string> = {}) => ({ getItem: (k: string) => o[k] ?? null, setItem: (k: string, v: string) => void (o[k] = v) });

  it('every start, time of day and weather can be chosen', () => {
    const open = (g: OptionGroup) => CHOICES[g].filter((c) => c.available).map((c) => c.id);
    expect(open('start')).toEqual(STARTS);
    expect(open('time')).toEqual(['dawn', 'day', 'dusk', 'night']);
    expect(open('weather')).toEqual(['clear', 'scattered', 'overcast', 'rain', 'storm']);
    expect(CHOICES.time).toHaveLength(4);
    expect(CHOICES.weather).toHaveLength(5);
    expect(open('weapons')).toEqual(['none', 'r27r']);
    expect(DEFAULT_OPTIONS.weapons).toBe('none');
  });

  it('refuses greyed-out and unknown choices', () => {
    for (const g of ['start', 'time', 'weather', 'weapons'] as const) {
      for (const c of [...CHOICES[g], { id: 'nonsense', available: false }]) {
        const o = choose({ ...DEFAULT_OPTIONS }, g, c.id);
        expect(o[g], c.id).toBe(c.available ? c.id : DEFAULT_OPTIONS[g]);
      }
    }
  });

  it('remembers the last choice, and replaces a stored one that is invalid or not available', () => {
    const s = store();
    saveOptions(options('airborne'), s);
    expect(loadOptions(s)).toEqual(options('airborne'));
    expect(loadOptions(store({ 'mig29.start': 'orbit', 'mig29.time': 'noon', 'mig29.weather': 'fog' }))).toEqual(DEFAULT_OPTIONS);
    expect(loadOptions(store({ 'mig29.weather': 'storm' })).weather).toBe('storm');
    expect(loadOptions(store({ 'mig29.time': 'night' })).time).toBe('night');
    expect(loadOptions({ getItem: () => { throw new Error('blocked'); } })).toEqual(DEFAULT_OPTIONS);
    // The key of the old menu.
    expect(loadOptions(store({ 'mig29.start': 'runway' })).start).toBe('runway');
  });

  it('starts a flight from the address only for a known start', () => {
    expect(optionsFromAddress('?start=runway')).toEqual(options('runway'));
    expect(optionsFromAddress('?start=moon')).toBeNull();
    expect(optionsFromAddress('')).toBeNull();
    expect(optionsFromAddress('?start=runway&time=dusk')).toEqual({ ...options('runway'), time: 'dusk' });
    expect(optionsFromAddress('?start=runway&time=noon')).toEqual(options('runway'));
    expect(optionsFromAddress('?start=runway&weather=rain')).toEqual({ ...options('runway'), weather: 'rain' });
    expect(optionsFromAddress('?start=runway&weather=fog')).toEqual(options('runway'));
  });
});

describe('page stack', () => {
  it('goes back one page at a time and stops at the first', () => {
    const p = new PageStack<'a' | 'b' | 'c'>();
    p.reset('a', 'b');
    p.push('c');
    p.push('c');
    expect([p.current, p.back(), p.current, p.back(), p.current, p.back(), p.current]).toEqual(['c', true, 'b', true, 'a', false, 'a']);
  });
});
