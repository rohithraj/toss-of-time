"""Record a silky-smooth launch promo GIF + MP4 directly from the live app.

Uses __tot.setManual(true) + __tot.stepFrame(1/FPS) so headless SwiftShader captures
full-quality lighting, shadows, motion-blur ghosts, and golden glints at exact 24fps.

Usage: python3 tools/record_launch_gif.py OUT_DIR [url]
"""
import os
import shutil
import subprocess
import sys
from playwright.sync_api import sync_playwright

out_dir = sys.argv[1] if len(sys.argv) > 1 else "/tmp/promo"
url = sys.argv[2] if len(sys.argv) > 2 else "http://localhost:5173/?swap=glint"
frames_dir = os.path.join(out_dir, "frames")
if os.path.exists(frames_dir):
    shutil.rmtree(frames_dir)
os.makedirs(frames_dir, exist_ok=True)

FPS = 24
DT = 1.0 / FPS
W, H = 390, 740

with sync_playwright() as p:
    b = p.chromium.launch(args=[
        "--use-gl=angle", "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist",
    ])
    pg = b.new_page(viewport={"width": W, "height": H}, device_scale_factor=1, is_mobile=True, has_touch=True)
    pg.goto(url)
    pg.wait_for_function("window.__tot && window.__tot.S.mode === 'rest' && window.__tot.next && window.__tot.next.ready", timeout=120000)
    pg.wait_for_timeout(1200)
    # Pause rAF loop and step deterministically at 24fps
    pg.evaluate("__tot.setManual(true)")

    idx = [0]
    def snap(n_frames=1):
        for _ in range(n_frames):
            pg.evaluate(f"__tot.stepFrame({DT})")
            pg.screenshot(path=os.path.join(frames_dir, f"f_{idx[0]:04d}.png"))
            idx[0] += 1

    def wait_css(ms):
        # Advance real wall clock slightly for CSS transitions alongside deterministic 3D steps
        pg.wait_for_timeout(ms)

    def do_toss(target_id=None, hold_after=22):
        if target_id:
            pg.evaluate(f"""async () => {{
                const def = __tot.COINS.find(c => c.id === '{target_id}');
                await __tot.prepareNext(def);
            }}""")
            pg.wait_for_function(f"__tot.next && __tot.next.ready && __tot.next.def.id === '{target_id}'", timeout=60000)
        pg.evaluate("__tot.toss(1.0)")
        # Step through windup + full flight until landed
        for _ in range(90):
            snap(1)
            mode = pg.evaluate("__tot.S.mode")
            if mode == "rest":
                break
        # Let catch wobble + hand dip play out while CSS caption fades in
        for k in range(hold_after):
            if k == 4:
                wait_css(420)  # trigger onLanded timeout + caption fade-in
            snap(1)

    # Scene 1: Opening (marble hand, Modern ₹1, epigraph, FLICK pill) — ~1.0s
    snap(22)

    # Scene 2: Toss 1 -> 20th c. First Republic One Rupee (1950)
    do_toss("20", hold_after=20)

    # Scene 3: Toss 2 -> 7th c. Gold Varaha Coin of the Chalukyas of Badami
    do_toss("07", hold_after=20)

    # Scene 4: Toss 3 -> 17th c. Zodiac Mohur of Jahangir, Leo
    do_toss("17", hold_after=18)

    # Scene 5: Tap coin -> Detail View opens with golden callouts!
    pg.evaluate("__tot.openDetail()")
    for k in range(34):
        if k in (4, 14, 24):
            wait_css(220)
        snap(1)

    # Scene 6: Flip to Reverse face in Detail View -> Reverse callouts appear!
    other = 1 - pg.evaluate("__tot.S.dFace")
    pg.evaluate(f"__tot.setDetailFace({other})")
    for k in range(34):
        if k in (10, 22):
            wait_css(220)
        snap(1)

    b.close()

print(f"Captured {idx[0]} frames at {FPS}fps ({idx[0]/FPS:.1f}s)")

mp4_path = os.path.join(out_dir, "toss_of_time_launch.mp4")
gif_path = os.path.join(out_dir, "toss_of_time_launch.gif")
pal_path = os.path.join(out_dir, "palette.png")

# High-craft H.264 MP4 (ideal for WhatsApp, X, Instagram, LinkedIn)
subprocess.run([
    "ffmpeg", "-y", "-framerate", str(FPS),
    "-i", os.path.join(frames_dir, "f_%04d.png"),
    "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "19", "-preset", "slow",
    "-movflags", "+faststart", mp4_path,
], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

# Crisp 2-pass palette-optimized GIF (ideal for social launch posts)
vf_gif = "fps=20,scale=360:-1:flags=lanczos"
subprocess.run([
    "ffmpeg", "-y", "-framerate", str(FPS),
    "-i", os.path.join(frames_dir, "f_%04d.png"),
    "-vf", f"{vf_gif},palettegen=max_colors=192:stats_mode=diff", pal_path,
], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

subprocess.run([
    "ffmpeg", "-y", "-framerate", str(FPS),
    "-i", os.path.join(frames_dir, "f_%04d.png"),
    "-i", pal_path,
    "-lavfi", f"{vf_gif} [x]; [x][1:v] paletteuse=dither=sierra2_4a",
    gif_path,
], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

print("MP4:", os.path.getsize(mp4_path) // 1024, "KB ->", mp4_path)
print("GIF:", os.path.getsize(gif_path) // 1024, "KB ->", gif_path)
