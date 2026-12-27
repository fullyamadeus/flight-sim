"""Frame time of the weather against clear sky, in the production build. Medium and High at 1920 x 1080, Low at 1280 x 720.
  npx vite build --mode measure --outDir /some/folder && npx vite preview --outDir /some/folder --port 5180
  measure.py URL PRESET            ms per frame without vsync, each frame waited for (best of two medians), and draw calls, triangles
  measure.py URL PRESET --vsync    fps shown, while flying; the terrain gets 1.2 s to be built after the jump to the scene
  --only=1,3                       only these scenes of WHAT, counted from 0
Weathers take turns in each scene, so that heat hits all of them."""
import sys
from playwright.sync_api import sync_playwright
from wx import GPU, SCENES, begin, close_canopy, page_for

SCENES['cloud_top'] = dict(start='airborne', at=(-15000, -2000, 3130), heading=60, ias=600)
SCENES['in_cloud'] = dict(start='airborne', at=(-15000, -2000, 2000), heading=60, ias=600)
N = [('night', w) for w in ('clear', 'rain', 'storm')]; S = [('day', 'clear'), ('day', 'scattered')]
WHAT = [('stand cockpit', 'stand_cockpit', N + S), ('runway 07', 'runway07', N + S), ('low over field', 'low_field', N + S), ('approach 2 km', 'approach_2', N + S), ('inside cloud', 'in_cloud', N + S), ('above layer', 'cloud_top', [('night', 'clear'), ('night', 'overcast'), ('day', 'clear'), ('day', 'overcast')]), ('storm 1000 m', 'storm_1000', N[:1] + N[2:])]
FAST = """(n) => { const gl = world.renderer.getContext(), px = new Uint8Array(4), wait = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px), t = [];
  for (let i = 0; i < 6; i++) { __frame(16); wait(); }
  for (let i = 0; i < n; i++) { const a = performance.now(); __frame(16); wait(); t.push(performance.now() - a); }
  t.sort((a, b) => a - b); const r = world.renderer.info.render; return [t[n >> 1], r.calls, r.triangles]; }"""
SHOWN = """async (ms) => { __release(); await new Promise((r) => setTimeout(r, 1200)); const a = performance.now(); let n = 0, on = true;
  const f = () => { n++; if (on) requestAnimationFrame(f); }; requestAnimationFrame(f); await new Promise((r) => setTimeout(r, ms)); on = false; return [n * 1000 / (performance.now() - a), 0, 0]; }"""

if __name__ == '__main__':
    url, q = sys.argv[1:3]; vsync = '--vsync' in sys.argv; only = next((a[7:].split(',') for a in sys.argv if a.startswith('--only=')), None)
    with sync_playwright() as p:
        b = p.chromium.launch(args=GPU); page = page_for(b, url, q, (1280, 720) if q == 'low' else (1920, 1080))
        print(q, page.evaluate('() => [world.renderer.domElement.width, world.renderer.domElement.height].join(" x ")'), 'fps' if vsync else 'ms (difference to clear) calls triangles')
        for label, scene, looks in [WHAT[int(i)] for i in only] if only else WHAT:
            got = {k: [] for k in looks}
            for _ in range(1 if vsync else 2):
                for t, w in looks:
                    begin(page, scene, t, w, frames=4)
                    if scene == 'stand_cockpit': close_canopy(page, 4)
                    got[t, w].append(page.evaluate(SHOWN, 1500) if vsync else page.evaluate(FAST, 24))
            best = {k: min(v) for k, v in got.items()}
            print(f'{label:15}' + ' | '.join(f'{t} {w} {v[0]:.1f}' + ('' if vsync else ('' if w == 'clear' else f" ({v[0] - best[t, 'clear'][0]:+.1f})") + f' {v[1]} {v[2] // 1000}k') for (t, w), v in best.items()), flush=True)
        if page.errors: print(page.errors[:4])
        b.close()
