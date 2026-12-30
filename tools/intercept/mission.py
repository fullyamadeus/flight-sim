"""
The mission in the browser (M6.4a): menu, alert in the dark cockpit, reports and checklist at the target. Needs `npm run dev`.
  python3 tools/intercept/mission.py OUT_DIR [path of Chrome]
"""
import os
import sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'time-of-day'))
from playwright.sync_api import sync_playwright  # noqa: E402
from scenes import page_for  # noqa: E402

# Into the air behind the target, `behind` metres, as if the climb were over. Then level flight with it.
AT_TARGET = """(behind) => { const i = session.intercept, a = sim.aircraft, w = session.weapons; Object.assign(a.sys.sw.pos, { bat: 1, radio: 1, acs: 1, weapon: 1 });
  sim.start('airborne', 'storm', 3, w.stores()); w.setReady(false); a.sys.sw.pos.radio = 1; i.phase = 'guiding'; i.entered = true; for (let n = 0; n < 900 * 10; n++) i.intruder.step(0.1); session.mission.stage = 'climb'; window.__behind = behind; }"""
RUN = """(seconds) => { const t = session.intercept.intruder, a = sim.aircraft; for (let s = 0; s < seconds - 1e-6; s += 0.1) {
    a.position.copy(t.position).addScaledVector(t.velocity, -__behind / t.speed); a.position.y -= 40; a.velocity.copy(t.velocity);
    a.orientation.setFromAxisAngle(a.position.clone().set(0, 1, 0), -Math.atan2(t.velocity.x, -t.velocity.z)); sim.prev.position.copy(a.position); sim.prev.orientation.copy(a.orientation); __frame(100); } }"""


def main():
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    with sync_playwright() as p:
        b = p.chromium.launch(args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'], executable_path=sys.argv[2] if len(sys.argv) > 2 else None)
        page = page_for(b, 'http://127.0.0.1:5173/', 'low')
        page.set_default_timeout(300000)
        shot = lambda name: page.screenshot(path=f'{out}/{name}.png', timeout=300000)  # noqa: E731
        state = lambda: print(page.evaluate("() => ({ stage: session.mission?.stage, said: session.radio.speaking?.phrase.id, subs: document.querySelector('#subs').textContent, rows: [...document.querySelectorAll('#crew button')].map((b) => b.textContent + (b.disabled ? ' (off)' : '')) })"), flush=True)  # noqa: E731
        page.evaluate("() => main.show('main', 'modes', 'missions')")
        page.wait_for_timeout(500)
        shot('1-menu')
        page.evaluate("() => [...document.querySelectorAll('.page-missions button')].find((b) => b.textContent.startsWith('The night intercept')).click()")
        page.wait_for_function('() => !!session.mission')
        page.evaluate('() => __hold()')
        page.evaluate('() => __frames(30, 100)')
        shot('2-alert')
        state()
        page.evaluate(AT_TARGET, 300)
        page.evaluate("() => { flightView.ui.toggleRadio(); flightView.ui.toggleKneeboard(); session.checklist.jumpTo('intercept'); }")
        page.evaluate(RUN, 4)
        state()
        page.evaluate(RUN, 10)
        shot('3-report')
        state()
        page.evaluate("() => [...document.querySelectorAll('#crew button')].find((b) => b.textContent.includes('target identified')).click()")
        page.evaluate(RUN, 9)
        shot('4-signal')
        state()
        print('errors', page.errors)
        b.close()


main()
