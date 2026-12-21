"""Headless visual check: render the page on a phone viewport and save screenshots.

python3 tools/shot.py OUT_PREFIX [--actions "wait:2000,shot,toss,wait:300,shot,..."] [--url URL]
"""
import argparse, sys
from playwright.sync_api import sync_playwright

ap = argparse.ArgumentParser()
ap.add_argument("out")
ap.add_argument("--url", default="http://localhost:5173/")
ap.add_argument("--actions", default="wait:2500,shot")
ap.add_argument("--w", type=int, default=390)
ap.add_argument("--h", type=int, default=844)
a = ap.parse_args()

with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
    pg = b.new_page(viewport={"width": a.w, "height": a.h}, device_scale_factor=1, is_mobile=True, has_touch=True)
    logs = []
    pg.on("console", lambda m: logs.append(f"[{m.type}] {m.text}"))
    pg.on("pageerror", lambda e: logs.append(f"[pageerror] {e}"))
    pg.goto(a.url)
    n = 0
    for act in a.actions.split(","):
        if act.startswith("wait:"):
            pg.wait_for_timeout(int(act[5:]))
        elif act == "shot":
            pg.screenshot(path=f"{a.out}_{n:02d}.png")
            n += 1
        elif act.startswith("js:"):
            pg.evaluate(act[3:])
        elif act == "toss":
            pg.evaluate("window.__tot.toss()")
        elif act == "detail":
            pg.evaluate("window.__tot.openDetail()")
        elif act.startswith("tap:"):
            x, y = act[4:].split(":")
            pg.mouse.click(float(x), float(y))
    print("\n".join(logs[-30:]))
    b.close()
