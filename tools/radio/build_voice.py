#!/usr/bin/env python3
"""Records every line of data/radio/phrases.json and writes data/radio/clips.json.

pip install piper-tts praat-parselmouth scipy numpy soundfile ; ffmpeg on the PATH
Voices: python -m piper.download_voices ru_RU-dmitri-medium ru_RU-denis-medium ru_RU-irina-medium
Usage:  python tools/radio/build_voice.py --voices DIR [--only w.gear g.check.1 | --missing] [--asr DIR]
--missing records only the lines that have no clip yet.
The short lines of the talk-down ("live") are spoken a little slower, with a milder radio effect, and get up to 16 takes.
With --only they are judged between two other clips, as part of a call, which finds the takes that work in play.
Every run gives slightly different takes (Piper is random). With --asr (pip install sherpa-onnx, and
the folder sherpa-onnx-nemo-ctc-giga-am-v2-russian-2025-04-19 from the sherpa-onnx releases) up to
eight takes are made and the one that a speech recogniser understands best is kept.
"""
import argparse, difflib, glob, hashlib, json, os, re, subprocess, warnings
warnings.filterwarnings("ignore")
import numpy as np, parselmouth, soundfile as sf
from parselmouth.praat import call
from piper import PiperVoice, SynthesisConfig
from scipy.signal import butter, resample_poly, sosfilt

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
OUT = os.path.join(ROOT, "data", "radio")
SR = 22050
# voice, length (below 1 is faster), formant ratio, pitch median in Hz, pitch range
VOICES = {"pilot": ("dmitri", 0.94, 0.95, 150, 1.0),
          "gc": ("denis", 0.90, 0.96, 122, 1.1),
          "command": ("dmitri", 1.0, 0.87, 100, 0.85),   # the pilot's voice, much deeper
          "warning": ("irina", 0.88, 1.06, 205, 0.85)}

# band in Hz, drive and noise of the talk-down
LIVE = (220, 3800, 1.7, 0.0045)
LIVE_SLOWER = 1.055
# single lines that are slower than the rest of their voice
SLOWER = {"p.int.call": 1.12, "g.alert": 1.08}
# lines in English: the Russian recogniser cannot judge them, so listen to them
ENGLISH = {"p.int.call"}
# delivered like the line at the stand, but with the sound of the radio: the player may be taxiing by then
AIR = {"g.hurry", "g.tooLate"}

def band(x, lo, hi, order=3):
    return sosfilt(butter(order, [lo, hi], "band", fs=SR, output="sos"), x)

def norm(x, rms):
    loud = np.abs(x) > 0.05 * np.abs(x).max()
    return x * rms / np.sqrt(np.mean(x[loud] ** 2))

def fade(x, s=0.004):
    n = int(s * SR); x = x.copy(); x[:n] *= np.linspace(0, 1, n); x[-n:] *= np.linspace(1, 0, n); return x

def click(rng, s, level):
    n = int(s * SR); return level * band(rng.standard_normal(n), 500, 3500, 2) * np.exp(-np.linspace(0, 7, n))

def channel(x, who, ch, rng, live=False):
    """What the line sounds like in the pilot's headset."""
    if ch == "cockpit":                       # tape-like voice warning, clean
        x = fade(np.tanh(1.5 * norm(band(x, 250, 6000, 2), 0.2)))
        return np.concatenate([np.zeros(int(0.3 * SR)), x])   # the tone comes first
    far = who in ("gc", "command") and ch == "radio"       # over the air
    lo, hi, drive, noise = (320, 3400, 2.8, 0.0065) if far else (300, 3600, 2.0, 0.004)
    if live: lo, hi, drive, noise = LIVE       # milder: two words alone are hard to understand through the full effect
    lead, tail = int((0.16 if far else 0.07) * SR), int((0.20 if far else 0.08) * SR)
    if live: lead, tail = int(0.03 * SR), int(0.14 * SR)   # one call of the talk-down is made of several clips: the key stays pressed
    x = np.concatenate([np.zeros(lead), x, np.zeros(tail)])
    x = np.tanh(drive * norm(band(x, lo, hi), 0.2))
    hiss = band(rng.standard_normal(len(x)), 500, hi, 2); hiss /= np.sqrt(np.mean(hiss ** 2))
    if far:                                   # slow fading and light crackle
        t = np.arange(len(x)) / SR; ph = rng.uniform(0, 6.28, 2)
        x = x * (1 + 0.10 * np.sin(2 * np.pi * 0.9 * t + ph[0]))
        hiss *= 1 + 0.4 * np.sin(2 * np.pi * 0.6 * t + ph[1])
        for i in rng.integers(0, len(x) - 400, 0 if live else max(1, len(x) // SR)):
            hiss[i:i + 300] += rng.uniform(2, 5) * rng.standard_normal(300) * np.exp(-np.linspace(0, 6, 300))
    x = norm(band(x, lo * 0.8, hi * 1.1, 2), 0.15) + noise * hiss
    if live: return fade(x)
    key = click(rng, 0.012, 0.35 if far else 0.22)
    x[:len(key)] += key
    if far:                                   # squelch tail
        q = click(rng, 0.11, 0.35); x = np.concatenate([x, q])
    else:
        x[-len(key):] += key * 0.7
    return fade(x)

def speak(voice, text, who, slower=1.0):
    _, length, formant, pitch, rng_ = VOICES[who]
    length *= slower
    cfg = SynthesisConfig(length_scale=length, noise_scale=0.55, noise_w_scale=0.6)
    parts = []
    for c in voice.synthesize(text, cfg):
        parts += [c.audio_float_array.astype(float), np.zeros(int(0.09 * SR))]
    x = np.concatenate(parts[:-1])
    on = np.flatnonzero(np.abs(x) > 0.01 * np.abs(x).max())
    x = x[max(0, on[0] - 220):on[-1] + 660]
    return call(parselmouth.Sound(x, SR), "Change gender", 70, 350, formant, pitch, rng_, 1.0).values[0]

def plain(t):
    return re.sub(r"[^а-я ]", "", t.lower().replace("ё", "е").replace("-", " "))

def listener(folder):
    """Returns a function: how much of the text (0 to 1) is understood from a clip."""
    import sherpa_onnx
    r = sherpa_onnx.OfflineRecognizer.from_nemo_ctc(model=glob.glob(os.path.join(folder, "*.onnx"))[0],
        tokens=os.path.join(folder, "tokens.txt"), num_threads=2, feature_dim=64)
    def heard(y, pad):
        y = np.concatenate([np.zeros(int(pad * SR)), y, np.zeros(int(pad * SR))])
        s = r.create_stream(); s.accept_waveform(16000, resample_poly(y, 320, 441).astype(np.float32)); r.decode_stream(s)
        return plain(s.result.text)
    def score(y, ru):
        want = plain(ru.replace("521-й", "пятьсот двадцать первый").replace("SR-71", "эсэр семьдесят один").replace("07", "ноль семь").replace("ФРГ", "федеративной германии")
                     .replace("14", "четырнадцать").replace("20", "двадцать").replace("4 ", "четыре ").replace("5 ", "пять ").replace("8 ", "восемь "))
        return max(difflib.SequenceMatcher(None, want, heard(y, pad)).ratio() for pad in (0, 0.3))
    return score

def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--voices", required=True); ap.add_argument("--only", nargs="*"); ap.add_argument("--missing", action="store_true"); ap.add_argument("--asr")
    a = ap.parse_args()
    phrases = json.load(open(os.path.join(OUT, "phrases.json"), encoding="utf-8"))["phrases"]
    idx = os.path.join(OUT, "clips.json")
    clips = json.load(open(idx))["clips"] if (a.only or a.missing) and os.path.exists(idx) else {}
    os.makedirs(os.path.join(OUT, "audio"), exist_ok=True)
    loaded = {}
    score = listener(a.asr) if a.asr else None
    byid = {p["id"]: p for p in phrases}
    def between(y, p):
        """The take as the middle of a call."""
        side = [sf.read(os.path.join(OUT, "audio", clips[i][0]["file"]))[0] for i in ("g.par.km.9", "g.par.glide")]
        return np.concatenate([side[0], y, side[1]]), " ".join(byid[i]["say"] for i in ("g.par.km.9", p["id"], "g.par.glide"))
    for p in phrases:
        if a.only and p["id"] not in a.only: continue
        if a.missing and p["id"] in clips: continue
        name = VOICES[p["who"]][0]
        if name not in loaded:
            loaded[name] = PiperVoice.load(glob.glob(os.path.join(a.voices, "**", f"ru_RU-{name}-medium.onnx"), recursive=True)[0])
        clips[p["id"]] = []
        live = p.get("live", False)
        for k in range(p["takes"]):
            seed = int(hashlib.md5(f"{p['id']}{k}".encode()).hexdigest()[:8], 16)
            best = -1
            english = p["id"] in ENGLISH
            for _ in range((16 if live else 8) if score and not english else 1):
                t = channel(speak(loaded[name], p.get("say", p["ru"]), p["who"], LIVE_SLOWER if live else SLOWER.get(p["id"], 1)), p["who"], "radio" if p["id"] in AIR else p["ch"], np.random.default_rng(seed), live)
                t *= min(1, 0.89 / np.abs(t).max())
                q = score(*between(t, p)) if score and live and a.only and p["id"] not in ("g.par.km.9", "g.par.glide") else score(t, p["say"] if "[[" not in p.get("say", "[[") else p["ru"]) if score and not english else 0
                if q > best: best, y = q, t
                if best > 0.995: break
            if score and not english and best < 0.93: print(p["id"], round(best, 2))
            f = f"{p['id']}.{k + 1}.mp3"
            sf.write("/tmp/_r.wav" if os.name != "nt" else "_r.wav", y, SR)
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", "/tmp/_r.wav" if os.name != "nt" else "_r.wav",
                            "-c:a", "libmp3lame", "-b:a", "56k", os.path.join(OUT, "audio", f)], check=True)
            clips[p["id"]].append({"file": f, "seconds": round(len(y) / SR, 2)})
    clips = {p["id"]: clips[p["id"]] for p in phrases}        # lines that no longer exist go
    used = {c["file"] for v in clips.values() for c in v}
    for f in os.listdir(os.path.join(OUT, "audio")):
        if f not in used: os.remove(os.path.join(OUT, "audio", f))
    json.dump({"clips": clips}, open(idx, "w"), indent=1)
    print(len(clips), "lines,", sum(len(c) for c in clips.values()), "clips")

main()
