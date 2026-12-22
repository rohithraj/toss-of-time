#!/usr/bin/env python3
"""Render several hand_preview.html views in one browser session.

Usage: shoot_multi.py OUTDIR W H name1 "query1" name2 "query2" ...
"""
import os
import sys

from playwright.sync_api import sync_playwright

outdir, W, H = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
pairs = list(zip(sys.argv[4::2], sys.argv[5::2]))
os.makedirs(outdir, exist_ok=True)
with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
    pg = b.new_page(viewport={"width": W, "height": H}, device_scale_factor=1)
    pg.on("console", lambda m: print("console:", m.text) if m.type in ("error", "warning") else None)
    for name, q in pairs:
        pg.goto("http://localhost:5173/tools/hand_preview.html" + q)
        pg.wait_for_selector("body[data-ready='1']", timeout=120000)
        pg.wait_for_timeout(500)
        out = os.path.join(outdir, name + ".png")
        pg.screenshot(path=out)
        print("saved", out)
    b.close()
