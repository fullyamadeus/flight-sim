import { describe, expect, it } from 'vitest';
import { Keyboard } from '../src/input/Keyboard';
import { PilotInput, neutralFrame, RAMP } from '../src/input/PilotInput';
import { DEFAULT_BINDINGS } from '../src/input/bindings';

const DT = 1 / 120;

function run(input: PilotInput, seconds: number) {
  const f = neutralFrame();
  for (let t = 0; t < seconds; t += DT) input.sample(DT, f);
  return f;
}

describe('key bindings', () => {
  it('uses the default keys asked for', () => {
    const expect_: Record<string, string> = {
      KeyW: 'pitchDown', KeyS: 'pitchUp', KeyA: 'rollLeft', KeyD: 'rollRight', KeyQ: 'yawLeft', KeyE: 'yawRight',
      KeyR: 'throttleUp', KeyF: 'throttleDown', KeyG: 'gear', KeyV: 'flaps', KeyB: 'airbrake', Space: 'brakes',
      KeyX: 'chute', BracketLeft: 'trimNoseDown', BracketRight: 'trimNoseUp', KeyC: 'camera', KeyM: 'mouseStick',
      KeyP: 'pause', Backspace: 'reset', KeyH: 'help',
    };
    for (const [k, a] of Object.entries(expect_)) expect(DEFAULT_BINDINGS[k]).toBe(a);
  });

  it('ignores Ctrl combinations', () => {
    const kb = new Keyboard();
    let app = '';
    kb.onAppAction = (a) => (app = a);
    expect(kb.keyDown('KeyW', false, true)).toBe(false);
    expect(kb.held('pitchDown')).toBe(false);
    kb.keyDown('KeyP', false, true);
    expect(app).toBe('');
  });
});

describe('keyboard stick shaping', () => {
  it('ramps to full deflection and recentres when released', () => {
    const kb = new Keyboard();
    const input = new PilotInput(kb);
    kb.keyDown('KeyS');
    let f = run(input, 0.1);
    expect(f.pitch).toBeCloseTo(RAMP.pitch * 0.1, 1);
    f = run(input, 1);
    expect(f.pitch).toBe(1);
    kb.keyUp('KeyS');
    f = run(input, 0.1);
    expect(f.pitch).toBeGreaterThan(0.4);
    f = run(input, 0.5);
    expect(f.pitch).toBe(0);
  });

  it('maps W to nose down, A to left roll, Q to left rudder', () => {
    const kb = new Keyboard();
    const input = new PilotInput(kb);
    kb.keyDown('KeyW');
    kb.keyDown('KeyA');
    kb.keyDown('KeyQ');
    const f = run(input, 1);
    expect(f.pitch).toBe(-1);
    expect(f.roll).toBe(-1);
    expect(f.yaw).toBe(-1);
  });

  it('reports toggles once per press, ignoring auto-repeat', () => {
    const kb = new Keyboard();
    const input = new PilotInput(kb);
    const f = neutralFrame();
    kb.keyDown('KeyG');
    kb.keyDown('KeyG', true);
    input.sample(DT, f);
    expect(f.gear).toBe(true);
    input.sample(DT, f);
    expect(f.gear).toBe(false);
  });

  it('mouse stick drives pitch and roll when enabled', () => {
    const input = new PilotInput(new Keyboard());
    input.mouse.enabled = true;
    input.mouse.x = 0.5;
    input.mouse.y = -0.25;
    const f = run(input, DT);
    expect(f.roll).toBe(0.5);
    expect(f.pitch).toBe(-0.25);
  });
});
