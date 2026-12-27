"""Checks of the weather in the running game: nothing grows over six rounds, nothing stalls when an effect first appears,
the sound of the menu, and the budgets. wx_checks.py [preset ...]"""
import sys
from playwright.sync_api import sync_playwright
from wx import GPU, WEATHERS, begin, close_canopy, flash, page_for

COUNT = """() => { const i = world.renderer.info, w = audio.weather, a = audio.player;
  return [i.memory.geometries, i.memory.textures, i.programs.length, a.playing, w.voices.size]; }"""
# Longest single frame, ms, with the picture really finished.
TIMED = """(n) => { const gl = world.renderer.getContext(), px = new Uint8Array(4); let most = 0;
  for (let i = 0; i < n; i++) { const t = performance.now(); __frame(16); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); most = Math.max(most, performance.now() - t); } return Math.round(most * 10) / 10; }"""


def run(browser, preset):
    page = page_for(browser, 'http://127.0.0.1:5173/', preset, extra="window.__nodes = 0;")
    ok = True
    def check(what, good, detail=''):
        nonlocal ok; ok &= bool(good); print(f"{'ok  ' if good else 'FAIL'} {preset}: {what} {detail}")
    # First appearance, against clear weather at the same place. What clear weather itself still compiles there is not the weather's.
    base, programs = {}, 0
    for scene, w in (('runway07', 'clear'), ('high_5000', 'clear'), ('runway07', 'scattered'), ('runway07', 'overcast'), ('runway07', 'rain'), ('runway07', 'storm'), ('high_5000', 'overcast')):
        page.evaluate("([s, w]) => { __hold(); session.begin({ start: s, time: 'night', weather: w }, 5); __weather(w, 5); __time('night'); flightView.restarted(); }", ['airborne' if scene == 'high_5000' else 'runway', w])
        if scene == 'high_5000': page.evaluate("() => { sim.aircraft.position.y = 3300; sim.prev.position.y = 3300; rig.snap(); }")
        t = page.evaluate(TIMED, 30)
        if w == 'clear': base[scene] = t; programs = page.evaluate('() => world.renderer.info.programs.length'); continue
        check(f'first frames of {w} at {scene}', t < max(90, base[scene] * 1.5), f'longest {t} ms (clear {base[scene]} ms)')
        if w == 'storm':
            flash(page); check('first lightning', page.evaluate(TIMED, 3) < 90)
    check('the weather compiled no shader in flight', page.evaluate('() => world.renderer.info.programs.length') == programs, f'{programs}')
    rounds = []
    for r in range(6):
        for w in WEATHERS:
            page.evaluate("([w]) => { main.hide(); session.begin({ start: 'cold', time: 'dusk', weather: w }, 3); __weather(w, 3); __time('dusk'); audio.start(); flightView.open(); flightView.restarted(); __frames(8, 40); flightView.close(); session.leave(); audio.menu(); menuCamera.reset(); main.show('main', 'modes', 'sandbox'); __frames(6, 40); }", [w])
        rounds.append(page.evaluate(COUNT))
    check('six rounds of menu and flight', rounds[1] == rounds[5], f'geometries, textures, programs, aircraft loops, weather loops: {rounds[1]} then {rounds[5]}')
    check('in the menu the aircraft is silent and the weather plays', rounds[5][3] == 0 and rounds[5][4] == 11, str(rounds[5][3:]))
    rain = page.evaluate("() => { __weather('rain', 1); __frames(20, 16); return [world.weather.rainHere, world.weather.rain.mesh.visible, audio.weather.level]; }")
    check('rain behind the menu', rain[0] > .5 and rain[1] and rain[2] < 1, str(rain))
    # budgets
    most = [0, 0]
    page.evaluate("() => { main.hide(); audio.start(); flightView.open(); }")
    for s, w, t in (('stand_cockpit', 'rain', 'night'), ('runway07', 'storm', 'night'), ('low_field', 'rain', 'night'), ('low_field', 'scattered', 'day'), ('approach_2', 'storm', 'night'), ('high_5000', 'scattered', 'day'), ('stand_outside', 'rain', 'night')):
        begin(page, s, t, w, frames=6); c = page.evaluate("() => { const { calls, triangles } = world.renderer.info.render; return [calls, triangles, world.preset.budget.drawCalls, world.preset.budget.triangles]; }")
        most = [max(most[0], c[0]), max(most[1], c[1])]
    check('budget', most[0] <= c[2] and most[1] <= c[3], f'at most {most[0]} of {c[2]} calls, {most[1]} of {c[3]} triangles')
    check('no errors', not page.errors, str(page.errors[:3]))
    return ok


if __name__ == '__main__':
    with sync_playwright() as p:
        b = p.chromium.launch(args=GPU); good = [run(b, n) for n in (sys.argv[1:] or ['low'])]; b.close()
    sys.exit(0 if all(good) else 1)
