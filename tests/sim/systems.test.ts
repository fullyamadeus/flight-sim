import { describe, expect, it } from 'vitest';
import { Airbrake, DragChute, Flaps, LandingGear, ThrottleLever } from '../../src/sim/systems';

const DT = 1 / 120;
function hold(fn: (dt: number) => void, s: number) {
  for (let t = 0; t < s; t += DT) fn(DT);
}

describe('ThrottleLever', () => {
  it('stops at MIL, needs a fresh push for afterburner, and stops at min AB on the way back', () => {
    const t = new ThrottleLever(0.5);
    let fresh = true;
    hold((dt) => { t.increase(dt, fresh); fresh = false; }, 3);
    expect(t.dry).toBe(1);
    expect(t.state).toBe('dry');
    t.increase(DT, true);
    expect(t.state).toBe('afterburner');
    hold((dt) => t.increase(dt, false), 3);
    expect(t.ab).toBe(1);
    fresh = true;
    hold((dt) => { t.decrease(dt, fresh); fresh = false; }, 3);
    expect(t.state).toBe('afterburner');
    expect(t.ab).toBe(0);
    t.decrease(DT, true);
    expect(t.state).toBe('dry');
    expect(t.dry).toBe(1);
  });

  it('maps a joystick axis with an afterburner zone at the top', () => {
    const t = new ThrottleLever();
    t.setAxis(0.5);
    expect(t.state).toBe('dry');
    expect(t.dry).toBeCloseTo(0.5 / 0.85);
    t.setAxis(1);
    expect(t.state).toBe('afterburner');
    expect(t.ab).toBe(1);
  });
});

describe('LandingGear', () => {
  it('refuses to retract on the ground', () => {
    const g = new LandingGear(6);
    expect(g.toggle(true)).toBe(false);
    expect(g.state).toBe('down');
  });

  it('retracts and extends through transit in the given time, and can reverse mid-way', () => {
    const g = new LandingGear(6);
    g.toggle(false);
    expect(g.state).toBe('retracting');
    hold((dt) => g.step(dt), 3);
    expect(g.position).toBeCloseTo(0.5, 1);
    g.toggle(false);
    expect(g.state).toBe('extending');
    hold((dt) => g.step(dt), 3.1);
    expect(g.state).toBe('down');
    g.toggle(false);
    hold((dt) => g.step(dt), 6.1);
    expect(g.state).toBe('up');
    expect(g.position).toBe(0);
  });
});

describe('Flaps', () => {
  it('cycles up → take-off → landing → up and moves at the transit rate', () => {
    const f = new Flaps(4, 140);
    f.cycle();
    expect(f.selected).toBe('takeoff');
    hold((dt) => f.step(dt, 80), 1);
    expect(f.state).toBe('moving');
    hold((dt) => f.step(dt, 80), 2);
    expect(f.state).toBe('takeoff');
    f.cycle();
    hold((dt) => f.step(dt, 80), 2);
    expect(f.state).toBe('landing');
    f.cycle();
    expect(f.selected).toBe('up');
  });

  it('is blown up above its speed limit and comes back down below it', () => {
    const f = new Flaps(4, 140);
    f.setImmediate('landing');
    hold((dt) => f.step(dt, 150), 5);
    expect(f.position).toBe(0);
    expect(f.blownUp).toBe(true);
    hold((dt) => f.step(dt, 120), 5);
    expect(f.position).toBe(1);
  });
});

describe('Airbrake', () => {
  it('extends in 3 s with the gear up, and stays in with the gear down or above blow-back', () => {
    const a = new Airbrake(3, 277);
    a.commanded = true;
    hold((dt) => a.step(dt, false, 100), 4);
    expect(a.position).toBe(0);
    hold((dt) => a.step(dt, true, 100), 1.5);
    expect(a.position).toBeCloseTo(0.5, 1);
    hold((dt) => a.step(dt, true, 100), 2);
    expect(a.position).toBe(1);
    hold((dt) => a.step(dt, true, 300), 4);
    expect(a.position).toBe(0);
  });
});

describe('DragChute', () => {
  it('deploys, then jettisons on a second command', () => {
    const c = new DragChute(1.5, 90);
    c.command();
    expect(c.state).toBe('deploying');
    hold((dt) => c.step(dt, 70), 2);
    expect(c.state).toBe('deployed');
    expect(c.inflation).toBe(1);
    c.command();
    c.step(DT, 70);
    expect(c.state).toBe('jettisoned');
    expect(c.inflation).toBe(0);
    c.command();
    expect(c.state).toBe('jettisoned');
  });

  it('tears off above the separation speed', () => {
    const c = new DragChute(1.5, 90);
    c.command();
    c.step(DT, 95);
    expect(c.state).toBe('failed');
  });
});
