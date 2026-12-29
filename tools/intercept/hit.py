"""
Pictures and costs of the hit on the target (M6.3c). Needs `npm run dev`.
  python3 tools/intercept/hit.py OUT_DIR [preset] [path of Chrome]
"""
import os
import sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'time-of-day'))
from playwright.sync_api import sync_playwright  # noqa: E402
from scenes import page_for  # noqa: E402

START = """([time, weather]) => { session.begin({ start: 'airborne', time, weather, weapons: 'r27r', intercept: 'near', radarOn: true }, 3);
  __weather(weather, 3); __time(time); flightView.restarted(); session.paused = true; __clock(100000); __frames(2, 0); session.paused = false; }"""
# The player is held behind the target, and looks at it.
HOLD_AT = """([seconds, behind, below, right, fov]) => {
  const t = session.intercept.intruder, a = sim.aircraft; rig.mode = 'cockpit'; rig.centre(); rig.headYaw = 0; rig.headPitch = 0;
  if (fov) rig.fovCockpit = rig.fovTarget = fov;
  for (let s = 0, n = 1; s < seconds - 1e-6; s += 0.05, n++) {
    if (t.struck === null) { a.position.copy(t.position).addScaledVector(t.velocity, -behind / t.speed); a.position.y -= below; const h = t.heading; a.position.x += Math.cos(h) * right; a.position.z += Math.sin(h) * right; a.velocity.copy(t.velocity);
      window.__h = h; window.__p = a.position.clone(); }
    else { window.__p.addScaledVector(window.__v, 0.05); a.position.copy(window.__p); a.velocity.copy(window.__v); }
    window.__v = a.velocity.clone();
    const d = t.position.clone().sub(a.position), pitch = Math.atan2(d.y, Math.hypot(d.x, d.z)) + (window.__up ?? 0), yaw = Math.atan2(d.x, -d.z);
    a.orientation.setFromAxisAngle(a.position.clone().set(0, 1, 0), -yaw).multiply(a.orientation.clone().setFromAxisAngle(a.position.clone().set(1, 0, 0), pitch));
    sim.prev.position.copy(a.position); sim.prev.orientation.copy(a.orientation);
    if (n % 8 === 0 || s > seconds - 0.06) __frame(50); else for (let i = 0; i < 6; i++) session.step(1 / 120);
  }
  // In a steep dive the aircraft would not hold the attitude for a step: the last frame stands still and is aimed anew.
  const V = a.position.constructor, d = t.position.clone().sub(a.position);
  a.orientation.setFromAxisAngle(new V(0, 1, 0), -Math.atan2(d.x, -d.z)).multiply(a.orientation.clone().setFromAxisAngle(new V(1, 0, 0), Math.atan2(d.y, Math.hypot(d.x, d.z))));
  sim.prev.position.copy(a.position); sim.prev.orientation.copy(a.orientation); session.paused = true; __frame(0); session.paused = false; }"""
INFO = "() => { const i = world.renderer.info.render, w = session.intercept.intruder; return [i.calls, i.triangles, w.struck === null ? -1 : w.time - w.struck, w.position.y]; }"
CASES = {'night-storm': ('night', 'storm'), 'clear-day': ('day', 'clear')}


def main():
    out, preset = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else 'low'
    os.makedirs(out, exist_ok=True)
    with sync_playwright() as p:
        b = p.chromium.launch(args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'], executable_path=sys.argv[3] if len(sys.argv) > 3 else None)
        page = page_for(b, 'http://127.0.0.1:5173/', preset)
        page.evaluate('() => __hold()')
        for name, (time, weather) in CASES.items():
            page.evaluate(START, [time, weather])
            page.evaluate("() => { window.__up = 0; }")
            page.evaluate(HOLD_AT, [0.3, 300, 30, 20, 0])
            def shot(label):
                page.screenshot(path=f'{out}/{name}-{preset}-{label}.png')
                print(name, preset, label, [round(x, 1) for x in page.evaluate(INFO)], flush=True)
            shot('a-smoke-300m')
            page.evaluate(HOLD_AT, [0.3, 3000, 250, 20, 28])
            shot('b-before-3km')
            page.evaluate("() => session.intercept.destroy()")
            for label, wait in [('c-0.2s', 0.2), ('d-1s', 0.8), ('e-5s', 4), ('f-12s', 7), ('g-20s', 8), ('h-40s', 20), ('i-down', 0)]:
                if label == 'i-down':  # until just after it has reached the surface
                    page.evaluate("() => { const t = session.intercept.intruder; let n = 0; while (t.down === null && n++ < 20000) { t.step(1 / 120, sim.groundHeight); if (n % 60 === 0) intruder.trail.update(t, t, t.time); } }")
                    wait = 0.8
                page.evaluate(HOLD_AT, [wait, 3000, 250, 20, 28])
                shot(label)
        print('errors', page.errors)
        b.close()


main()
