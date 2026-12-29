"""
Pictures and costs of the warning burst (M6.3e). Needs `npm run dev`.
  python3 tools/weapons/burst.py OUT_DIR [preset] [path of Chrome]
"""
import os
import sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'time-of-day'))
from playwright.sync_api import sync_playwright  # noqa: E402
from scenes import page_for  # noqa: E402

START = """([time, weather, mode]) => { session.begin({ start: 'airborne', time, weather, weapons: 'r27r' }, 3);
  __weather(weather, 3); __time(time); flightView.restarted(); rig.mode = mode; rig.centre(); rig.snap();
  session.paused = true; __clock(100000); __frames(2, 0); session.paused = false; }"""
# Only the last frame is drawn: a software renderer needs seconds for each.
RUN = "(seconds) => { for (let n = Math.round(seconds * 120); n > 0; n--) session.step(1 / 120); rig.snap(); __frame(10); }"
# The same frame with and without the burst: what it costs.
COST = """() => { const i = world.renderer.info.render, h = burst.update; session.paused = true; __frame(0); const a = [i.calls, i.triangles];
  burst.update = () => burst.hide(); __frame(0); const b = [i.calls, i.triangles]; burst.update = h; __frame(0); session.paused = false;
  return { calls: a[0], triangles: a[1], costCalls: a[0] - b[0], costTriangles: a[1] - b[1], rounds: session.weapons.cannon.rounds }; }"""
CASES = {'day-clear': ('day', 'clear'), 'night-clear': ('night', 'clear'), 'night-storm': ('night', 'storm')}


def main():
    out, preset = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else 'low'
    os.makedirs(out, exist_ok=True)
    with sync_playwright() as p:
        b = p.chromium.launch(args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'], executable_path=sys.argv[3] if len(sys.argv) > 3 else None)
        page = page_for(b, 'http://127.0.0.1:5173/', preset)
        page.set_default_timeout(300000)
        page.evaluate('() => __hold()')
        for name, (time, weather) in CASES.items():
            for mode in ('cockpit', 'chase'):
                page.evaluate(START, [time, weather, mode])
                page.evaluate(RUN, 0.5)
                page.evaluate("() => session.keyboard.keyDown('Quote')")
                for label, wait in [('a-0.1s', 0.1), ('b-1s', 0.9), ('c-2s', 1)]:
                    page.evaluate(RUN, wait)
                    page.screenshot(path=f'{out}/{name}-{mode}-{preset}-{label}.png', timeout=300000)
                    print(name, mode, preset, label, page.evaluate(COST), flush=True)
                page.evaluate("() => session.keyboard.keyUp('Quote')")
                page.evaluate(RUN, 1.8)
                print(name, mode, preset, 'after', page.evaluate(COST), flush=True)
        print('errors', page.errors)
        b.close()


main()
