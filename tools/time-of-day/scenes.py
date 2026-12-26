"""
Fixed scenes in the running game, for pictures, comparisons and measurements.

The page's requestAnimationFrame is taken over: frames are drawn when the script asks for them, at times
the script sets. So two builds draw exactly the same frame. Uses the debug names of the development build.
Needs Python with Playwright (Chromium), and `npm run dev` running.
"""
import base64

GPU = ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu']
NO_VSYNC = ['--disable-gpu-vsync', '--disable-frame-rate-limit']

HOLD = """
(() => { const real = requestAnimationFrame.bind(window); let q = [], held = false; window.__t = 0;
  window.requestAnimationFrame = (f) => held ? q.push(f) : real((t) => { window.__t = t; f(t); });
  // Resolves when the frame that the browser already had in hand has run.
  window.__hold = async () => { held = true; while (!q.length) await new Promise((r) => setTimeout(r, 5)); };
  window.__release = () => { held = false; const l = q; q = []; l.forEach((f) => requestAnimationFrame(f)); };
  // One frame, `ms` after the last.
  window.__frame = (ms = 16) => { window.__t += ms; const l = q; q = []; l.forEach((f) => f(window.__t)); };
  window.__frames = (n, ms = 16) => { for (let i = 0; i < n; i++) window.__frame(ms); };
  // The clock of the lamps starts anew, so that what flashes looks the same in every run.
  window.__clock = (t) => { window.__t = t; };
})();
"""

# Metres along the runway from the threshold of 07 (negative = before it), across it (right +), height above the field.
SCENES = {
    'stand_cockpit': dict(start='cold', head=(0, -0.3)),
    'stand_outside': dict(start='cold', chase=True),
    'runway07': dict(start='runway'),
    'coast_1000': dict(start='airborne', at=(-12000, -6000, 1000), heading=60, ias=500),
    'high_5000': dict(start='airborne', at=(-15000, -2000, 5000), heading=60, ias=600),
    'approach_10': dict(start='airborne', at=(-10000, 0, 530), gear=True),
    'approach_5': dict(start='airborne', at=(-5000, 0, 270), gear=True),
    'approach_1': dict(start='airborne', at=(-1000, 0, 60), gear=True),
    'low_field': dict(start='airborne', at=(300, 250, 60), heading=300, ias=450),
}

PLACE = """(o) => {
  const a = sim.aircraft, { threshold, dir } = sim.runwayFrame(), V = threshold.constructor;
  if (o.at) {
    const p = threshold.clone().addScaledVector(dir, o.at[0]); p.x += -dir.z * o.at[1]; p.z += dir.x * o.at[1]; p.y = threshold.y + o.at[2];
    a.position.copy(p); a.heightAboveGround = o.at[2];
    const h = (o.heading ?? 71.34) * Math.PI / 180, pitch = o.gear ? 0.09 : 0.03, v = (o.ias ?? 330) / 3.6, down = o.gear ? 0.052 : 0;
    a.orientation.setFromAxisAngle(new V(0, 1, 0), -h).multiply(a.orientation.clone().setFromAxisAngle(new V(1, 0, 0), pitch));
    a.velocity.set(Math.sin(h) * Math.cos(down), -Math.sin(down), -Math.cos(h) * Math.cos(down)).multiplyScalar(v);
    if (o.gear) { a.gear.setDown(true); a.flaps.setImmediate('landing'); if (o.lights !== false) a.sys.sw.set('landLights', 2); }
    a.updateAirData(0); sim.exterior.reset(a, sim.ground);
  }
  for (const [k, v] of Object.entries(o.switches ?? {})) a.sys.sw.set(k, v);
  sim.prev.position.copy(a.position); sim.prev.orientation.copy(a.orientation);
  rig.mode = o.chase ? 'chase' : 'cockpit'; rig.centre(); rig.snap();
  if (o.head) { rig.headYaw = o.head[0]; rig.headPitch = o.head[1]; }
  if (o.fov) rig.fovCockpit = rig.fovTarget = o.fov;
}"""


def page_for(browser, url, preset, size=(1280, 720), extra=''):
    page = browser.new_context(viewport={'width': size[0], 'height': size[1]}).new_page()
    page.errors = []
    page.on('pageerror', lambda e: page.errors.append(str(e)))
    page.on('console', lambda m: page.errors.append(m.text) if m.type in ('error', 'warning') and 'GPU stall' not in m.text else None)
    page.add_init_script(HOLD + f"localStorage.setItem('graphicsPreset', '{preset}');" + extra)
    page.goto(url + '?start=runway')
    page.wait_for_function('window.main && window.cockpit && session.flying', timeout=90000)
    page.add_style_tag(content='#cursor-bar { display: none !important }')
    return page


def begin(page, name, time='day', **more):
    """Starts the scene; the frames then stand still. `time` is ignored by builds that do not know it."""
    o = {**SCENES[name], **more}
    page.evaluate('() => __hold()')
    page.evaluate("""([start, time]) => { session.begin({ start, time, weather: 'clear' }); window.__time?.(time);
      session.paused = true; __clock(100000); __frames(2, 0); session.paused = false; }""", [o['start'], time])
    page.evaluate(PLACE, o)
    page.evaluate('() => { __frames(6, 0); }')


def pixels(page):
    """The 3D picture alone, PNG bytes."""
    s = page.evaluate("() => { __frame(0); return world.renderer.domElement.toDataURL('image/png'); }")
    return base64.b64decode(s.split(',')[1])
