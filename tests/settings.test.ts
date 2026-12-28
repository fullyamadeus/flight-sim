import { describe, expect, it } from 'vitest';
import { SETTINGS, Settings, settingsFor, type SettingId } from '../src/settings';

const memory = (o: Record<string, string> = {}) => ({ data: o, getItem: (k: string) => o[k] ?? null, setItem: (k: string, v: string) => void (o[k] = v) });

describe('settings', () => {
  it('shows each where the plan says', () => {
    const ids = (m: 'main' | 'pause') => settingsFor(m).map((s) => s.id).sort();
    const both = ['brightness', 'master', 'engines', 'cockpit', 'warnings', 'voice', 'weather', 'subtitles', 'breathing', 'mouseSensitivity', 'mouseStick', 'controls'];
    expect(ids('pause')).toEqual([...both].sort());
    expect(ids('main')).toEqual([...both, 'graphics', 'fullscreen', 'fpsCounter', 'benchmark'].sort());
    expect(ids('pause')).not.toContain('graphics');
    expect(new Set(SETTINGS.map((s) => s.id)).size).toBe(SETTINGS.length);
  });

  it('keeps what was stored before M4.4b', () => {
    const s = new Settings(memory({ graphicsPreset: 'high', 'mig29.mouseSens': '1.7', 'mig29.sound': '{"master":0.35,"engines":0.5,"cockpit":1,"warnings":0.9,"breathing":false}' }));
    expect([s.get('graphics'), s.get('mouseSensitivity'), s.get('master'), s.get('engines'), s.get('warnings'), s.get('breathing')]).toEqual(['high', 1.7, 0.35, 0.5, 0.9, false]);
  });

  it('gives every setting one value, for both menus and after a reload', () => {
    const m = memory();
    const s = new Settings(m);
    const told: SettingId[] = [];
    s.onChange((id) => told.push(id));
    const values = { graphics: 'medium', brightness: 1.15, master: 0.4, engines: 0.2, cockpit: 0.6, warnings: 0.7, voice: 0.55, weather: 0.45, subtitles: 'both', breathing: false, mouseSensitivity: 2.2, mouseStick: true, fpsCounter: true } as const;
    for (const [id, v] of Object.entries(values)) s.set(id as SettingId, v);
    expect(told.sort()).toEqual(Object.keys(values).sort());
    const again = new Settings(m);
    for (const [id, v] of Object.entries(values)) for (const x of [s, again]) expect(x.get(id as SettingId), id).toBe(v);
  });

  it('starts at 100 % brightness, and stays within the limits', () => {
    expect(new Settings(memory()).get('brightness')).toBe(1);
    expect(new Settings(memory({ 'mig29.brightness': '9' })).get('brightness')).toBe(1.3);
    expect(new Settings(memory({ 'mig29.brightness': 'dark' })).get('brightness')).toBe(1);
    const s = new Settings(memory());
    s.set('brightness', 0.1);
    expect(s.get('brightness')).toBe(0.7);
    s.set('brightness', NaN);
    expect(s.get('brightness')).toBe(0.7);
    s.set('graphics', 'ultra' as 'low');
    expect(s.get('graphics')).toBe('low');
  });

  it('works with blocked storage', () => {
    const no = () => { throw new Error('blocked'); };
    const s = new Settings({ getItem: no, setItem: no });
    s.set('master', 0.3);
    expect(s.get('master')).toBe(0.3);
  });
});
