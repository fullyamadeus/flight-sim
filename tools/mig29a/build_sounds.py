#!/usr/bin/env python3
"""Builds the MiG-29A sound set. usage: build_sounds.py <MiG-29_9-12 checkout> <f16 checkout> <out dir>
Needs numpy, scipy, ffmpeg (libmp3lame). Loops are stored with PAD s of their own continuation on both sides, so playback
between PAD and PAD + length is seamless whatever delay the MP3 decoder adds. Lengths go to sounds.json."""
import sys, os, json, subprocess
import numpy as np
from scipy.signal import butter, sosfiltfilt
MIG, F16, OUT = sys.argv[1] + '/Sounds/', sys.argv[2] + '/Sounds/', sys.argv[3]
SR, PAD = 44100, 0.15
rng = np.random.default_rng(29)
def load(p): return np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', p, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout, np.float32).astype(float)
def filt(x, lo=None, hi=None, o=2):
    if lo: x = sosfiltfilt(butter(o, lo, 'high', fs=SR, output='sos'), x)
    if hi: x = sosfiltfilt(butter(o, hi, 'low', fs=SR, output='sos'), x)
    return x
def level(x, rms):
    x = x - x.mean(); x = x * rms / np.sqrt((x ** 2).mean()); return np.tanh(x / .95) * .95 if np.abs(x).max() > .95 else x
def flatten(x, win=.35):
    """Evens out slow loudness swings so the loop does not pump."""
    n = int(win * SR); e = np.sqrt(np.convolve(np.pad(x ** 2, n, 'reflect'), np.ones(n) / n, 'same')[n:-n]); return x / np.maximum(e, e.max() * .2)
def loop(x, fade=.35):
    """Crossfaded loop; the cut is placed where both ends agree best."""
    F = int(fade * SR); best = (-9, 0)
    for s in range(0, min(4000, len(x) // 6), 3):
        a, b = x[:F:4], x[len(x) - s - F:len(x) - s][::4]; c = a @ b / np.sqrt((a @ a) * (b @ b) + 1e-12)
        if c > best[0]: best = (c, s)
    c, s = best; x = x[:len(x) - s] if s else x; t = np.linspace(0, 1, F); N = len(x)
    g = np.sqrt(1 / np.maximum(t**2 + (1-t)**2 + 2*max(c, 0)*t*(1-t), .25))      # constant power for the measured correlation
    y = x[:N - F].copy(); y[:F] = (x[:F] * t + x[N - F:] * (1 - t)) * g; return y
def noise(sec, color=0):
    """Periodic noise, so it loops by construction. color 0 white, 1 pink, 2 brown."""
    n = int(sec * SR); f = np.fft.rfftfreq(n, 1 / SR); f[0] = 1; s = (rng.normal(size=len(f)) + 1j * rng.normal(size=len(f))) / f ** (color / 2); s[f < 18] = 0
    x = np.fft.irfft(s, n); return x / x.std()
def pband(x, lo, hi, o=2):
    n = len(x); f = np.fft.rfftfreq(n, 1 / SR); f[0] = 1e-3; h = 1 / np.sqrt((1 + (lo / f) ** (2 * o)) * (1 + (f / hi) ** (2 * o))); y = np.fft.irfft(np.fft.rfft(x) * h, n); return y / y.std()
meta = {}
def save(name, x, is_loop, rms, kbps=112):
    x = level(x, rms); L = len(x) / SR
    if is_loop: p = int(PAD * SR); x = np.concatenate([x[-p:], x, x[:p * 2]])
    else: k = min(200, len(x) // 4); x = x.copy(); x[-k:] *= np.linspace(1, 0, k); x = np.concatenate([x, np.zeros(1500)])
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', f'{kbps}k', f'{OUT}/{name}.mp3'], input=x.astype(np.float32).tobytes(), check=True)
    meta[name] = {'loop': [PAD, round(PAD + L, 5)]} if is_loop else {}
# ---- engine loops (recordings)
save('eng-whine', loop(flatten(load(MIG + 'engines/RD-33_cleaned.wav'))), True, .16)
save('eng-intake', loop(load(MIG + 'base/thrust_front.wav')), True, .16)
save('eng-roar', loop(load(MIG + 'base/thrust_no_mids.wav')), True, .20)
save('eng-mil', loop(load(MIG + 'base/thrust_max.wav')), True, .22)
save('eng-far', loop(flatten(load(MIG + 'base/afterburner_distance.wav'))), True, .18)
save('cabin-l', loop(flatten(load(MIG + 'base/interior_mil_left.wav'))), True, .18)
save('cabin-r', loop(flatten(load(MIG + 'base/interior_mil_right.wav'))), True, .18)
save('eng-ab', loop(load(F16 + 'exhaust_loop.wav')), True, .22)
save('gtde', loop(flatten(load(F16 + 'turbojet_fan.wav'))[:SR * 5]), True, .15)
save('ground-power', loop(load(F16 + 'gpu-running.wav')), True, .14)
# ---- systems (recordings)
save('canopy-motor', loop(flatten(load(F16 + 'f16_canopy.wav'))[SR:SR * 5]), True, .13)
save('canopy-lock', load(F16 + 'f16_canopy_lock.wav')[-int(1.0 * SR):], False, .15)
save('gear-unlock', load(F16 + 'gear-open.wav'), False, .13)
save('gear-lock', load(F16 + 'gear-lock.wav'), False, .13)
save('gear-transit', loop(flatten(load(F16 + 'gear-transit.wav'))), True, .13)
save('ground-roll', loop(flatten(load(F16 + 'ground_roll.wav'))), True, .18)
save('breathing', loop(filt(load(F16 + 'breathing.wav'), 120, 6000), .2), True, .05)
# ---- synthesised loops
b = noise(6, 1); save('wind', pband(b, 60, 5000, 1), True, .16)
low = pband(noise(5, 1), 18, 140); n = len(low); t = np.arange(n) / SR
save('buffet', low * (.55 + .45 * np.sin(2 * np.pi * 11 * t) * np.sin(2 * np.pi * .8 * t)), True, .22)
imp = np.zeros(n); k = rng.integers(0, n, 420); imp[k] = rng.exponential(1, 420) ** 1.5 * rng.choice([1, -.4], 420)
save('ab-crackle', pband(imp, 90, 2600, 1) + .35 * pband(noise(5, 2), 25, 200), True, .17)
t4 = np.arange(SR * 4) / SR
save('hydraulics', sum(np.sin(2 * np.pi * f * t4 + f) / (i + 1.5) for i, f in enumerate((187, 374, 561, 1122, 1683))) + .5 * pband(noise(4, 1), 300, 3000), True, .10)
save('avionics', sum(a * np.sin(2 * np.pi * f * t4 + f) for f, a in ((400, 1), (800, .45), (1200, .3), (2000, .12), (100, .3))) * .35 + 1.0 * pband(noise(4, 1), 180, 2200), True, .08)
sq = np.sin(2 * np.pi * 1910 * t4 + 3 * np.sin(2 * np.pi * 7.5 * t4)) + .5 * np.sin(2 * np.pi * 2874 * t4 + 2 * np.sin(2 * np.pi * 5 * t4))
save('brake-squeal', sq * (.6 + .4 * np.sin(2 * np.pi * 3.25 * t4)) + .8 * pband(noise(4, 0), 1200, 5000), True, .09)
# ---- synthesised one-shots
def env(n, a, d): t = np.arange(n) / SR; return np.minimum(t / a, 1) * np.exp(-t / d)
def thump(f0, f1, d, sec, nz=.5, nhi=600):
    n = int(sec * SR); t = np.arange(n) / SR; f = f1 + (f0 - f1) * np.exp(-t / (d * .4)); return np.sin(2 * np.pi * np.cumsum(f) / SR) * env(n, .003, d) + nz * filt(rng.normal(size=n), 40, nhi) * env(n, .002, d * .7)
def whoomp(sec, att, dec, hi): n = int(sec * SR); return filt(rng.normal(size=n), 25, hi) * env(n, att, dec) + .8 * thump(70, 34, dec * .8, sec, 0)
save('light-off', whoomp(2.2, .25, .55, 420), False, .15)
save('ab-light', whoomp(1.6, .03, .35, 900), False, .20)
save('chute', np.concatenate([.35 * filt(rng.normal(size=int(.35 * SR)), 500, 5000) * np.linspace(.2, 1, int(.35 * SR)), whoomp(1.2, .004, .16, 1400)]), False, .16)
td = load(F16 + 'touchdown.wav'); n = len(td); chirp = filt(rng.normal(size=n), 700, 2600) * env(n, .008, .09)
save('touchdown', td / np.abs(td).max() + .8 * chirp, False, .20)
n = int(.9 * SR); save('air-release', filt(rng.normal(size=n), 1800, 9000) * env(n, .008, .22), False, .07)
save('contactor', thump(210, 120, .03, .3, 1.2, 2600), False, .10)
n = int(3.2 * SR); save('crash', whoomp(3.2, .004, .7, 2600) + .5 * filt(rng.normal(size=n), 900, 6000) * env(n, .01, .5) * (rng.random(n) > .5), False, .26)
def hit(modes, d, nz, sec=.16, bright=5000):
    """One mechanical contact: damped resonances of the part and panel plus a short burst of noise."""
    n = int(sec * SR); t = np.arange(n) / SR; y = np.zeros(n)
    for f, a in modes: f *= rng.uniform(.96, 1.04); y += a * np.sin(2 * np.pi * f * t + rng.uniform(0, 6)) * np.exp(-t / (d * rng.uniform(.8, 1.2) * (900 / f) ** .4))
    return y * np.minimum(t / .0004, 1) + nz * filt(rng.normal(size=n), 900, bright) * np.exp(-t / .0022)
def seq(parts, sec):
    y = np.zeros(int(sec * SR))
    for at, g, h in parts: i = int(at * SR); m = min(len(h), len(y) - i); y[i:i + m] += g * h[:m]
    return y
P = [(310, .5), (720, .6), (1480, .9), (2650, .8), (4300, .45)]     # toggle in a metal panel
B = [(420, .5), (980, .8), (2100, .5), (3300, .25)]                 # plastic push-button
K = [(1250, .6), (2900, .9), (5200, .6)]                            # rotary detent
H = [(140, 1), (260, .9), (610, .6), (1300, .35), (2300, .2)]       # heavy lever or handle
for v in (1, 2, 3):
    save(f'toggle-{v}', seq([(0, .22, hit(P, .004, .5)), (.021 + .004 * v, 1, hit(P, .009, 1.2))], .2), False, .07)
    save(f'button-{v}', seq([(0, .8, hit(B, .006, .5)), (.075 + .008 * v, .45, hit(B, .005, .5))], .25), False, .055)
    save(f'knob-{v}', seq([(0, 1, hit(K, .003, .6, .08))], .1), False, .045)
    save(f'guard-{v}', seq([(0, .35, hit(P, .004, .8)), (.06, 1, hit([(520, .8)] + P, .012, 1))], .28), False, .07)
    save(f'lever-{v}', seq([(0, .4, hit(H, .012, .6)), (.11 + .01 * v, 1, hit(H, .022, .9, .3))], .45), False, .10)
json.dump(meta, open(OUT + '/sounds.json', 'w'), indent=1)
print(len(meta), 'sounds', sum(os.path.getsize(f'{OUT}/{m}.mp3') for m in meta) // 1024, 'KiB')
