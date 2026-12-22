#!/usr/bin/env python3
"""Render hand_preview.html headlessly. Usage: shoot.py out.png [query]"""
import sys
from playwright.sync_api import sync_playwright

out = sys.argv[1]
query = sys.argv[2] if len(sys.argv) > 2 else ""
with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
    pg = b.new_page(viewport={"width": int(sys.argv[3]) if len(sys.argv) > 3 else 390, "height": int(sys.argv[4]) if len(sys.argv) > 4 else 844}, device_scale_factor=1)
    pg.on("console", lambda m: print("console:", m.text) if m.type in ("error", "warning") else None)
    pg.goto("http://localhost:5173/tools/hand_preview.html" + query)
    pg.wait_for_selector("body[data-ready='1']", timeout=60000)
    pg.wait_for_timeout(1500)
    pg.screenshot(path=out)
    b.close()
print("saved", out)
