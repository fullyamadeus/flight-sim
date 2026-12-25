import { describe, expect, it } from 'vitest';
import { CLICKS, SHOTS } from '../src/audio/AircraftAudio';
import { ClickLimiter, KNOB_CLICKS } from '../src/audio/GameAudio';
import { SOUNDS } from '../src/audio/files';
import { LOOPS, mixFor, type LoopId, type SoundState } from '../src/audio/mix';
import { DEFAULT_SOUND, parseSound } from '../src/audio/settings';
import { COCKPIT } from '../src/data/cockpit';
import { ControlClicker } from '../src/input/ControlClicker';
import { Switches } from '../src/sim/sys/Switches';

const FILES = Object.keys(import.meta.glob('../data/aircraft/mig29a-sound/*', { query: '?url' })).map((p) => p.split('/').pop()!);
const IDS = Object.keys(LOOPS) as LoopId[];

function state(over: Partial<SoundState> = {}): SoundState {
  return {
    interior: true, camDist: 0, camFront: 1, left: { n: 0, lit: false, ab: 0 }, right: { n: 0, lit: false, ab: 0 }, gtde: 0,
    groundPower: false, powered: false, hydraulic: 0, hydFlow: 0, ias: 0, alpha: 0, g: 1, mach: 0, gear: 1, airbrake: 0, flaps: 0,
    canopy: 1, chute: 0, gearMoving: false, canopyMoving: false, onGround: true, groundSpeed: 0, brake: 0, pilotBreathing: true, ...over,
  };
}
const run = (n: number, ab = 0) => ({ n, lit: true, ab });
const gain = (s: SoundState, id: LoopId): number => mixFor(s).loops[id].gain;

describe('sound files', () => {
  it('has a file with loop points for every loop', () => {
    for (const id of IDS) {
      const loop = SOUNDS[LOOPS[id].file]?.loop;
      expect(loop, id).toHaveLength(2);
      expect(loop![1], id).toBeGreaterThan(loop![0]);
    }
  });

  it('has every file, and no file without an entry', () => {
    const names = Object.keys(SOUNDS).sort();
    expect(names).toHaveLength(45);
    expect(FILES.filter((f) => f.endsWith('.mp3')).sort()).toEqual(names.map((n) => `${n}.mp3`).sort());
    for (const n of [...SHOTS, ...CLICKS.flatMap((k) => [1, 2, 3].map((v) => `${k}-${v}`))]) expect(SOUNDS[n], n).toEqual({});
    for (const f of ['GPL-3.0-mig29.txt', 'GPL-2.0-f16.txt']) expect(FILES).toContain(f);
  });
});

describe('mix', () => {
  it('is silent in a cold aircraft except for breathing', () => {
    for (const interior of [true, false]) {
      const s = state({ interior, camDist: interior ? 0 : 26 });
      for (const id of IDS) if (id !== 'breathing') expect(gain(s, id), id).toBe(0);
    }
    expect(gain(state(), 'breathing')).toBeGreaterThan(0);
  });

  it('is finite and never negative in extreme states', () => {
    const extremes: Partial<SoundState>[] = [
      {}, { ias: 900, mach: 2.5, alpha: -180, g: -20 }, { ias: 1e4, alpha: 180, g: 100 },
      { left: run(3, 5), right: run(-1, -1), gtde: 2, hydraulic: 2, hydFlow: 2, brake: 1, groundSpeed: 200, gearMoving: true, canopyMoving: true },
      { interior: false, camDist: 0, camFront: -5 }, { interior: false, camDist: 1e6, camFront: 5, left: run(1, 1), right: run(1, 1) },
    ];
    for (const e of extremes) {
      const m = mixFor(state(e));
      expect(Object.keys(m.loops).sort()).toEqual([...IDS].sort());
      for (const [id, l] of Object.entries(m.loops)) {
        for (const v of [l.gain, l.rate, l.cut]) expect(Number.isFinite(v), id).toBe(true);
        expect(l.gain, id).toBeGreaterThanOrEqual(0);
      }
      expect(Number.isFinite(m.outGain) && m.outGain >= 0 && Number.isFinite(m.outCut)).toBe(true);
    }
  });

  it('raises the whine with compressor speed', () => {
    let last = 0;
    for (const n of [0.2, 0.4, 0.7, 0.85, 1]) {
      const { rate } = mixFor(state({ left: run(n) })).loops.whineL;
      expect(rate).toBeGreaterThan(last);
      last = rate;
    }
  });

  it('keeps the engines separate', () => {
    const m = mixFor(state({ left: run(1, 1) })).loops;
    for (const k of ['whine', 'intake', 'roar', 'mil', 'ab', 'cabin', 'cabinWhine'] as const) {
      expect(m[`${k}L`].gain, k).toBeGreaterThan(0);
      expect(m[`${k}R`].gain, k).toBe(0);
    }
  });

  it('has no roar while cranking without combustion', () => {
    const s = state({ right: { n: 0.25, lit: false, ab: 0 } });
    expect(gain(s, 'whineR')).toBeGreaterThan(0);
    for (const id of ['roarR', 'milR', 'abR', 'cabinR'] as const) expect(gain(s, id), id).toBe(0);
  });

  it('has afterburner layers only in afterburner', () => {
    const mil = state({ left: run(1), right: run(1) });
    const ab = state({ left: run(1, 0.01), right: run(1, 0.01) });
    for (const id of ['abL', 'abR', 'crackle', 'cabinAb'] as const) {
      expect(gain(mil, id), id).toBe(0);
      expect(gain(ab, id), id).toBeGreaterThan(0);
    }
  });

  it('outside, has the intake ahead and the roar behind, and no interior layers', () => {
    const out = { interior: false, camDist: 26, left: run(0.9), right: run(0.9), powered: true, hydraulic: 1, hydFlow: 1, ias: 100, alpha: 20, g: 6 };
    const ahead = state({ ...out, camFront: 1 });
    const behind = state({ ...out, camFront: -1 });
    expect(gain(ahead, 'intakeL')).toBeGreaterThan(gain(behind, 'intakeL'));
    expect(gain(behind, 'roarL')).toBeGreaterThan(gain(ahead, 'roarL'));
    for (const id of ['cabinL', 'cabinR', 'cabinWhineL', 'cabinWhineR', 'cabinAb', 'windIn', 'windOpen', 'dragNoise', 'buffet', 'hydraulics', 'avionics', 'breathing'] as const) {
      expect(gain(behind, id), id).toBe(0);
    }
  });

  it('lets the outside in through an open canopy', () => {
    const [shut, open] = [0, 1].map((canopy) => mixFor(state({ canopy })));
    expect(open.outGain).toBeGreaterThan(shut.outGain);
    expect(open.outCut).toBeGreaterThan(shut.outCut);
  });
});

describe('clicks', () => {
  function setup() {
    const sw = new Switches(COCKPIT.controls);
    const heard: [string, boolean][] = [];
    sw.onMove = (id, back) => heard.push([id, back]);
    return { sw, heard, clicker: new ControlClicker(() => sw), def: (id: string) => sw.def(id) };
  }

  it('has a click kind for every control', () => {
    for (const c of COCKPIT.controls) expect(CLICKS, c.id).toContain(c.click);
    const kind = (id: string) => COCKPIT.controls.find((c) => c.id === id)!.click;
    for (const id of ['gearLever', 'flapsUp', 'flapsTo', 'flapsLdg', 'canopy', 'throttleStop', 'chute']) expect(kind(id), id).toBe('lever');
    for (const id of ['lampTest', 'masterCaution', 'gndStart']) expect(kind(id), id).toBe('button');
    expect(kind('startGuard')).toBe('guard');
    expect(kind('altSet')).toBe('knob');
    expect(kind('bat')).toBe('toggle');
  });

  it('sounds once per real change, lower on the way back', () => {
    const { heard, clicker, def } = setup();
    clicker.press(def('bat'), 1);
    clicker.press(def('bat'), 1);
    clicker.press(def('lampTest'), 1);
    clicker.update(1); // held: no more clicks
    clicker.release();
    clicker.press(def('raltBug'), 1);
    clicker.release();
    clicker.press(def('raltBug'), -1);
    clicker.release();
    clicker.press(def('raltBug'), -1); // at its stop
    clicker.press(def('hsiCourse'), -1); // 0 → 359
    expect(heard).toEqual([['bat', false], ['bat', true], ['lampTest', false], ['raltBug', false], ['raltBug', true], ['hsiCourse', true]]);
  });

  it('sounds once for the ALL ON frame, and once for a guard that also moves its switch', () => {
    const { sw, heard } = setup();
    sw.tap('elecAll');
    sw.tap('elecAll');
    sw.set('startGuard', 1);
    sw.set('startMode', 2);
    sw.set('startGuard', 0);
    expect(heard).toEqual([['elecAll', false], ['elecAll', true], ['startGuard', false], ['startMode', false], ['startGuard', true]]);
  });

  it('is silent for a blocked control and for one the aircraft moves', () => {
    const { sw, heard } = setup();
    expect(sw.set('startMode', 1)).toBe(false); // guard closed
    sw.canSet = () => false;
    expect(sw.step('gearLever', 1)).toBe(false);
    sw.set('gearLever', 1, true);
    expect(heard).toEqual([]);
  });

  it('limits a held knob and nothing else', () => {
    const l = new ClickLimiter();
    let n = 0;
    for (let t = 0; t < 1; t += 1 / 60) if (l.allow('knob', t)) n++;
    expect(n).toBeGreaterThan(8);
    expect(n).toBeLessThanOrEqual(KNOB_CLICKS);
    expect(l.allow('toggle', 1) && l.allow('toggle', 1)).toBe(true);
  });
});

describe('sound settings', () => {
  it('falls back to the defaults and stays in range', () => {
    for (const t of [null, '', 'x', 'null', '[]', '{"master":"loud"}']) expect(parseSound(t)).toEqual(DEFAULT_SOUND);
    expect(parseSound('{"master":7,"engines":-1,"breathing":false}')).toEqual({ ...DEFAULT_SOUND, master: 1, engines: 0, breathing: false });
  });
});
