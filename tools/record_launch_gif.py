"""Record a silky-smooth launch promo GIF + MP4 directly from the built app.

Uses __tot.setManual(true) + __tot.stepFrame(1/FPS) so headless SwiftShader captures
full-quality lighting, shadows, motion-blur ghosts, and golden glints at exact 24fps.

Usage: python3 tools/record_launch_gif.py [OUT_DIR] [SCRATCH_DIR] [URL]
"""
import json
import os
import shutil
import signal
import subprocess
import sys
import time
import urllib.request
from playwright.sync_api import sync_playwright

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
out_dir = sys.argv[1] if len(sys.argv) > 1 else "/tmp/promo"
scratch_dir = sys.argv[2] if len(sys.argv) > 2 else os.path.join(out_dir, "scratch")
cli_url = sys.argv[3] if len(sys.argv) > 3 else None

os.makedirs(out_dir, exist_ok=True)
os.makedirs(scratch_dir, exist_ok=True)

frames_dir = os.path.join(scratch_dir, "frames")
if os.path.exists(frames_dir):
    shutil.rmtree(frames_dir)
os.makedirs(frames_dir, exist_ok=True)

FPS = 24
DT = 1.0 / FPS
W, H = 390, 780
PREVIEW_PORT = 4173


def start_preview_server():
    proc = subprocess.Popen(
        ["npx", "vite", "preview", "--host", "127.0.0.1", "--port", str(PREVIEW_PORT), "--strictPort"],
        cwd=REPO_ROOT,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        preexec_fn=os.setsid,
    )
    probe_url = f"http://127.0.0.1:{PREVIEW_PORT}/"
    deadline = time.time() + 30
    while time.time() < deadline:
        if proc.poll() is not None:
            raise RuntimeError(f"vite preview exited early with code {proc.returncode}")
        try:
            with urllib.request.urlopen(probe_url, timeout=1.5) as resp:
                if resp.status == 200:
                    return proc
        except Exception:
            time.sleep(0.25)
    os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
    proc.wait(timeout=5)
    raise RuntimeError("Timed out waiting for vite preview server on port 4173")


def ease_in_out_cubic(t):
    return 4 * t * t * t if t < 0.5 else 1 - ((-2 * t + 2) ** 3) / 2


def encode_gif(frames_pattern, pal_path, gif_path, fps, scale_expr, max_colors):
    vf_gif = f"fps={fps},scale={scale_expr}:flags=lanczos"
    subprocess.run([
        "ffmpeg", "-y", "-framerate", str(FPS),
        "-i", frames_pattern,
        "-vf", f"{vf_gif},palettegen=max_colors={max_colors}:stats_mode=diff",
        pal_path,
    ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    subprocess.run([
        "ffmpeg", "-y", "-framerate", str(FPS),
        "-i", frames_pattern,
        "-i", pal_path,
        "-lavfi", f"{vf_gif} [x]; [x][1:v] paletteuse=dither=sierra2_4a",
        "-loop", "0",
        gif_path,
    ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


server_proc = None
markers = {}

try:
    if cli_url:
        url = cli_url
    else:
        print(f"Starting vite preview on http://127.0.0.1:{PREVIEW_PORT}/ ...")
        server_proc = start_preview_server()
        url = f"http://127.0.0.1:{PREVIEW_PORT}/?swap=glint"

    with sync_playwright() as p:
        b = p.chromium.launch(args=[
            "--use-gl=angle", "--use-angle=swiftshader",
            "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist",
        ])
        pg = b.new_page(
            viewport={"width": W, "height": H},
            device_scale_factor=1,
            is_mobile=True,
            has_touch=True,
        )
        pg.goto(url, wait_until="domcontentloaded")
        pg.wait_for_function(
            "() => Boolean(window.__tot && window.__tot.S.mode === 'rest' && window.__tot.next && window.__tot.next.ready && document.body.classList.contains('ready'))",
            timeout=120000,
        )

        # Wait for webfonts and preload + decode all 21 obv and dock thumbnails so zero pop-in occurs
        pg.evaluate("""async () => {
            if (document.fonts && document.fonts.ready) await document.fonts.ready;
            const ids = window.__tot.COINS.map(c => c.id);
            const urls = [];
            for (const id of ids) {
                urls.push(`./thumbs/${id}_obv.webp`);
                urls.push(`./thumbs/${id}_dock.webp`);
            }
            await Promise.all(urls.map(src => new Promise(resolve => {
                const img = new Image();
                img.src = src;
                if (img.decode) {
                    img.decode().then(resolve).catch(resolve);
                } else {
                    img.onload = resolve;
                    img.onerror = resolve;
                }
            })));
        }""")

        # Allow opening epigraph & caption fade-in to settle cleanly
        pg.wait_for_timeout(800)

        # Pause rAF loop and step Three.js deterministically at exact 24fps
        pg.evaluate("() => window.__tot.setManual(true)")

        idx = [0]

        def snap(n_frames=1):
            for _ in range(n_frames):
                pg.evaluate("(dt) => window.__tot.stepFrame(dt)", DT)
                pg.screenshot(path=os.path.join(frames_dir, f"f_{idx[0]:04d}.png"))
                idx[0] += 1

        def mark(name):
            markers[name] = idx[0]

        def arm_toss_rng(face_val, drift_r, prec_r):
            pg.evaluate(
                """([fv, dr, pr]) => {
                    if (!window.__origRand) window.__origRand = Math.random;
                    const seq = [0.5, fv, dr, pr];
                    let k = 0;
                    Math.random = () => (k < seq.length ? seq[k++] : window.__origRand());
                }""",
                [face_val, drift_r, prec_r],
            )

        def restore_rng():
            pg.evaluate("() => { if (window.__origRand) Math.random = window.__origRand; }")

        def run_toss_flight(hold_after=24, tag="toss"):
            restored = False
            for _ in range(90):
                snap(1)
                mode = pg.evaluate("() => window.__tot.S.mode")
                if mode == "flight" and not restored:
                    restore_rng()
                    restored = True
                if mode == "rest":
                    break
            if not restored:
                restore_rng()
            mark(f"{tag}_landed")
            for k in range(hold_after):
                if k == 4:
                    pg.wait_for_function(
                        "() => document.getElementById('caption').classList.contains('show')",
                        timeout=5000,
                    )
                    pg.wait_for_timeout(120)
                snap(1)

        # Scene 1: Opening Home (marble hand, Modern ₹1, epigraph, FLICK pill) — 1.0s
        mark("opening")
        snap(24)

        # Scene 2: Toss #1 -> 20th c. First Republic One Rupee (Heads)
        mark("toss1_start")
        arm_toss_rng(0.15, 0.54, 0.58)
        pg.evaluate("() => window.__tot.toss(1.0)")
        run_toss_flight(hold_after=24, tag="toss1")

        # Scene 3: Toss #2 -> 19th c. One Rupee of William IV (Tails)
        pg.wait_for_function(
            "() => Boolean(window.__tot.next && window.__tot.next.ready && window.__tot.next.def.id === '19')",
            timeout=60000,
        )
        mark("toss2_start")
        arm_toss_rng(0.85, 0.44, 0.42)
        pg.evaluate("() => window.__tot.toss(1.0)")
        run_toss_flight(hold_after=22, tag="toss2")

        # Scene 4: Magnified Century Dock Glide (19th c. idx 18 -> 4th c. Gupta Gold idx 3)
        dock_geo = pg.evaluate("""() => {
            const dock = document.getElementById('dock');
            const r = dock.getBoundingClientRect();
            const base = parseFloat(dock.style.getPropertyValue('--d')) || 12;
            const gap = 2.5;
            const n = dock.children.length || 21;
            const pitch = base + gap;
            const rest = n * pitch - gap;
            return { centerX: r.left + r.width / 2, top: r.top, base, pitch, rest };
        }""")

        def dock_x(i):
            return dock_geo["centerX"] + (i * dock_geo["pitch"] + dock_geo["base"] / 2 - dock_geo["rest"] / 2)

        dock_y = dock_geo["top"] + 18.0
        mark("dock_start")
        pg.mouse.move(dock_x(18.0), dock_y)
        pg.mouse.down()
        is_dock_active = pg.evaluate(
            "() => document.getElementById('dock').classList.contains('active') && document.getElementById('dock-label').classList.contains('show')"
        )
        if not is_dock_active:
            raise RuntimeError("Dock pointerdown did not activate .dock.active / .dock-label.show")

        snap(4)

        glide_frames = 44
        for step_i in range(1, glide_frames + 1):
            t = step_i / glide_frames
            u = ease_in_out_cubic(t)
            cur_idx = 18.0 + (3.0 - 18.0) * u
            pg.mouse.move(dock_x(cur_idx), dock_y)
            snap(1)

        mark("dock_hold_04")
        snap(14)

        # Pre-prepare coin '04' so mouse.up() fires dockEnd(true) -> toss(1) immediately
        pg.evaluate("async () => { await window.__tot.prepareNext(window.__tot.COINS[3]); }")
        pg.wait_for_function(
            "() => Boolean(window.__tot.next && window.__tot.next.ready && window.__tot.next.def.id === '04')",
            timeout=60000,
        )

        # Scene 5: Toss #3 (Dock Release -> Direct Jump into 4th c. Samudragupta Gupta Gold, Heads)
        mark("toss3_start")
        arm_toss_rng(0.12, 0.52, 0.55)
        pg.mouse.up()
        pg.wait_for_function("() => window.__tot.S.mode !== 'rest'", timeout=10000)
        run_toss_flight(hold_after=26, tag="toss3")

        # Scene 6: Art-Book Index -> The Collection
        mark("index_open")
        pg.locator("#wordmark").click()
        pg.evaluate("() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); }")
        for f_i in range(22):
            if f_i == 16:
                pg.locator('a[data-chamber="gallery"]').hover()
            snap(1)

        mark("collection_open")
        pg.locator('a[data-chamber="gallery"]').click()
        pg.wait_for_function(
            "() => document.getElementById('gallery').classList.contains('open')",
            timeout=5000,
        )
        pg.evaluate("""async () => {
            const imgs = [...document.querySelectorAll('#gallery-grid img')];
            imgs.forEach(i => { i.loading = 'eager'; });
            await Promise.all(imgs.map(i => i.complete ? Promise.resolve() : new Promise(res => {
                i.onload = res;
                i.onerror = res;
            })));
        }""")
        snap(18)

        max_scroll = pg.evaluate("""() => {
            const el = document.querySelector('.gallery-scroll');
            return Math.max(0, el.scrollHeight - el.clientHeight);
        }""")
        scroll_frames = 44
        mark("collection_scroll")
        for s_i in range(1, scroll_frames + 1):
            t = s_i / scroll_frames
            y_pos = max_scroll * ease_in_out_cubic(t)
            pg.evaluate("(y) => { document.querySelector('.gallery-scroll').scrollTop = y; }", y_pos)
            snap(1)

        mark("collection_bottom")
        snap(24)

        b.close()

    total_frames = idx[0]
    markers["total_frames"] = total_frames
    markers["fps"] = FPS
    with open(os.path.join(scratch_dir, "markers.json"), "w") as mf:
        json.dump(markers, mf, indent=2)

    print(f"Captured {total_frames} frames at {FPS}fps ({total_frames / FPS:.2f}s)")

    mp4_path = os.path.join(out_dir, "toss_of_time_launch.mp4")
    gif_path = os.path.join(out_dir, "toss_of_time_launch.gif")
    pal_path = os.path.join(scratch_dir, "palette.png")
    frames_pattern = os.path.join(frames_dir, "f_%04d.png")

    # High-craft H.264 MP4 (ideal for WhatsApp, X, Instagram, LinkedIn)
    subprocess.run([
        "ffmpeg", "-y", "-framerate", str(FPS),
        "-i", frames_pattern,
        "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "19", "-preset", "slow",
        "-movflags", "+faststart", mp4_path,
    ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    # Crisp 2-pass palette-optimized GIF (ideal for social launch posts)
    encode_gif(frames_pattern, pal_path, gif_path, fps=20, scale_expr="360:720", max_colors=192)
    gif_bytes = os.path.getsize(gif_path)
    if gif_bytes > int(6.5 * 1024 * 1024):
        print(f"GIF was {gif_bytes / (1024 * 1024):.2f} MB (>6.5 MB); re-encoding lighter variant...")
        encode_gif(frames_pattern, pal_path, gif_path, fps=16, scale_expr="340:680", max_colors=160)

    print(f"MP4: {os.path.getsize(mp4_path) / (1024 * 1024):.2f} MB ({os.path.getsize(mp4_path) // 1024} KB) -> {mp4_path}")
    print(f"GIF: {os.path.getsize(gif_path) / (1024 * 1024):.2f} MB ({os.path.getsize(gif_path) // 1024} KB) -> {gif_path}")

finally:
    if server_proc is not None and server_proc.poll() is None:
        try:
            os.killpg(os.getpgid(server_proc.pid), signal.SIGTERM)
            server_proc.wait(timeout=5)
        except Exception:
            try:
                os.killpg(os.getpgid(server_proc.pid), signal.SIGKILL)
            except Exception:
                pass
