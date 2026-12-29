#!/usr/bin/env python3
"""
Takes the photographs of a weapon's document in the game, on High, from the main menu.

    npm run dev                                   # in another terminal
    python3 tools/weapons/photos.py [address] [path of the browser]

Writes data/weapons/r27r/{pylon,pair}.jpg. Same method as tools/mig29a/photos.py.
"""
import base64, io, sys
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'mig29a'))
from photos import SHOOT, SIZE

OUT = Path(__file__).resolve().parents[2] / 'data/weapons/r27r'
# at, to: metres from the aircraft in its own heading: right, up from the ground, back; field of view.
PHOTOS = [('pylon', ([6.9, 1.35, -4.6], [2.55, 1.5, .1], 38)), ('pair', ([.5, 1.2, -17], [0, 1.9, 0], 22))]


def main():
    url = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:5173/'
    with sync_playwright() as p:
        b = p.chromium.launch(args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'], executable_path=sys.argv[2] if len(sys.argv) > 2 else None)
        page = b.new_context(viewport={'width': SIZE[0], 'height': SIZE[1]}).new_page()
        page.add_init_script("localStorage.setItem('graphicsPreset', 'high')")
        page.goto(url)
        page.wait_for_function('window.main && main.open', timeout=120000)
        for name, view in PHOTOS:
            png = page.evaluate(SHOOT.replace('model.show(true);', 'model.show(true); model.weapons.show([true, true], 5);'), list(view))
            im = Image.open(io.BytesIO(base64.b64decode(png.split(',')[1]))).convert('RGB').resize((1280, 720), Image.LANCZOS)
            im.save(OUT / f'{name}.jpg', 'JPEG', quality=84, optimize=True, progressive=True)
            print(name, (OUT / f'{name}.jpg').stat().st_size // 1024, 'KB')
        b.close()


main()
