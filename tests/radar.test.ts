/** Radar, launch and weapons in a flight (M6.3b). */
import { describe, expect, it } from 'vitest';
import { Euler, Quaternion, Vector3 } from 'three';
import { FlightSession, SIM_DT } from '../src/app/FlightSession';
import { DEFAULT_OPTIONS, TRIALS, menuRails, targetOf, type FlightOptions } from '../src/app/sandbox';
import { PRESET_NAMES, preset } from '../src/Graphics';
import { MIG29A } from '../src/data/aircraft';
import { MAP } from '../src/data/map';
import { RADAR, RADAR_RAW } from '../src/data/radar';
import { checkSources } from '../src/data/sourced';
import { R27R } from '../src/data/weapon';
import { Simulation } from '../src/sim/Simulation';
import { Radar, type RadarEvent, type RadarInput } from '../src/weapons/Radar';
import type { WeaponTone } from '../src/weapons/WeaponSystem';
import { heightAt } from '../src/world/heightfield';
import { snapshot } from './snapshot';

const DEG = Math.PI / 180;

it('names a source for every number of the radar', () => expect(checkSources(RADAR_RAW)).toEqual([]));

it('the repeater screen has its own quality on every preset', () => {
  const q = PRESET_NAMES.map((n) => preset(n).radarScreen);
  for (let i = 1; i < q.length; i++) { expect(q[i]!.width).toBeGreaterThan(q[i - 1]!.width); expect(q[i]!.rate_hz).toBeGreaterThan(q[i - 1]!.rate_hz); }
});

/** A radar that flies north at 200 m/s, and a target ahead of it. */
class Bench {
  readonly radar = new Radar(RADAR);
  readonly x: RadarInput;
  events: RadarEvent[] = [];
  constructor(distance = 10_000, azimuth = 0, elevation = 0) {
    this.x = {
      powered: true, transmit: true, lockPressed: false, link: true,
      own: { position: new Vector3(0, 10_000, 0), velocity: new Vector3(0, 0, -200), orientation: new Quaternion(), heading: 0 },
      target: { position: new Vector3(), velocity: new Vector3(0, 0, -150) },
    };
    this.put(distance, azimuth, elevation);
    this.radar.setWarm();
  }
  put(d: number, az: number, el = 0): this {
    this.x.target!.position.set(d * Math.sin(az * DEG) * Math.cos(el * DEG), 10_000 + d * Math.sin(el * DEG), -d * Math.cos(az * DEG) * Math.cos(el * DEG));
    return this;
  }
  run(s: number): this {
    for (let i = 0; i < Math.round(s * 120); i++) this.events.push(...this.radar.step(1 / 120, this.x));
    return this;
  }
  press(): this {
    this.x.lockPressed = true;
    this.run(1 / 120);
    this.x.lockPressed = false;
    return this;
  }
  locked(): this { this.run(4).press().run(5); expect(this.radar.state).toBe('lock'); return this; }
}

describe('radar', () => {
  it('warms up after power, whatever the switch says, and begins again after a power cut', () => {
    const b = new Bench();
    b.x.powered = false;
    expect(b.run(0.1).radar.state).toBe('off');
    b.x.powered = true;
    expect(b.run(RADAR.warmUp_s - 1).radar.state).toBe('warmup');
    expect(b.run(1.1).radar.state).toBe('search');
    b.x.transmit = false;
    expect(b.run(0.1).radar.state).toBe('standby');
    b.x.powered = false; b.run(0.1); b.x.powered = true;
    expect(b.run(0.1).radar.state).toBe('warmup');
  });
  it('shows the target after a sweep of the zone, with distance and closing speed', () => {
    const b = new Bench(10_000, 5).run(1);
    expect(b.radar.contact).toBeNull();
    b.run(3);
    expect(b.radar.contact!.distance).toBeCloseTo(10_000, 0);
    expect(b.radar.contact!.azimuth).toBeCloseTo(5, 3);
    expect(b.radar.contact!.closing).toBeCloseTo(50 * Math.cos(5 * DEG), 1);
  });
  it('finds nothing beside the zone, too far away, or without a target', () => {
    for (const [d, az] of [[10_000, 21], [10_000, -21], [31_000, 0]] as const) expect(new Bench(d, az).run(10).radar.contact, `${d} ${az}`).toBeNull();
    const b = new Bench();
    b.x.target = null;
    expect(b.run(10).radar.contact).toBeNull();
  });
  it('follows the height of the target with the guidance link, and looks level without it', () => {
    expect(new Bench(10_000, 0, 25).run(4).radar.contact).not.toBeNull();
    const b = new Bench(10_000, 0, 25);
    b.x.link = false;
    expect(b.run(10).radar.contact).toBeNull();
    expect(b.put(10_000, 0, 5).run(4).radar.contact).not.toBeNull();
  });
  it('locks in 1 to 4 s, only what it has found, and the button releases it', () => {
    const b = new Bench().run(4).press();
    expect(b.radar.state).toBe('locking');
    expect(b.run(0.9).radar.state).toBe('locking');
    expect(b.run(3.2).radar.state).toBe('lock');
    expect(b.press().radar.state).toBe('search');
    expect(b.events).not.toContain('lost');
    expect(b.press().radar.state).toBe('locking'); // the mark is still there
  });
  it('remembers a press that comes before the mark; a second one takes it back', () => {
    const b = new Bench().press().run(1);
    expect([b.radar.state, b.radar.wanted]).toEqual(['search', true]);
    expect(b.run(7).radar.state).toBe('lock');
    expect(new Bench().press().run(0.5).press().run(8).radar.state).toBe('search');
  });
  it('holds the lock as far as the antenna turns, and loses it beyond', () => {
    for (const [az, el, d, keeps] of [[60, 0, 10_000, true], [70, 0, 10_000, false], [0, 50, 10_000, true], [0, -40, 10_000, false], [0, 0, 34_000, true], [0, 0, 36_000, false]] as const) {
      const b = new Bench().locked().put(d, az, el).run(2);
      expect(b.radar.state, `${az} ${el} ${d}`).toBe(keeps ? 'lock' : 'search');
      expect(b.events.includes('lost')).toBe(!keeps);
    }
  });
  it('the limits turn with the aircraft: in a dive the target is out of reach above', () => {
    const b = new Bench().locked();
    b.x.own.orientation.setFromEuler(new Euler(-60 * DEG, 0, 0));
    expect(b.run(2).radar.state).toBe('search');
  });
  it('forgives a short interruption', () => {
    const b = new Bench().locked().put(10_000, 70).run(0.5).put(10_000, 0).run(2);
    expect(b.radar.state).toBe('lock');
  });
});

const near = TRIALS.find((t) => t.options.radarOn)!.options;
/** A flight held in its place behind the target, so that the tests are about the weapons and not about flying. */
class Flight {
  readonly s = new FlightSession(new Simulation(MIG29A, MAP, heightAt, 'cold'));
  readonly tones: WeaponTone[] = [];
  constructor(o: FlightOptions = near, private behind = 5000) {
    this.s.onTone = (t) => this.tones.push(t);
    this.s.begin(o, 3);
  }
  get w() { return this.s.weapons!; }
  at(behind: number): this { this.behind = behind; return this; }
  run(seconds: number): this {
    for (let i = 0; i < seconds / SIM_DT; i++) {
      const t = this.s.intercept!.intruder, a = this.s.sim.aircraft;
      a.position.copy(t.position).addScaledVector(t.velocity, -this.behind / t.speed);
      a.velocity.copy(t.velocity);
      a.orientation.setFromAxisAngle(new Vector3(0, 1, 0), -t.heading);
      this.s.step(SIM_DT);
    }
    return this;
  }
  tap(code: string): this { this.s.keyboard.keyDown(code); this.run(0.05); this.s.keyboard.keyUp(code); return this; }
  fire(): this { this.s.keyboard.keyDown('Enter'); this.run(1); this.s.keyboard.keyUp('Enter'); return this.run(0.05); }
  lock(): this { this.run(4).tap('Tab').run(5); expect(this.w.radar.state).toBe('lock'); return this; }
}

describe('launch', () => {
  it('search, lock, permission, launch: one missile for each pull, the aircraft lighter each time', () => {
    const f = new Flight(), a = f.s.sim.aircraft;
    expect(f.lock().w.permitted).toBe(true);
    expect(f.tones).toEqual(expect.arrayContaining(['contact', 'lock', 'permit']));
    expect(a.stores.mass).toBeCloseTo(2 * R27R.mass);
    f.s.keyboard.keyDown('Enter');
    f.run(3);
    expect(f.w.missiles).toBe(1);
    expect(a.stores.mass).toBeCloseTo(R27R.mass);
    expect(f.w.picture()!.impact).toBeGreaterThan(1);
    f.s.keyboard.keyUp('Enter');
    f.run(0.1).fire();
    expect(f.w.rails).toEqual([false, false]);
    expect(a.stores).toEqual({ mass: 0, cdA: 2 * R27R.mount.pylonCdA_m2 });
    f.fire();
    expect(f.w.permitted).toBe(false);
    expect(f.run(15).w.impact).toBeNull();
  });
  it('a click is enough, and a key held down since before the lock does not fire', () => {
    expect(new Flight().lock().tap('Enter').w.missiles).toBe(1);
    const f = new Flight();
    f.s.keyboard.keyDown('Enter');
    expect(f.lock().w.missiles).toBe(2);
  });
  it('says why a launch is not permitted', () => {
    const why = (km: number) => new Flight(near, km * 1000).lock().w.picture()!.refused;
    expect([why(1.5), why(5), why(19)]).toEqual(['near', null, 'far']);
    expect(new Flight().lock().fire().fire().w.picture()!.refused).toBe('empty');
  });
  it('no launch without a lock, without the WEAPON switch, without ACS power', () => {
    expect(new Flight().run(4).fire().w.missiles).toBe(2);
    for (const id of ['weapon', 'acs']) {
      const f = new Flight().lock();
      f.s.sim.aircraft.sys.sw.pos[id] = 0;
      expect(f.fire().w.missiles, id).toBe(2);
      expect(f.w.permitted, id).toBe(false);
    }
  });
  it('is permitted only inside the launch zone, but possible outside it', () => {
    const [min, max] = R27R.launch.zone_km;
    for (const [km, ok] of [[min - 0.3, false], [min + 0.3, true], [max - 0.5, true], [max + 0.5, false]] as const) {
      const f = new Flight(near, km * 1000).lock();
      expect(f.w.permitted, `${km} km`).toBe(ok);
      expect(f.fire().w.missiles, `${km} km`).toBe(1);
    }
  });
  it('the lock button in the cockpit works like the key', () => {
    const f = new Flight().run(4), { sw } = f.s.sim.aircraft.sys;
    f.s.clicker.press(sw.def('radarLock'), 1);
    f.s.clicker.release();
    expect(f.run(5).w.radar.state).toBe('lock');
  });
  it('the key silences the radar, and the cues then lead close to the target again', () => {
    const f = new Flight().run(1), g = f.s.intercept!.guidance;
    expect(g.firing).toBe(true);
    f.tap('Backquote').run(0.1);
    expect(f.w.radar.state).toBe('standby');
    expect(g.firing).toBe(false);
  });
});

describe('weapons in a flight', () => {
  const session = () => new FlightSession(new Simulation(MIG29A, MAP, heightAt, 'cold'));
  const run = (s: FlightSession, t: number) => { for (let i = 0; i < t / SIM_DT; i++) s.step(SIM_DT); };
  it('the Sandbox has no target, with or without weapons; the trials have one', () => {
    expect(targetOf({ ...DEFAULT_OPTIONS })).toBeNull();
    expect(targetOf({ ...DEFAULT_OPTIONS, weapons: 'r27r' })).toBeNull();
    for (const t of TRIALS) expect(targetOf(t.options)).toBe(t.options.intercept);
    const s = session();
    s.begin({ ...DEFAULT_OPTIONS, start: 'airborne' });
    expect([s.weapons, s.intercept]).toEqual([null, null]);
    expect(s.sim.aircraft.stores).toEqual({ mass: 0, cdA: 0 });
    s.begin({ ...DEFAULT_OPTIONS, start: 'airborne', weapons: 'r27r' });
    expect(s.sim.aircraft.mass).toBeCloseTo(MIG29A.mass.operatingEmpty + MIG29A.mass.startFuel + 506);
    s.leave();
    expect(s.weapons).toBeNull();
    expect(snapshot(s.sim)).toEqual(snapshot(session().sim));
  });
  it('the three keys do nothing in a flight without weapons', () => {
    const o = { ...DEFAULT_OPTIONS, start: 'airborne' } as const, plain = session(), s = session();
    plain.begin(o); s.begin(o);
    for (const k of ['Backquote', 'Tab', 'Enter']) s.keyboard.keyDown(k);
    run(plain, 2); run(s, 2);
    expect(snapshot(s.sim)).toEqual(snapshot(plain.sim));
  });
  it('on the ground the radar stays silent, and a cold start has it cold', () => {
    const s = session();
    s.begin({ ...DEFAULT_OPTIONS, start: 'runway', weapons: 'r27r' });
    s.keyboard.keyDown('Backquote');
    run(s, 1);
    expect(s.sim.aircraft.sys.sw.get('radarMode')).toBe(2);
    expect(s.weapons!.radar.state).toBe('standby');
    s.begin({ ...DEFAULT_OPTIONS, start: 'cold', weapons: 'r27r' });
    run(s, 1);
    expect(s.weapons!.radar.state).toBe('off');
    expect(s.weapons!.picture()).toBeNull();
  });
  it('the menu shows the missiles on the Sandbox screen only when they are chosen, elsewhere always', () => {
    const none = { ...DEFAULT_OPTIONS }, two = { ...DEFAULT_OPTIONS, weapons: 'r27r' } as const;
    expect([menuRails('sandbox', none), menuRails('sandbox', two)]).toEqual([null, [true, true]]);
    for (const page of ['main', 'missions', 'aircraft']) expect(menuRails(page, none)).toEqual([true, true]);
  });
  it('every trial carries missiles', () => {
    expect(TRIALS).toHaveLength(6);
    for (const t of TRIALS) expect(t.options.weapons).toBe('r27r');
    expect(TRIALS.filter((t) => t.options.radarOn).map((t) => [t.options.time, t.options.weather])).toEqual([['night', 'storm'], ['day', 'clear']]);
  });
});
