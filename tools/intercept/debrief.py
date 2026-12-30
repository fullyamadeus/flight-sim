"""
The debrief in the browser (M6.4c): photographs, the paper of a good and of a failed flight, Fly again, and what a photograph costs.
Needs `npm run dev`.
  python3 tools/intercept/debrief.py OUT_DIR [preset] [path of Chrome]
The course of the flight is shortened: the aircraft is put behind the target, and the clock of the mission is moved on.
"""
import os
import sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'time-of-day'))
from playwright.sync_api import sync_playwright  # noqa: E402
from scenes import page_for  # noqa: E402

BEGIN = "() => [...document.querySelectorAll('.page-missions button')].find((b) => b.textContent.startsWith('The night intercept')).click()"
# Every photograph is timed, with the graphics card waited for, and so is the frame that follows without one.
WATCH = """() => { window.__cost = []; const g = flightView.gunCamera, take = g.take.bind(g), r = world.renderer, gl = r.getContext(), px = new Uint8Array(4);
  const wait = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); window.__wait = wait;
  g.take = (...a) => { wait(); r.info.reset(); const t = performance.now(), p = take(...a); wait(); __cost.push({ ms: performance.now() - t, calls: r.info.render.calls, triangles: r.info.render.triangles, size: [p.width, p.height] }); return p; }; }"""
AT_TARGET = """() => { const i = session.intercept, a = sim.aircraft, w = session.weapons, m = session.mission;
  sim.start('airborne', 'storm', 3, w.stores()); w.setReady(false); a.sys.sw.pos.radio = 1; i.phase = 'guiding'; m.touchdowns = sim.ground.touchdowns;
  const t = i.intruder, inside = () => sim.map.airspace.at(t.position.x, t.position.z)?.id === 'GDR'; while (!inside() && t.time < 2000) t.step(0.1); for (let n = 0; n < 600; n++) t.step(0.1); m.time = 624; m.go('climb'); m.time = 1470; }"""
# Held `behind` metres behind the target, a little below and beside it, for so many seconds; after the hit it flies straight on.
RUN = """([seconds, behind, right]) => { const t = session.intercept.intruder, a = sim.aircraft; for (let s = 0; s < seconds - 1e-6; s += 0.1) {
    if (t.struck === null) { a.position.copy(t.position).addScaledVector(t.velocity, -behind / t.speed); a.position.y -= behind * 0.12; a.position.x += Math.cos(t.heading) * right; a.position.z += Math.sin(t.heading) * right; a.velocity.copy(t.velocity);
      a.orientation.setFromAxisAngle(a.position.clone().set(0, 1, 0), -t.heading); }
    sim.prev.position.copy(a.position); sim.prev.orientation.copy(a.orientation); __frame(100); if (!session.flying) return; } }"""
STAGE = "() => { const m = session.mission; return m && { stage: m.stage, failure: m.failure, remarks: [...m.remarks], photos: flightView.photos.length }; }"
PAPER = """() => { const f = document.querySelector('.page-debrief'), p = f.querySelector('.paper').getBoundingClientRect(); return { page: main.current, flying: session.flying, scrolls: f.scrollHeight > f.clientHeight, paper: [p.top, p.bottom, innerHeight].map(Math.round),
  focus: document.activeElement.className, rows: [...f.querySelectorAll('tr')].map((r) => r.children[0].textContent + ': ' + r.children[1].textContent), mark: f.querySelector('.mark').textContent, remarks: [...f.querySelectorAll('.verdict p')].map((x) => x.textContent), photos: f.querySelectorAll('canvas').length }; }"""


def main():
    out, preset = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else 'low'
    os.makedirs(out, exist_ok=True)
    with sync_playwright() as p:
        b = p.chromium.launch(args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'], executable_path=sys.argv[3] if len(sys.argv) > 3 else None)
        page = page_for(b, 'http://127.0.0.1:5173/', preset)
        page.set_default_timeout(600000)
        say = lambda js, *a: print(preset, page.evaluate(js, *a), flush=True)  # noqa: E731
        shot = lambda name: page.screenshot(path=f'{out}/{name}-{preset}.png', timeout=600000)  # noqa: E731

        def begin():
            page.evaluate("() => main.show('main', 'modes', 'missions')")
            page.evaluate(BEGIN)
            page.wait_for_function('() => !!session.mission')
            page.evaluate('() => __hold()')
            page.evaluate('() => __frames(3, 100)')
        page.evaluate(WATCH)
        begin()
        page.evaluate(AT_TARGET)
        page.evaluate(RUN, [18, 300, 60])
        say(STAGE)
        say("() => session.radio.request('identified')")
        page.evaluate(RUN, [0.3, 300, 60])
        shot('1-frame-after-photo')
        page.evaluate("() => { const m = session.mission; m.time += 140; m.times.burst = m.time; session.weapons.cannon.rounds -= 24; m.time += 60; m.go('fire'); m.given = 1; }")
        page.evaluate(RUN, [0.3, 3000, 0])
        page.evaluate("() => { const w = session.weapons; w.rails[1] = false; w.shots.push({ left: 12, good: true, path: { release() {} } }); }")
        page.evaluate(RUN, [0.2, 3000, 0])
        say(STAGE)
        page.evaluate("() => { session.mission.time += 12; session.weapons.shots.length = 0; session.weapons.onHit(); }")
        page.evaluate(RUN, [2, 3000, 0])
        say(STAGE)
        say('() => __cost')
        page.evaluate("""() => { const m = session.mission; m.time += 770; sim.start('cold', 'storm', 3); const g = sim.ground, a = sim.aircraft; m.touchdowns = g.touchdowns++; g.lastTouchdownIas = 271 / 3.6; g.lastTouchdownSink = 2; a.fuel = 1853;
          __frame(100); m.time += 320; m.go('done'); }""")
        page.evaluate('() => { for (let n = 0; n < 60 && session.flying; n++) __frame(100); }')
        page.evaluate('() => __frames(3, 16)')
        say(PAPER)
        shot('2-debrief-good')
        page.set_viewport_size({'width': 1920, 'height': 1080})
        page.evaluate('() => __frames(2, 16)')
        shot('3-debrief-good-1080')
        page.set_viewport_size({'width': 1280, 'height': 720})
        page.keyboard.press('Space')
        say("() => main.current")
        page.click('.page-debrief button >> text=Fly again')
        page.evaluate('() => __frames(2, 100)')
        say(STAGE)
        # A failed flight: identified, a mistake, a launch without an order, and a crash on the way home.
        page.evaluate(AT_TARGET)
        page.evaluate("() => { rig.mode = 'chase'; rig.snap(); }")  # the own aircraft must not be in the photograph
        page.evaluate(RUN, [18, 300, 60])
        page.evaluate("() => session.radio.request('identified')")
        page.evaluate("() => { sim.aircraft.sys.sw.set('radarMode', 2); }")
        page.evaluate(RUN, [2, 300, 60])
        page.evaluate("() => { session.weapons.rails[1] = false; }")
        page.evaluate(RUN, [4, 300, 60])
        say(STAGE)
        say("() => document.querySelector('#subs').textContent")
        page.evaluate("() => { sim.aircraft.crashed = 'Hard landing: gear collapsed at 6.1 m/s sink'; }")
        page.evaluate('() => { for (let n = 0; n < 60 && session.flying; n++) __frame(100); __frames(3, 16); }')
        say(PAPER)
        shot('4-debrief-failed')
        page.keyboard.press('Escape')
        page.evaluate('() => __frames(3, 16)')
        say('() => [main.current, session.flying]')
        print('errors', page.errors)
        b.close()


main()
