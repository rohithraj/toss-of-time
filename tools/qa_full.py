"""Full visual & interactive QA for Toss of Time across mobile (390x844) and desktop (1280x800).
Verifies zero console/page errors, captures opening hand+₹1 state, mid-toss, landed coins
(obverse & reverse across metals), full-screen detail view, and desktop layout.
"""
import os, sys
from playwright.sync_api import sync_playwright

OUT = "/tmp/qa"
os.makedirs(OUT, exist_ok=True)
URL = "http://localhost:5173/?q=low"

errors = []
with sync_playwright() as p:
    b = p.chromium.launch(args=[
        "--use-gl=angle", "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--no-sandbox"
    ])
    # --- 1. Mobile 9:19.5 (390x844) ---
    pg = b.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=1, is_mobile=True, has_touch=True)
    pg.on("console", lambda m: errors.append(f"[console.{m.type}] {m.text}") if m.type == "error" else None)
    pg.on("pageerror", lambda e: errors.append(f"[pageerror] {e}"))
    pg.goto(URL, wait_until="networkidle")
    pg.wait_for_function("window.__tot && window.__tot.S.mode === 'rest'", timeout=30000)
    pg.wait_for_timeout(1200)
    pg.screenshot(path=f"{OUT}/01_opening_rupee_on_hand.png")
    print("01 opening:", pg.evaluate("window.__tot.current.id + ' ' + window.__tot.current.title"))

    # Trigger real toss and capture mid-flight + landed!
    pg.evaluate("window.__tot.toss()")
    pg.wait_for_timeout(450)
    pg.screenshot(path=f"{OUT}/02_mid_toss.png")
    pg.wait_for_function("window.__tot.S.mode === 'presented'", timeout=30000)
    pg.wait_for_timeout(1000)
    pg.screenshot(path=f"{OUT}/03_landed_random.png")
    print("03 landed:", pg.evaluate("window.__tot.current.id + ' ' + window.__tot.current.title"))

    # Inspect showcase coins (obverse & reverse)
    for cid, face, name in [
        ("17", 0, "04_jahangir_leo_obv"),
        ("17", 1, "05_jahangir_leo_rev"),
        ("04", 0, "06_samudragupta_lyrist"),
        ("19", 0, "07_william_iv_1835"),
        ("20", 1, "08_republic_1950_rev"),
        ("21", 1, "09_modern_1rs_rev"),
    ]:
        pg.evaluate(f"window.__tot.showCoin('{cid}', 'presented', {face})")
        pg.wait_for_timeout(900)
        pg.screenshot(path=f"{OUT}/{name}.png")

    # Open full-screen detail view on Jahangir Leo
    pg.evaluate("window.__tot.showCoin('17', 'presented', 0)")
    pg.wait_for_timeout(600)
    pg.evaluate("window.__tot.openDetail()")
    pg.wait_for_timeout(1200)
    pg.screenshot(path=f"{OUT}/10_detail_top.png")
    # Scroll down in detail view to verify paragraphs & attribution
    pg.evaluate("document.getElementById('detail-scroll').scrollTop = 420")
    pg.wait_for_timeout(400)
    pg.screenshot(path=f"{OUT}/11_detail_scrolled.png")
    pg.close()

    # --- 2. Desktop stretch check (1280x800) ---
    pg2 = b.new_page(viewport={"width": 1280, "height": 800}, device_scale_factor=1)
    pg2.on("pageerror", lambda e: errors.append(f"[desktop pageerror] {e}"))
    pg2.goto(URL, wait_until="networkidle")
    pg2.wait_for_function("window.__tot && window.__tot.S.mode === 'rest'", timeout=30000)
    pg2.evaluate("window.__tot.showCoin('01', 'presented', 0)")
    pg2.wait_for_timeout(900)
    pg2.screenshot(path=f"{OUT}/12_desktop.png")
    pg2.close()
    b.close()

print("ERRORS:", len(errors))
for e in errors:
    print(" ", e)
if errors:
    sys.exit(1)
