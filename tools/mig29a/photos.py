#!/usr/bin/env python3
"""
Takes the photographs of the technical file in the game, on High, without HUD.

    npm run dev                              # in another terminal
    python3 tools/mig29a/photos.py [address] # default http://127.0.0.1:5173/

Writes data/aircraft/mig29a-file/{stand,canopy,takeoff,landing}.jpg. Needs Python with
Playwright (Chromium) and Pillow. The script flies through the same simulation as the
player: for the take-off with full afterburner from runway 07, for the landing roll at
landing speed with the engines back at idle and the drag chute out. It uses the debug
names that the development build puts on `window`.
"""
import base64, io, sys
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright

OUT = Path(__file__).resolve().parents[2] / 'data/aircraft/mig29a-file'
SIZE = (1600, 900)
LIMIT = 250 * 1024

FLY = """(o) => {
  o = { name: o, back: BACK };
  const f = { pitch: 0, roll: 0, yaw: 0, brake: 0, throttleUp: 0, throttleDown: 0, throttleUpFresh: false, throttleDownFresh: false, throttleAxis: null,
    trim: 0, gear: false, flaps: false, airbrake: false, chute: false, idleLatch: false, canopy: false, lights: false };
  const ac = () => sim.aircraft, step = (n, c = {}) => { for (let i = 0; i < n; i++) sim.step(1 / 120, { ...f, ...c }); };
  const full = () => { step(1, { throttleUp: 1, throttleUpFresh: true }); step(240, { throttleUp: 1, brake: 1 }); step(1); step(1, { throttleUp: 1, throttleUpFresh: true }); step(300, { throttleUp: 1 }); };
  if (o.name === 'takeoff') {
    full();
    for (let i = 0; i < 6000 && ac().heightAboveGround < 3; i++) step(1, { throttleUp: 1, pitch: ac().ias > 66 ? 0.22 : 0 });
  } else if (o.name === 'landing') {
    full();
    for (let i = 0; i < 6000 && ac().ias < 62; i++) step(1, { throttleUp: 1 });
    step(1, { flaps: true });
    for (let i = 0; i < 4; i++) { step(1); step(1, { throttleDown: 1, throttleDownFresh: true }); step(260, { throttleDown: 1 }); }
    for (let i = 0; i < 6000 && ac().ias > 74; i++) step(1);
    step(1, { chute: true }); step(200);
    // Back along the runway to where the shelters are behind it.
    ac().position.addScaledVector(sim.runwayFrame().dir, o.back); step(60);
  }
  return { ias: Math.round(ac().ias * 3.6), height: +ac().heightAboveGround.toFixed(1), chute: ac().chute.state, along: Math.round(ac().position.clone().sub(sim.runwayFrame().threshold).dot(sim.runwayFrame().dir)), crashed: ac().crashed };
}"""

# at, to: metres from the aircraft in its own heading: right, up from the ground, back.
SHOOT = """([at, to, fov]) => {
  const V = sim.aircraft.position.constructor, a = sim.aircraft, h = a.heading(), g = sim.groundHeight(a.position.x, a.position.z);
  const w = ([r, u, b]) => new V(a.position.x + r * Math.cos(h) - b * Math.sin(h), g + u, a.position.z + r * Math.sin(h) + b * Math.cos(h));
  const pose = sim.interpolate(1, { position: new V(), orientation: a.orientation.clone() });
  const cam = world.camera, eye = w(at);
  cam.clearViewOffset(); cam.fov = fov; cam.near = 0.5; cam.updateProjectionMatrix();
  world.setBrightness(1);
  for (let i = 0; i < 2; i++) { world.place(eye, sim.time); }
  cam.up.set(0, 1, 0); cam.lookAt(world.origin.toLocal(w(to), new V()));
  world.origin.toLocal(pose.position, model.group.position); model.group.quaternion.copy(pose.orientation);
  model.show(true); model.shadow.visible = false; model.update(sim.exterior.interpolate(1, { ...sim.exterior.curr }), sim.time);
  world.sunShadow.update(model.group.position, new V(-0.45, 0.64, 0.62).normalize());
  world.renderer.autoClear = true; world.renderer.render(world.scene, cam);
  return world.renderer.domElement.toDataURL('image/png');
}"""

PHOTOS = [
    ('stand', None, ([10.5, 1.8, -13.5], [0.2, 1.9, -0.9], 40)),
    ('canopy', None, ([4.4, 3.6, -9.0], [-0.3, 3.0, -4.2], 40)),
    ('takeoff', 'takeoff', ([-74, 6.0, 20], [0, 4.4, 1], 14)),
    ('landing', 'landing', ([-74, 5.5, -26], [0, 2.8, 5.0], 17)),
]


def main():
    url = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:5173/'
    OUT.mkdir(exist_ok=True)
    with sync_playwright() as p:
        b = p.chromium.launch(args=['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'])
        page = b.new_context(viewport={'width': SIZE[0], 'height': SIZE[1]}).new_page()
        page.add_init_script("localStorage.setItem('graphicsPreset', 'high')")
        for name, manoeuvre, view in PHOTOS:
            page.goto(url + ('?start=runway' if manoeuvre else ''))
            page.wait_for_function("window.main && (location.search ? session.flying : main.open)", timeout=60000)
            page.evaluate("session.paused = true")
            if manoeuvre:
                print(name, page.evaluate(FLY.replace('BACK', '-980'), manoeuvre))
            png = page.evaluate(SHOOT, list(view))
            im = Image.open(io.BytesIO(base64.b64decode(png.split(',')[1]))).convert('RGB').resize((1280, 720), Image.LANCZOS)
            for q in range(90, 40, -4):
                f = io.BytesIO(); im.save(f, 'JPEG', quality=q, optimize=True, progressive=True)
                if f.tell() <= LIMIT:
                    break
            (OUT / f'{name}.jpg').write_bytes(f.getvalue())
            print(name, f.tell() // 1024, 'KB, quality', q)
        b.close()


if __name__ == '__main__':
    main()
