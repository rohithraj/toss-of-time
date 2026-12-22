"""Render static coin thumbnails for the dock and gallery.

python3 tools/make_thumbs.py  (needs the vite dev server on :5173)
writes public/thumbs/XX_obv.webp (384px), XX_rev.webp (384px), XX_dock.webp (112px)
"""
import base64, io, os
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'thumbs')
os.makedirs(OUT, exist_ok=True)

with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
    pg = b.new_page(viewport={"width": 512, "height": 512})
    pg.goto("http://localhost:5173/tools/thumbs.html")
    pg.wait_for_function("window.ready === true", timeout=60000)
    ids = pg.evaluate("window.ids")
    for i in ids:
        for face in ("obv", "rev"):
            url = pg.evaluate(f"window.renderThumb('{i}', '{face}')")
            im = Image.open(io.BytesIO(base64.b64decode(url.split(",", 1)[1]))).convert("RGBA")
            bbox = im.getchannel("A").point(lambda a: 255 if a > 8 else 0).getbbox()
            if bbox:
                # square crop around the coin with a small margin
                cx, cy = (bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2
                s = max(bbox[2] - bbox[0], bbox[3] - bbox[1]) * 1.04 / 2
                im = im.crop((int(cx - s), int(cy - s), int(cx + s), int(cy + s)))
            im.resize((384, 384), Image.LANCZOS).save(os.path.join(OUT, f"{i}_{face}.webp"), quality=88, method=6)
            if face == "obv":
                im.resize((112, 112), Image.LANCZOS).save(os.path.join(OUT, f"{i}_dock.webp"), quality=90, method=6)
            print(i, face, flush=True)
    b.close()
