"""Scripted visual QA for round 2.  python3 tools/qa2.py OUTDIR [url]"""
import sys, os
from playwright.sync_api import sync_playwright

out = sys.argv[1]
url = sys.argv[2] if len(sys.argv) > 2 else "http://localhost:5173/?q=low"
os.makedirs(out, exist_ok=True)
STATE = "JSON.stringify({m:__tot.S.mode,b:__tot.S.detailBlend.toFixed(2),f:__tot.S.dFace,a:__tot.S.calloutA.toFixed(2),cur:__tot.current&&__tot.current.id,next:__tot.next&&__tot.next.def.id,face:__tot.S.face,edge:__tot.S.edge,hist:history.state&&history.state.v})"

with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
    pg = b.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=1, is_mobile=True, has_touch=True)
    errors = []
    pg.on("console", lambda m: errors.append(f"[{m.type}] {m.text}") if m.type == "error" else None)
    pg.on("pageerror", lambda e: errors.append(f"[pageerror] {e}"))
    pg.goto(url)
    pg.wait_for_function("window.__tot && window.__tot.S.mode === 'rest' && window.__tot.next && window.__tot.next.ready", timeout=90000)
    pg.wait_for_timeout(1500)
    n = [0]
    def shot(name):
        pg.screenshot(path=f"{out}/{n[0]:02d}_{name}.png"); n[0] += 1
        print(name, pg.evaluate(STATE), flush=True)

    shot("home")
    # 1. flick up to toss (21 -> 20)
    pg.mouse.move(195, 780); pg.mouse.down(); pg.mouse.move(195, 680, steps=4); pg.mouse.up()
    pg.wait_for_timeout(450); shot("flight")
    pg.wait_for_function("window.__tot.S.mode === 'rest' && window.__tot.current.id === '20'", timeout=60000)
    pg.wait_for_timeout(2000); shot("landed_20")

    # 2. open detail & flip to the other face so both obv and rev callouts are checked
    pg.evaluate("__tot.openDetail()")
    pg.wait_for_function("window.__tot.S.calloutA > 0.9", timeout=30000)
    pg.wait_for_timeout(500); shot("detail_faceA")
    other = 1 - pg.evaluate("__tot.S.dFace")
    pg.click(f"#face-toggle button[data-face='{other}']")
    pg.wait_for_function("window.__tot.S.calloutA > 0.9", timeout=30000)
    pg.wait_for_timeout(500); shot("detail_faceB")

    # 3. browser back returns home
    pg.go_back()
    pg.wait_for_function("window.__tot.S.mode === 'rest' && window.__tot.S.detailBlend < 0.05", timeout=30000)
    pg.wait_for_timeout(1000); shot("back_home")

    # 4. gallery + open coin 16 (Sher Shah) + back to gallery + back to home
    pg.click("#gallery-btn"); pg.wait_for_timeout(1500); shot("gallery")
    pg.click(".g-cell[data-id='16']")
    pg.wait_for_function("window.__tot.S.mode === 'detail' && window.__tot.S.calloutA > 0.9", timeout=30000)
    pg.wait_for_timeout(500); shot("detail_16")
    pg.go_back(); pg.wait_for_timeout(1000)
    pg.go_back(); pg.wait_for_function("window.__tot.S.mode === 'rest'", timeout=30000)

    # 5. shuffle toggle on
    pg.click("#shuffle-btn"); pg.wait_for_timeout(600); shot("shuffle_on")

    # 6. edge landing Easter egg test
    pg.goto(url + ("&" if "?" in url else "?") + "edge=1")
    pg.wait_for_function("window.__tot && window.__tot.S.mode === 'rest' && window.__tot.next && window.__tot.next.ready", timeout=90000)
    pg.evaluate("__tot.toss()")
    pg.wait_for_function("window.__tot.S.mode === 'rest' && window.__tot.S.edge === true", timeout=60000)
    pg.wait_for_timeout(1500); shot("edge_landed")

    print("ERRORS:", len(errors), errors)
    b.close()
    assert len(errors) == 0, f"Console/page errors: {errors}"
