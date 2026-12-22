"""Filmstrip of one toss.  python3 tools/filmstrip.py OUT.jpg [query]"""
import sys, io
from PIL import Image
from playwright.sync_api import sync_playwright

out = sys.argv[1]
q = sys.argv[2] if len(sys.argv) > 2 else ""
with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
    pg = b.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=1, is_mobile=True, has_touch=True)
    pg.goto(f"http://localhost:5173/?q=low&{q}")
    pg.wait_for_function("window.__tot && window.__tot.S.mode === 'rest' && window.__tot.next && window.__tot.next.ready", timeout=90000)
    pg.wait_for_timeout(1500)
    pg.evaluate("__tot.toss()")
    frames = []
    for i in range(40):
        frames.append(Image.open(io.BytesIO(pg.screenshot())).convert("RGB").resize((195, 422)))
        if i > 4 and pg.evaluate("__tot.S.mode") == 'rest':
            break
    pg.wait_for_timeout(1200)
    frames.append(Image.open(io.BytesIO(pg.screenshot())).convert("RGB").resize((195, 422)))
    cols = 10
    rows = (len(frames) + cols - 1) // cols
    m = Image.new("RGB", (195 * cols, 422 * rows), "white")
    for k, f in enumerate(frames):
        m.paste(f, ((k % cols) * 195, (k // cols) * 422))
    m.save(out, quality=82)
    print(len(frames), "frames")
    b.close()
