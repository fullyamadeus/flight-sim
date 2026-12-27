#!/usr/bin/env python3
"""Builds the weather sounds from recordings. usage: build_sounds.py <fgdata checkout> <folder with the Commons files> <out dir>
Needs numpy, scipy, ffmpeg (libmp3lame). The Commons files, with authors and licences: CREDITS.md. Expected names:
tent.ogg (Regen in de tent), bolts.ogg (Storm thunderbolts), rbh.ogg (Rhumphries - rbh-thunder-storm), bidgee.ogg (Thunder),
distant.flac (Distant storm in the city (5)). Loops keep PAD s of their own continuation on both sides, as in tools/mig29a."""
import json, os, subprocess, sys
import numpy as np
from scipy.signal import butter, find_peaks, lfilter, sosfiltfilt

FG, WM, OUT = sys.argv[1] + '/Sounds/', sys.argv[2] + '/', sys.argv[3]
SR, PAD = 44100, 0.15
rng = np.random.default_rng(45)

def load(p, a=0.0, sec=None):
    cut = ['-ss', str(a)] + (['-t', str(sec)] if sec else [])
    return np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', *cut, '-i', p, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout, np.float32).astype(float)
def filt(x, lo=None, hi=None, o=2):
    if lo: x = sosfiltfilt(butter(o, lo, 'high', fs=SR, output='sos'), x)
    if hi: x = sosfiltfilt(butter(o, hi, 'low', fs=SR, output='sos'), x)
    return x
def level(x, rms):
    x = x - x.mean(); x = x * rms / np.sqrt((x ** 2).mean()); return np.tanh(x / .95) * .95 if np.abs(x).max() > .95 else x
def flatten(x, win=1.5, least=.2):
    """Evens out slow swings, so that a loop has no loud place by which it is recognised."""
    n = int(win * SR); c = np.cumsum(np.concatenate([[0], np.pad(x ** 2, (n // 2, n - n // 2), 'reflect')])); e = np.sqrt((c[n:] - c[:-n])[:len(x)] / n); return x / np.maximum(e, e.max() * least)
def loop(x, fade=.8):
    """Crossfade of the end into the start, at constant power: rain at both ends is not related."""
    F = int(fade * SR); t = np.linspace(0, np.pi / 2, F); y = x[:-F].copy(); y[:F] = x[:F] * np.sin(t) + x[-F:] * np.cos(t); return y
def ring(x, modes):
    """Resonances of a plate: (Hz, damping s, gain)."""
    y = np.zeros_like(x)
    for f, d, g in modes: r = np.exp(-1 / (d * SR)); y += g * (1 - r) * 8 * lfilter([1], [1, -2 * r * np.cos(2 * np.pi * f / SR), r * r], x)
    return y

meta = {}
def save(name, x, is_loop, rms, kbps=96):
    x = level(x, rms); L = len(x) / SR
    if is_loop: p = int(PAD * SR); x = np.concatenate([x[-p:], x, x[:p * 2]])
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', f'{kbps}k', f'{OUT}/{name}.mp3'], input=x.astype(np.float32).tobytes(), check=True)
    meta[name] = {'loop': [PAD, round(PAD + L, 5)]} if is_loop else {}

TENT = WM + 'tent.ogg'
# ---- single drops, cut out of the quiet part, each where nothing else lands beside it. A little of the ring of thick acrylic glass is added.
SLOT, DROPS = .15, 24
quiet = filt(load(TENT, 200, 245), 180)
env = np.sqrt(np.convolve(filt(quiet, 900) ** 2, np.ones(66) / 66, 'same')); base = np.median(env)
at, _ = find_peaks(env, height=base * 5, distance=int(.02 * SR)); ms = lambda v: int(v * SR / 1000)
def clean(i, share):
    """No other tap close before it, nor while it rings."""
    return i > SR * .1 and i < len(quiet) - SR * .3 and env[i - ms(45):i - ms(9)].max() < env[i] * share and env[i + ms(14):i + ms(80)].max() < env[i] * share
for share in (.2, .25, .3, .35, .4, .45, .5):
    alone = [i for i in at if clean(i, share)]
    if len(alone) >= DROPS * 2 + 4: break
alone.sort(key=lambda i: -env[i] / env[i - ms(45):i - ms(9)].mean()); alone = sorted(alone[:DROPS])
n = int(SLOT * SR); sprite = []
for i in alone:
    a = i - int(.0025 * SR); d = quiet[a:a + n].copy(); t = np.arange(n) / SR
    d *= np.minimum(t / .0006, 1) * np.where(t < .02, 1, np.exp(-(t - .02) / .022)); d /= np.abs(d).max()
    k = rng.uniform(.85, 1.2); d = filt(d, 260) + .5 * ring(filt(d, 700), [(1150 * k, .006, .5), (2300 * k, .004, .5), (3900 * k, .0025, .35)])
    d[-300:] *= np.linspace(1, 0, 300); sprite.append(d / np.abs(d).max() * .8)
assert len(sprite) == DROPS, f'only {len(sprite)} single drops found'
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-c:a', 'pcm_s16le', f'{OUT}/drops.wav'], input=np.concatenate(sprite).astype(np.float32).tobytes(), check=True)
meta['drops'] = {'slot': SLOT, 'count': DROPS}
# ---- beds on the canopy. Two of each, of lengths without a common measure: together they repeat after many minutes.
glass = lambda x: filt(x, 170) + .35 * ring(filt(x, 600), [(1300, .004, .5), (2700, .003, .6), (4300, .002, .5)])
save('canopy-soft-1', loop(flatten(glass(load(TENT, 75, 24.3)))), True, .10)
save('canopy-soft-2', loop(flatten(glass(load(TENT, 222, 18.1)))), True, .10)
save('canopy-hard-1', loop(flatten(glass(load(TENT, 21, 20.7)))), True, .16)
save('canopy-hard-2', loop(flatten(glass(load(TENT, 43, 16.4)))), True, .16)
save('canopy-rush', loop(flatten(filt(load(FG + 'rain-windshield.wav'), 250), .4), .5), True, .16)
# ---- open rain on concrete and grass, and on the skin of the aircraft
save('rain-open-1', loop(flatten(filt(load(WM + 'rbh.ogg', 175, 27.5), 350))), True, .13)
save('rain-open-2', loop(flatten(filt(load(FG + 'rain.wav'), 200), .5), .6), True, .13)
skin = load(TENT, 126, 21.9)
save('rain-skin', loop(flatten(filt(skin, 300) * .5 + ring(filt(skin, 500), [(640, .012, .5), (1480, .009, .6), (3150, .006, .5)]))), True, .13)
# ---- wind round a parked aircraft
save('storm-wind', loop(flatten(filt(load(FG + 'wind1.wav'), 60), .8), .8), True, .15)
# ---- wheels on wet concrete: hiss of the water film with the patter of spray. Synthesised from noise and the rain recording.
m = int(9.3 * SR); f = np.fft.rfftfreq(m, 1 / SR); s = rng.normal(size=len(f)) + 1j * rng.normal(size=len(f)); s /= np.sqrt(1 + (1500 / np.maximum(f, 1)) ** 3) * np.sqrt(1 + (f / 9000) ** 4)
hiss = np.fft.irfft(s, m); hiss /= hiss.std(); sp = flatten(filt(load(TENT, 30, 10.1), 900), .5); sp = loop(sp / sp.std())[:m]
save('wet-roll', hiss * (.8 + .2 * np.sin(2 * np.pi * 7 * np.arange(m) / m * 9.3)) + .5 * np.pad(sp, (0, m - len(sp)), 'wrap'), True, .13)
# ---- thunder: each piece begins at its own first sound and fades into nothing before the next clap
def clap(p, a, sec, lo, hi, tail):
    x = filt(load(p, a, sec + 3), lo, hi); e = np.sqrt(np.convolve(x ** 2, np.ones(1000) / 1000, 'same')); i = max(0, int(np.argmax(e > e.max() * .22)) - int(.03 * SR))
    x = x[i:i + int(sec * SR)].copy(); t = np.arange(len(x)) / SR; x *= np.minimum(t / .015, 1); k = int(tail * SR); x[-k:] *= np.cos(np.linspace(0, np.pi / 2, k)) ** 2; return x
NEAR = [(WM + 'bolts.ogg', 84, 8), (WM + 'bolts.ogg', 65, 8), (WM + 'rbh.ogg', 83, 8.5), (WM + 'bidgee.ogg', 0, 9)]
FAR = [(WM + 'distant.flac', 108, 11), (WM + 'distant.flac', 31, 11), (WM + 'rbh.ogg', 42, 11), (WM + 'distant.flac', 71, 11)]
for k, (p, a, sec) in enumerate(NEAR, 1): save(f'thunder-near-{k}', clap(p, a, sec, 30, 9000, sec * .55), False, .20)
for k, (p, a, sec) in enumerate(FAR, 1): save(f'thunder-far-{k}', clap(p, a, sec, 25, 420, sec * .5), False, .18)
json.dump(meta, open(OUT + '/sounds.json', 'w'), indent=1)
print(len(meta), 'sounds', sum(os.path.getsize(f'{OUT}/{f}') for f in os.listdir(OUT) if f[-3:] in ('mp3', 'wav')) // 1024, 'KiB;', len(alone), 'drops of', len(at), 'taps, others below', share)
