"""One picture with every scene at all four times of day. contact_sheet.py PRESET OUT.jpg [url]. Needs Pillow."""
import io
import sys
from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright
from scenes import GPU, begin, page_for

TIMES = ['dawn', 'day', 'dusk', 'night']
ROWS = [('menu', 'Main menu', {}), ('stand_cockpit', 'Stand, cockpit (cold)', {}), ('stand_outside', 'Stand, outside', {}), ('runway07', 'Runway 07', {}), ('coast_1000', 'Coast, 1,000 m', {}),
        ('high_5000', '5,000 m', {}), ('approach_10', 'Approach 10 km', {}), ('approach_5', 'Approach 5 km', {}), ('approach_1', 'Approach 1 km', {})]
W, H, LEFT, TOP = 640, 360, 34, 34

if __name__ == '__main__':
    preset, out = sys.argv[1:3]
    url = sys.argv[3] if len(sys.argv) > 3 else 'http://127.0.0.1:5173/'
    sheet = Image.new('RGB', (LEFT + W * 4, TOP + H * len(ROWS)), '#111')
    draw, font = ImageDraw.Draw(sheet), ImageFont.load_default(20)
    with sync_playwright() as p:
        b = p.chromium.launch(args=GPU)
        page = page_for(b, url, preset)
        for c, t in enumerate(TIMES):
            draw.text((LEFT + W * c + 10, 5), f'{t.capitalize()}  ·  {preset.capitalize()}', fill='white', font=font)
            for r, (scene, label, more) in enumerate(ROWS):
                if scene == 'menu':
                    begin(page, 'stand_outside', t)
                    page.evaluate("(t) => { session.leave(); menuCamera.reset(); document.querySelector('#hud, canvas ~ canvas')?.getContext?.('2d')?.clearRect(0, 0, 4096, 4096); main.show('main'); __time(t); __frames(12, 50); }", t)
                else:
                    page.evaluate('() => main.hide()')
                    begin(page, scene, t, **more)
                im = Image.open(io.BytesIO(page.screenshot())).convert('RGB').resize((W, H), Image.LANCZOS)
                sheet.paste(im, (LEFT + W * c, TOP + H * r))
                if c == 0:
                    side = Image.new('RGB', (H, LEFT), '#111')
                    ImageDraw.Draw(side).text((10, 5), label, fill='white', font=font)
                    sheet.paste(side.rotate(90, expand=True), (0, TOP + H * r))
        if page.errors: print(page.errors[:5])
        b.close()
    sheet.save(out, quality=88)
    print(out, sheet.size)
