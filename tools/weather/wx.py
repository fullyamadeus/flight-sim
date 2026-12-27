"""Weather scenes in the running game; builds on tools/time-of-day/scenes.py. Needs `npm run dev`."""
import io
import os
import sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'time-of-day'))
from PIL import Image  # noqa: E402
from scenes import GPU, NO_VSYNC, PLACE, SCENES, page_for  # noqa: E402,F401

SCENES.update({
    'approach_2': dict(start='airborne', at=(-2000, 0, 112), gear=True),
    'approach_4': dict(start='airborne', at=(-4000, 0, 215), gear=True),
    'storm_1000': dict(start='airborne', at=(-9000, -3000, 1000), heading=60, ias=500),
    'high_9500': dict(start='airborne', at=(-15000, -2000, 9500), heading=60, ias=600),
})
TIMES = ['dawn', 'day', 'dusk', 'night']
WEATHERS = ['clear', 'scattered', 'overcast', 'rain', 'storm']


def begin(page, scene, time='day', weather='clear', seed=5, frames=40, ms=16, **more):
    """The scene after `frames` frames of flight, then standing still."""
    o = {**SCENES[scene], **more}
    page.evaluate('() => __hold()')
    page.evaluate("""([start, time, weather, seed]) => { session.begin({ start, time, weather }, seed); __weather(weather, seed); __time(time); flightView?.restarted();
      session.paused = true; __clock(100000); __frames(2, 0); session.paused = false; }""", [o['start'], time, weather, seed])
    page.evaluate(PLACE, o)
    page.evaluate('([n, ms]) => { __frames(2, 0); __frames(n, ms); }', [frames, ms])


def shot(page, size=None):
    im = Image.open(io.BytesIO(page.screenshot())).convert('RGB')
    return im.resize(size, Image.LANCZOS) if size else im


def flash(page, level=1.0, bolt=True, distance=1500, bearing=70):
    """Lightning at a chosen place, held for one frame."""
    page.evaluate("""([level, bolt, d, b]) => { const s = world.weather.storm, a = b * Math.PI / 180, p = rig.world;
      s.flash = { bolt, x: p.x + Math.sin(a) * d, z: p.z - Math.cos(a) * d, shape: 0.3, strokes: [s.time - 0.13 * Math.log(1 / level)] }; session.paused = true; __frames(1, 0); session.paused = false; }""", [level, bolt, distance, bearing])


def close_canopy(page, frames=90):
    """The hood comes down at once."""
    page.evaluate("(n) => { sim.aircraft.sys.sw.set('canopy', 2); sim.aircraft.sys.canopy.position = 1; __frames(n, 16); }", frames)
