"""
Checks in the running game that need a real graphics chip. checks.py [url] [preset]
1. Six rounds of menu and flight at changing times: geometries, textures and shader programs do not grow.
2. Switching every light in flight compiles nothing, and no frame stalls.
3. Changing the time in the Sandbox does not stall the menu.
4. With all lights on, the frame stays in the budget of the preset (docs/PLAN.md: Low 180 draw calls, 200k triangles).
"""
import sys
from playwright.sync_api import sync_playwright
from scenes import GPU, SCENES, begin, page_for

BUDGET = {'low': (180, 200_000)}
STATE = "() => ({ g: world.renderer.info.memory.geometries, t: world.renderer.info.memory.textures, p: world.renderer.info.programs.length })"
# Frames with the work of the graphics chip waited for; returns the longest, ms.
TIMED = """([js, n]) => { const gl = world.renderer.getContext(), px = new Uint8Array(4); let most = 0; new Function(js)();
  for (let i = 0; i < n; i++) { const a = performance.now(); __frame(16); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); most = Math.max(most, performance.now() - a); } return most; }"""

if __name__ == '__main__':
    url = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:5173/'
    preset = sys.argv[2] if len(sys.argv) > 2 else 'low'
    bad = []
    def check(ok, text):
        print(('ok    ' if ok else 'FAILED ') + f'{preset}: {text}', flush=True)
        if not ok: bad.append(text)
    with sync_playwright() as p:
        b = p.chromium.launch(args=GPU)
        page = page_for(b, url, preset)
        seen = []
        for i, t in enumerate(['night', 'day', 'dusk', 'dawn', 'night', 'day']):
            # The same places in every round (what the first round draws for the first time comes on top once): terrain tiles once built are kept, which is no leak.
            for scene in ('stand_outside', 'runway07', 'coast_1000', 'approach_1'):
                begin(page, scene, t, chase=scene != 'approach_1')
            page.evaluate("() => { __frames(5); main.show?.('main'); session.leave(); __frames(5); }")
            page.evaluate("() => { for (const t of ['dawn', 'day', 'dusk', 'night']) { __time(t); __frames(2); } }")
            page.evaluate("() => main.hide()")
            seen.append(page.evaluate(STATE))
        check(all(s == seen[1] for s in seen[1:]), f'six rounds keep geometries, textures, programs: {[tuple(s.values()) for s in seen]}')

        begin(page, 'approach_1', 'night')
        before = page.evaluate(STATE)
        usual = page.evaluate(TIMED, ['', 30])
        most = 0
        for sw, values in {'landLights': [0, 1, 2], 'navLights': [0, 1, 2, 3], 'floodLights': [0, 1, 0, .3], 'instLights': [0, 1], 'panelLights': [0, 1]}.items():
            for v in values:
                most = max(most, page.evaluate(TIMED, [f"sim.aircraft.sys.sw.set('{sw}', {v})", 3]))
        check(page.evaluate(STATE)['p'] == before['p'], 'switching lights compiles nothing')
        check(most < usual + 15, f'no stall when lights are switched: longest frame {most:.1f} ms, usual longest {usual:.1f} ms')
        most = max(page.evaluate(TIMED, [f"__time('{t}')", 3]) for t in ['day', 'night', 'dawn', 'dusk', 'night'])
        check(most < usual + 25, f'no stall when the time changes: longest frame {most:.1f} ms')
        check(page.evaluate(STATE)['p'] == before['p'], 'changing the time compiles nothing')

        if preset in BUDGET:
            calls, tris = BUDGET[preset]
            for name in SCENES:
                begin(page, name, 'night', switches={'navLights': 1, 'landLights': 2, 'floodLights': 1, 'instLights': 1})
                r = page.evaluate("() => { __frame(0); return [world.renderer.info.render.calls, world.renderer.info.render.triangles]; }")
                check(r[0] <= calls and r[1] < tris, f'{name}, all lights on: {r[0]} calls, {r[1] / 1000:.0f}k triangles')
        check(not page.errors, f'no errors on the console {page.errors[:3]}')
        b.close()
    sys.exit(1 if bad else 0)
