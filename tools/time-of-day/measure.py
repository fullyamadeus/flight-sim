"""
Frame time, triangles and draw calls of a build, day against night. measure.py [url] [presets] [--vsync]
Without --vsync: milliseconds per frame, drawn as fast as the graphics chip allows, each frame waited for.
With it: the frame rate that the screen shows. Day and night take turns, so that heat and other load hit both.
"""
import sys
from playwright.sync_api import sync_playwright
from scenes import GPU, begin, page_for

SCENES = {'stand': ('stand_outside', {}), 'stand cockpit': ('stand_cockpit', {}), 'runway 07': ('runway07', {}), 'low field': ('low_field', {}), '5000 m': ('high_5000', {}), 'approach': ('approach_1', {})}
FAST = """(n) => { const gl = world.renderer.getContext(), px = new Uint8Array(4), wait = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px), t = [];
  for (let i = 0; i < 8; i++) { __frame(0); wait(); }
  for (let i = 0; i < n; i++) { const a = performance.now(); __frame(0); wait(); t.push(performance.now() - a); }
  t.sort((a, b) => a - b); const r = world.renderer.info.render; return [t[n >> 1], r.calls, r.triangles]; }"""
SHOWN = """async (ms) => { session.paused = true; __release(); await new Promise((r) => setTimeout(r, 300)); const a = performance.now(); let n = 0, on = true;
  const f = () => { n++; if (on) requestAnimationFrame(f); }; requestAnimationFrame(f);
  await new Promise((r) => setTimeout(r, ms)); on = false; const v = n * 1000 / (performance.now() - a); const i = world.renderer.info.render; session.paused = false; return [v, i.calls, i.triangles]; }"""

if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    url = args[0] if args else 'http://127.0.0.1:5173/'
    presets = (args[1] if len(args) > 1 else 'low,medium,high').split(',')
    vsync, dayonly = '--vsync' in sys.argv, '--day' in sys.argv
    with sync_playwright() as p:
        for q in presets:
            b = p.chromium.launch(args=GPU)
            page = page_for(b, url, q)
            for label, (scene, more) in SCENES.items():
                got = {'day': [], 'night': []}
                for _ in range(1 if vsync else 2):
                    for t in (['day'] if dayonly else ['day', 'night']):
                        begin(page, scene, t, **more)
                        got[t].append(page.evaluate(SHOWN, 1200) if vsync else page.evaluate(FAST, 40))
                r = {t: (min(v)[0], v[0][1], v[0][2]) for t, v in got.items() if v}
                print(f'{q:7}{label:14}' + '  '.join(f'{t}: {v[0]:6.2f} {"fps" if vsync else "ms"} {v[1]:4} calls {v[2] / 1000:6.0f}k' for t, v in r.items()) + ('' if vsync or dayonly else f"  night-day {r['night'][0] - r['day'][0]:+.2f} ms"), flush=True)
            if page.errors: print(page.errors[:5])
            b.close()
