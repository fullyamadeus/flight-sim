"""
Pictures and costs of a launch as one sees it (M6.3d). Needs `npm run dev`.
  python3 tools/intercept/launch.py OUT_DIR [preset] [path of Chrome]
"""
import os
import sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'time-of-day'))
from playwright.sync_api import sync_playwright  # noqa: E402
from scenes import page_for  # noqa: E402

START = """([time, weather, mode]) => { session.begin({ start: 'airborne', time, weather, weapons: 'r27r', intercept: 'near', radarOn: true }, 3);
  __weather(weather, 3); __time(time); flightView.restarted(); rig.mode = mode; rig.centre(); rig.snap();
  session.paused = true; __clock(100000); __frames(2, 0); session.paused = false; }"""
# The player is held level behind the target. Drawn at 20 frames per second.
RUN = """([seconds, behind]) => { const t = session.intercept.intruder, a = sim.aircraft;
  for (let s = 0; s < seconds - 1e-6; s += 0.05) {
    if (t.struck === null) { a.position.copy(t.position).addScaledVector(t.velocity, -behind / t.speed); a.position.y -= 60; a.velocity.copy(t.velocity);
      a.orientation.setFromAxisAngle(a.position.clone().set(0, 1, 0), -Math.atan2(t.velocity.x, -t.velocity.z)); }
    sim.prev.position.copy(a.position); sim.prev.orientation.copy(a.orientation); __frame(50);
  } }"""
INFO = "() => { const i = world.renderer.info.render; return { calls: i.calls, triangles: i.triangles, inAir: session.weapons.paths.length, radar: session.weapons.radar.state, hit: session.intercept.destroyed }; }"
# The same frame without the missiles in the air: what they cost.
BARE = "() => { const h = missiles.update; missiles.update = () => missiles.hide(); session.paused = true; __frame(0); const i = world.renderer.info.render, r = { calls: i.calls, triangles: i.triangles }; missiles.update = h; __frame(0); session.paused = false; return r; }"
CASES = {'night-storm': ('night', 'storm'), 'clear-day': ('day', 'clear')}


def main():
    out, preset = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else 'low'
    os.makedirs(out, exist_ok=True)
    with sync_playwright() as p:
        b = p.chromium.launch(args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'], executable_path=sys.argv[3] if len(sys.argv) > 3 else None)
        page = page_for(b, 'http://127.0.0.1:5173/', preset)
        page.set_default_timeout(300000)
        page.evaluate('() => __hold()')

        def tap(code):
            page.evaluate("(c) => session.keyboard.keyDown(c)", code)
            page.evaluate(RUN, [0.1, 5000])
            page.evaluate("(c) => session.keyboard.keyUp(c)", code)
            page.evaluate(RUN, [0.1, 5000])
        for name, (time, weather) in CASES.items():
            for mode in ('cockpit', 'chase'):
                page.evaluate(START, [time, weather, mode])
                page.evaluate(RUN, [4, 5000])
                tap('Tab')
                page.evaluate(RUN, [5, 5000])
                tap('Enter')
                for label, wait in [('a-0.2s', 0), ('b-0.6s', 0.4), ('c-1.2s', 0.6), ('d-3s', 1.8), ('e-5s', 2), ('f-end', 5)]:
                    page.evaluate(RUN, [wait, 5000])
                    page.screenshot(path=f'{out}/{name}-{mode}-{preset}-{label}.png', timeout=300000)
                    a = page.evaluate(INFO)
                    c = page.evaluate(BARE)
                    print(name, mode, preset, label, a, 'cost', a['calls'] - c['calls'], a['triangles'] - c['triangles'], flush=True)
        print('errors', page.errors)
        b.close()


main()
