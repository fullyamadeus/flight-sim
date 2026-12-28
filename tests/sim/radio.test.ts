import { describe, expect, it } from 'vitest';
import { FlightSession, SIM_DT } from '../../src/app/FlightSession';
import { DEFAULT_OPTIONS, type FlightOptions } from '../../src/app/sandbox';
import { MIG29A } from '../../src/data/aircraft';
import { MAP, fromRunway } from '../../src/data/map';
import type { RequestId } from '../../src/radio/GroundControl';
import { Simulation, type StartKind } from '../../src/sim/Simulation';
import { heightAt } from '../../src/world/heightfield';
import { snapshot } from '../snapshot';

/** A flight in which everything said is written down. */
class Flight {
  readonly s = new FlightSession(new Simulation(MIG29A, MAP, heightAt, 'cold'));
  heard: string[] = [];
  private serial = 0;
  constructor(start: StartKind, o: Partial<FlightOptions> = {}) {
    this.s.begin({ ...DEFAULT_OPTIONS, start, ...o }, 1);
  }
  get ac() {
    return this.s.sim.aircraft;
  }
  ask(id: RequestId): boolean {
    return this.s.radio.request(id);
  }
  fly(seconds: number, each: () => void = () => {}): string[] {
    const from = this.heard.length;
    for (let i = 0; i < seconds / SIM_DT; i++) {
      each();
      this.s.step(SIM_DT);
      const now = this.s.radio.speaking;
      if (now && now.serial !== this.serial) this.heard.push(now.phrase.id);
      this.serial = now?.serial ?? this.serial;
    }
    return this.heard.slice(from);
  }
}

describe('radio in the simulation', () => {
  it('ground power on a dark aircraft: asked, copied, connected after the same 10 s as before, reported', () => {
    const f = new Flight('cold');
    expect(f.s.radio.powered).toBe(false);
    expect(f.ask('powerOn')).toBe(true);
    f.fly(MAP.groundCrew.connectTime - 0.1);
    expect(f.ac.sys.ext.groundPower).toBe(false);
    f.fly(0.2);
    expect(f.ac.sys.ext.groundPower).toBe(true);
    f.fly(6);
    expect(f.heard).toEqual(['p.power.on', 'g.power.on.ack.1', 'g.power.on.done']);
  });

  it('the crew say what is wrong: busy, already done, moving off, cable torn', () => {
    const f = new Flight('cold');
    f.ask('chocksIn');
    expect(f.fly(6)).toEqual(['p.chocks.in', 'g.no.already']);
    f.ask('powerOn');
    f.fly(5.5);
    expect(f.ask('chocksOut')).toBe(false); // refused: they are at the cable
    expect(f.fly(20)).toEqual(['p.chocks.out', 'g.no.busy', 'g.power.on.done']);
    f.ac.position.x += MAP.groundCrew.cableSlack + 1;
    expect(f.fly(5)).toEqual(['g.torn']);
  });

  it('the tower needs the RADIO switch and power', () => {
    const f = new Flight('apron');
    expect(f.ask('check')).toBe(true);
    expect(f.fly(8)).toEqual(['p.check', 'g.check.1']);
    f.ac.sys.sw.set('radio', 0);
    expect(f.ask('check')).toBe(false);
    expect(f.fly(5)).toEqual([]);
    expect(f.s.radio.gc.menu().filter((i) => i.enabled).every((i) => i.group === 'ground')).toBe(true);
  });

  it('talking changes nothing: the same flight with and without calls', () => {
    const run = (talk: boolean) => {
      const f = new Flight('airborne', { weather: 'rain' });
      if (talk) f.ask('check');
      f.s.keyboard.keyDown('KeyD');
      f.fly(2);
      f.s.keyboard.keyUp('KeyD');
      f.fly(6);
      if (talk) f.ask('land');
      f.fly(8);
      expect(f.heard.some((h) => h.startsWith('p.'))).toBe(talk);
      return snapshot(f.s.sim);
    };
    expect(run(true)).toEqual(run(false));
  });

  it('gives the wind of the chosen weather with the clearance on the runway', () => {
    expect(new Flight('runway', { weather: 'storm' }).fly(14)).toEqual(['g.takeoff.storm', 'p.takeoff.rb']);
  });

  it('a restart in the middle of a line leaves nothing behind', () => {
    const f = new Flight('runway');
    f.fly(4);
    expect(f.s.radio.speaking).not.toBeNull();
    f.s.restart();
    expect(f.s.radio.speaking).toBeNull();
    f.s.leave();
    f.s.begin({ ...DEFAULT_OPTIONS, start: 'cold' }, 1);
    expect(f.s.radio.gc.did.takeoff).toBe(false);
    expect(f.fly(10)).toEqual([]);
  });

  it('speaks the warnings of the voice unit, the repeat button included', () => {
    const f = new Flight('apron');
    f.ac.sys.sw.tap('voiceTest');
    expect(f.fly(3)).toEqual(['w.test']);
    f.ac.sys.sw.tap('voiceRepeat');
    expect(f.fly(3)).toEqual(['w.test']);
  });

  it('notices the gear on final for 07, and not beside the runway or behind it', () => {
    const at = (along: number, right: number) => {
      const f = new Flight('airborne');
      const h = f.ac.velocity.length();
      const [x, z] = fromRunway(along, right);
      return f.fly(3, () => {
        f.ac.position.set(x, heightAt(x, z) + 200, z);
        const d = (MAP.runway.heading_deg * Math.PI) / 180;
        f.ac.velocity.set(Math.sin(d) * h, -4, -Math.cos(d) * h);
      });
    };
    expect(at(-4000, 100)).toContain('g.gear');
    expect(at(-4000, 3000)).not.toContain('g.gear');
    expect(at(2500, 0)).not.toContain('g.gear');
  });

  it('warns a minute before the Swedish border and again behind it', () => {
    const f = new Flight('airborne');
    let z = MAP.airfield.position[1];
    const x = MAP.airfield.position[0] + 25_000;
    const inSweden = (d: number) => MAP.airspace.at(x, z - d)?.id === 'SWE';
    while (!inSweden(0)) z -= 500;
    let north = -9_000;
    f.fly(45, () => {
      north += 250 * SIM_DT;
      f.ac.position.set(x, 3000, z - north);
      f.ac.velocity.set(0, 0, -250);
    });
    const said = [...new Set(f.heard.filter((h) => h.includes('border')))]; // a voice warning may make him say it again
    expect(said.slice(0, 2)).toEqual(['g.border.near.SWE', 'p.border.rb']);
    expect(said).toContain('g.border.in.SWE');
  });
});
