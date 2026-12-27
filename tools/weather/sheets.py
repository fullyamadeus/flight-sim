"""Pictures for judging the weather. Needs `npm run dev`, Playwright, Pillow.
sheets.py runway OUT.jpg [preset]     all 20 combinations of time and weather, runway 07 from the cockpit
sheets.py approach OUT.jpg [preset]   the same on the approach, 2 km before the threshold
sheets.py canopy OUTDIR [preset]      the parked cockpit in the rain, by day and by night"""
import sys
from concurrent.futures import ThreadPoolExecutor
from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright
from wx import GPU, TIMES, WEATHERS, begin, close_canopy, page_for, shot

URL = 'http://127.0.0.1:5173/'


def part(scene, preset, times, size):
    out = {}
    with sync_playwright() as p:
        b = p.chromium.launch(args=GPU); page = page_for(b, URL, preset); page.evaluate("() => settings.set('fpsCounter', false)")
        for t in times:
            for w in WEATHERS:
                begin(page, scene, t, w, frames=45); out[t, w] = shot(page, size)
        if page.errors: print(page.errors[:3])
        b.close()
    return out


def sheet(scene, out, preset, size):
    W, H = size; L = T = 30
    with ThreadPoolExecutor(2) as ex: got = {k: v for d in ex.map(lambda t: part(scene, preset, t, size), [TIMES[:2], TIMES[2:]]) for k, v in d.items()}
    im = Image.new('RGB', (L + W * 5, T + H * 4), '#111'); d, f = ImageDraw.Draw(im), ImageFont.load_default(18)
    for c, w in enumerate(WEATHERS):
        d.text((L + W * c + 8, 5), w.capitalize(), fill='white', font=f)
        for r, t in enumerate(TIMES): im.paste(got[t, w], (L + W * c, T + H * r))
    for r, t in enumerate(TIMES):
        s = Image.new('RGB', (H, L), '#111'); ImageDraw.Draw(s).text((8, 5), f'{t.capitalize()}  ·  {preset.capitalize()}', fill='white', font=f); im.paste(s.rotate(90, expand=True), (0, T + H * r))
    im.save(out, quality=88); print(out, im.size)


def canopy(folder, preset):
    with sync_playwright() as p:
        b = p.chromium.launch(args=GPU); page = page_for(b, URL, preset, (1920, 1080)); page.evaluate("() => settings.set('fpsCounter', false)")
        for t in ('day', 'night'):
            begin(page, 'stand_cockpit', t, 'rain', frames=20, head=(0.55, 0.12)); close_canopy(page, 200); shot(page).save(f'{folder}/canopy-{t}.jpg', quality=92)
            page.evaluate('() => { rig.headYaw = 0.75; rig.headPitch = 0.22; rig.fovCockpit = rig.fovTarget = 32; __frames(4, 16); }'); shot(page).save(f'{folder}/canopy-{t}-close.jpg', quality=92)
        b.close()


if __name__ == '__main__':
    what, out = sys.argv[1:3]; q = sys.argv[3] if len(sys.argv) > 3 else 'high'
    if what == 'canopy': canopy(out, q)
    else: sheet({'runway': 'runway07', 'approach': 'approach_2'}[what], out, q, (640, 360) if what == 'runway' else (480, 270))
