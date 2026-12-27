"""Renders the weather sounds through the game's own mixer (OfflineAudioContext), without playing the game.
render_sound.py sample OUT.wav    the listening sample, about 72 s
render_sound.py levels            level and spectrum of rain against the aircraft in typical states
render_sound.py drops             how often single drops stand out of the patter
render_sound.py warnings          the warning tone against everything else in its band
Needs `npm run dev`, Playwright, numpy, scipy."""
import base64
import sys
import numpy as np
from playwright.sync_api import sync_playwright
from scipy.io import wavfile

JS = """async (o) => {
  const [{ AircraftAudio }, { WeatherAudio }, { SOUNDS, WEATHER_SOUNDS, fetchSound, fetchWeatherSound }, { AirMass }, { warningTone }] = await Promise.all(
    ['/src/audio/AircraftAudio.ts', '/src/audio/WeatherAudio.ts', '/src/audio/files.ts', '/src/sim/AirMass.ts', '/src/audio/warningTone.ts'].map((f) => import(f)));
  let r = 12345; const random = () => ((r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const ctx = new OfflineAudioContext(2, Math.round(o.sec * 44100), 44100);
  const plane = new AircraftAudio(ctx, SOUNDS), sky = new WeatherAudio(ctx, plane.output, WEATHER_SOUNDS, random);
  await Promise.all([plane.load(fetchSound), sky.load(fetchWeatherSound)]);
  if (o.stem === 'weather') plane.setVolume('master', 0); if (o.stem === 'plane') sky.setVolume('master', 0);
  if (o.mute) plane.setVolume('warnings', 0); // the same mix without the tone, to compare with
  plane.start(); sky.start();
  const lerp = (k, t) => { let i = 0; while (i < k.length - 2 && t >= k[i + 1][0]) i++; const [a, x] = k[i], [b, y] = k[Math.min(i + 1, k.length - 1)]; return b <= a ? y : x + (y - x) * Math.min(1, Math.max(0, (t - a) / (b - a))); };
  const eng = () => ({ n: 0, lit: false, ab: 0 });
  const airs = { rain: new AirMass('rain', 71, 4), storm: new AirMass('storm', 71, 9) }; for (const a of Object.values(airs)) a.settle(5);
  const shots = (o.shots ?? []).slice(), bolts = (o.bolts ?? []).slice(), tones = (o.tones ?? []).slice(), h = 0.02;
  for (let t = 0; t < o.sec; t += h) {
    const v = (k, d = 0) => o.keys[k] === undefined ? d : typeof o.keys[k] === 'number' ? o.keys[k] : lerp(o.keys[k], t);
    const storm = t >= (o.stormFrom ?? Infinity), air = airs[storm ? 'storm' : 'rain'];
    for (let i = 0; i < 2; i++) air.step(h / 2, 5, Math.max(5, v('height')), v('ias'));
    const L = { n: v('nL'), lit: v('nL') > 0.25, ab: v('ab') }, R = { n: v('nR'), lit: v('nR') > 0.25, ab: v('ab') }, inside = v('interior', 1) > 0.5;
    plane.update({ interior: inside, camDist: v('camDist'), camFront: 0.3, left: L, right: R, gtde: v('gtde'), groundPower: false, powered: v('powered') > 0.5, hydraulic: Math.min(1, v('nR') * 1.4), hydFlow: 0,
      ias: v('ias'), alpha: v('alpha', 3), g: 1, mach: v('ias') / 340, gear: v('gear', 1), airbrake: 0, flaps: 0, canopy: v('canopy'), chute: 0, gearMoving: v('gear', 1) > 0 && v('gear', 1) < 1, canopyMoving: false,
      onGround: v('ground', 1) > 0.5, groundSpeed: v('ias') * (v('ground', 1) > 0.5 ? 1 : 0), brake: 0, pilotBreathing: true }, t);
    const s = { rain: v('rain'), wind: air.speed, meanWind: air.mean, windLevel: storm ? 1 : 0.6, interior: inside, canopy: v('canopy'), camDist: v('camDist'), ias: v('ias'), groundSpeed: v('ias') * (v('ground', 1) > 0.5 ? 1 : 0), wetRoll: v('ground', 1) > 0.5 };
    sky.update(s, t);
    while (shots.length && shots[0][0] <= t) { const [, id, g] = shots.shift(); plane.shot({ id, gain: g ?? 1, rate: 1, pan: 0 }, t); }
    while (bolts.length && bolts[0][0] <= t) { const [, d] = bolts.shift(); sky.thunder(d, v('above'), s, t); }
    while (tones.length && tones[0] <= t) { const a = tones.shift(); warningTone(ctx, plane.buses.warnings, a); sky.giveWay(a); }
  }
  const b = await ctx.startRendering(), out = new Float32Array(b.length * 2);
  for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < b.length; i++) out[i * 2 + c] = d[i]; }
  const u = new Uint8Array(out.buffer); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
  return btoa(s);
}"""
SR = 44100
# time, value. Engine starts are shortened: they take about 40 s each in the game.
SAMPLE = dict(sec=74, stormFrom=54, keys=dict(
    rain=[[0, .62], [47, .62], [50, 0], [53.5, 0], [54.2, 1], [74, 1]], canopy=0, powered=[[0, 0], [11.4, 0], [11.5, 1], [53.7, 1], [53.8, 0]],
    gtde=[[12, 0], [14, 1], [25, 1], [28, 0]], nR=[[14.5, 0], [21, .70], [31, .70], [34, 1], [53.4, 1], [53.9, 0]], nL=[[19, 0], [25.5, .70], [31, .70], [34, 1], [53.4, 1], [53.9, 0]],
    ias=[[33, 0], [45, 78], [53.4, 150], [53.9, 0]], ground=[[45, 1], [45.02, 0], [53.8, 0], [53.82, 1]], gear=[[47, 1], [50, 0], [53.8, 0], [53.82, 1]], alpha=[[33, 0], [44, 0], [46, 10], [53, 5], [54, 0]], height=[[45, 0], [53, 700], [53.8, 0]], above=0),
    shots=[[11.5, 'contactor'], [16.6, 'light-off'], [21.2, 'light-off'], [47, 'gear-unlock'], [50, 'gear-lock']], bolts=[[57.6, 950], [62.5, 6800], [68.4, 2100]])


def render(page, spec):
    return np.frombuffer(base64.b64decode(page.evaluate(JS, spec)), np.float32).reshape(-1, 2).astype(float)


def db(x): return 10 * np.log10(np.maximum(x, 1e-12))


def spectrum(x):
    n = 8192; w = np.hanning(n); m = x.mean(1); f = np.fft.rfftfreq(n, 1 / SR)
    return f, np.mean([np.abs(np.fft.rfft(m[i:i + n] * w)) ** 2 for i in range(0, len(m) - n, n // 2)], axis=0) / (w ** 2).sum() / n * 2


def aweight(f):
    f2 = np.maximum(f, 1) ** 2
    return (1.2589 * 12194 ** 2 * f2 ** 2 / ((f2 + 20.6 ** 2) * np.sqrt((f2 + 107.7 ** 2) * (f2 + 737.9 ** 2)) * (f2 + 12194 ** 2))) ** 2


BANDS = [(40, 200), (200, 800), (800, 2500), (2500, 6000), (6000, 14000)]
STATES = {
    'parked, rain': dict(rain=.62), 'parked, storm': dict(rain=1, storm=1), 'idle, rain': dict(rain=.62, nL=.7, nR=.7), 'idle, storm': dict(rain=1, storm=1, nL=.7, nR=.7),
    'military, 0 m/s': dict(rain=.62, nL=1, nR=1), 'military, 40 m/s': dict(rain=.62, nL=1, nR=1, ias=40), 'military, 75 m/s': dict(rain=.62, nL=1, nR=1, ias=75),
    'afterburner, 75 m/s': dict(rain=.62, nL=1, nR=1, ab=1, ias=75), 'approach, 80 m/s': dict(rain=.62, nL=.85, nR=.85, ias=80, ground=0), 'cruise, 170 m/s': dict(rain=.62, nL=.88, nR=.88, ias=170, ground=0, gear=0),
    'open canopy, parked': dict(rain=.62, canopy=1), 'open canopy, idle': dict(rain=.62, canopy=1, nL=.7, nR=.7), 'outside, parked': dict(rain=.62, interior=0, camDist=20),
}


def levels(page):
    print(f"{'state':24}{'rain dBA':>9}{'plane dBA':>10}   rain minus plane by band " + ' '.join(f'{a}-{b}' for a, b in BANDS))
    for name, k in STATES.items():
        k = {'powered': 1, **k}; storm = k.pop('storm', 0); p = {}
        for stem in ('weather', 'plane'):
            f, P = spectrum(render(page, dict(sec=5, stem=stem, stormFrom=0 if storm else 1e9, keys=k))[SR:]); p[stem] = P
        A = aweight(f); band = [db(p['weather'][(f >= a) & (f < b)].sum()) - db(p['plane'][(f >= a) & (f < b)].sum()) for a, b in BANDS]
        print(f"{name:24}{db((p['weather'] * A).sum()):9.1f}{db((p['plane'] * A).sum()):10.1f}   " + ' '.join(f'{v:+6.1f}' for v in band))


def warnings(page):
    """The tone in its loudest 60 ms against everything else in its third of an octave: clear sky, storm, and storm with a near clap at that moment."""
    sl = slice(int(2.02 * SR), int(2.08 * SR)); n = sl.stop - sl.start; f = np.fft.rfftfreq(n * 4, 1 / SR); w = np.hanning(n); third = (f > 880 / 2 ** (1 / 6)) & (f < 880 * 2 ** (1 / 6))
    q = lambda z: db((np.abs(np.fft.rfft(z[sl].mean(1) * w, n * 4)) ** 2)[third].sum())
    for name, k in {'parked': {}, 'afterburner 75 m/s': dict(nL=1, nR=1, ab=1, ias=75), 'afterburner, open canopy': dict(nL=1, nR=1, ab=1, ias=30, canopy=1), '100 m/s': dict(nL=.95, nR=.95, ias=100, ground=0)}.items():
        out = []
        for rain, bolts in ((0, []), (1, []), (1, [[1.9, 1000]])):
            spec = dict(sec=2.4, stormFrom=0 if rain else 1e9, keys={'powered': 1, 'rain': rain, **k}, bolts=bolts, tones=[2.0]); out.append(q(render(page, spec)) - q(render(page, {**spec, 'mute': 1})))
        print(f'warning tone, {name:26} over clear {out[0]:5.1f} dB, storm {out[1]:5.1f} dB, storm with near thunder {out[2]:5.1f} dB')


def drops(page):
    from scipy.signal import butter, find_peaks, sosfiltfilt
    for storm in (0, 1):
        x = sosfiltfilt(butter(2, [700, 7000], 'band', fs=SR, output='sos'), render(page, dict(sec=20, stem='weather', stormFrom=0 if storm else 1e9, keys=dict(rain=1 if storm else .62)))[SR * 2:].mean(1))
        e = np.sqrt(np.convolve(x ** 2, np.ones(132) / 132, 'same')); m = np.median(e)
        print('storm' if storm else 'rain', 'parked: taps a second over the patter by', {f'{d} dB': round(len(find_peaks(e, height=m * 10 ** (d / 20), distance=900)[0]) / 18, 1) for d in (6, 9, 12, 15, 18)})


if __name__ == '__main__':
    with sync_playwright() as p:
        b = p.chromium.launch(); page = b.new_page(); page.goto('http://127.0.0.1:5173/data/weather.json')
        page.on('console', lambda m: print(m.text))
        if sys.argv[1] == 'levels': levels(page)
        elif sys.argv[1] == 'drops': drops(page)
        elif sys.argv[1] == 'warnings': warnings(page)
        else:
            x = render(page, SAMPLE); print('peak', np.abs(x).max().round(3)); wavfile.write(sys.argv[2], SR, (np.clip(x, -1, 1) * 32767).astype(np.int16))
            for t in range(0, 74, 2): print(t, round(float(db((x[t * SR:(t + 2) * SR] ** 2).mean())), 1), end='  ')
            print()
        b.close()
