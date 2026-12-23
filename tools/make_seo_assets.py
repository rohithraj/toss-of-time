"""Generate SEO & social preview assets:
- public/og-image.jpg (1200x630, <220KB JPEG for WhatsApp, X, LinkedIn, iMessage)
- public/favicon.svg, favicon.ico, favicon-16x16.png, favicon-32x32.png
- public/apple-touch-icon.png (180x180), icon-192.png, icon-512.png
- public/site.webmanifest, robots.txt, sitemap.xml

Requires Vite dev server on :5173 (for rendering the marble hand + web fonts).
"""
import io
import json
import os
import base64
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUB = os.path.join(ROOT, "public")
SITE = "https://rohithraj.github.io/toss-of-time"

# 1. Render a clean high-res marble hand cutout on transparent background (from localhost:5173)
with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
    pg = b.new_page(viewport={"width": 600, "height": 844}, device_scale_factor=1)
    pg.goto("http://localhost:5173/")
    pg.wait_for_function("window.__tot && window.__tot.S.mode === 'rest'", timeout=90000)
    pg.wait_for_timeout(1200)
    # hide UI overlays so we capture only the sculpted marble hand + resting coin on transparent/parchment
    pg.evaluate("""() => {
      document.querySelectorAll('header, nav, .epigraph, .caption, .hint, .toast, .dock-label, .loader, .gallery, .detail, .index-sheet').forEach(e => e.style.display = 'none');
      document.body.style.transition = 'none';
      document.body.style.background = 'transparent';
      document.body.style.backgroundColor = 'transparent';
      document.body.style.backgroundImage = 'none';
      document.documentElement.style.background = 'transparent';
      document.documentElement.style.backgroundColor = 'transparent';
      document.documentElement.style.backgroundImage = 'none';
      const st = document.getElementById('stage');
      if (st) st.style.background = 'transparent';
    }""")
    pg.wait_for_timeout(300)
    hand_png = pg.screenshot(omit_background=True)
    b.close()

hand_im = Image.open(io.BytesIO(hand_png)).convert("RGBA")
print("hand top-left RGBA:", hand_im.getpixel((10, 10)))
hand_b64 = base64.b64encode(hand_png).decode()

def b64_img(rel):
    with open(os.path.join(PUB, rel), "rb") as f:
        return "data:image/webp;base64," + base64.b64encode(f.read()).decode()

# Iconic gold & silver coins for the rising time-arc
c04 = b64_img("thumbs/04_obv.webp")  # Gupta Samudragupta Lyrist gold
c11 = b64_img("thumbs/11_obv.webp")  # Chola gold tiger & fish
c16 = b64_img("thumbs/16_obv.webp")  # Sher Shah silver rupiya
c17 = b64_img("thumbs/17_obv.webp")  # Jahangir Leo gold mohur
c20 = b64_img("thumbs/20_rev.webp")  # 1950 First Republic rupee
c01 = b64_img("thumbs/01_obv.webp")  # Kushan Vima Kadphises gold

# 2. Compose the 1200x630 editorial OG preview card using real bundled fonts via localhost:5173
og_html = f"""<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  @font-face {{
    font-family: 'CG';
    src: url('/node_modules/@fontsource/cormorant-garamond/files/cormorant-garamond-latin-400-normal.woff2') format('woff2');
    font-weight: 400;
  }}
  @font-face {{
    font-family: 'CG';
    src: url('/node_modules/@fontsource/cormorant-garamond/files/cormorant-garamond-latin-500-normal.woff2') format('woff2');
    font-weight: 500;
  }}
  @font-face {{
    font-family: 'CG';
    src: url('/node_modules/@fontsource/cormorant-garamond/files/cormorant-garamond-latin-400-italic.woff2') format('woff2');
    font-weight: 400; font-style: italic;
  }}
  @font-face {{
    font-family: 'In';
    src: url('/node_modules/@fontsource/inter/files/inter-latin-500-normal.woff2') format('woff2');
    font-weight: 500;
  }}
  @font-face {{
    font-family: 'In';
    src: url('/node_modules/@fontsource/inter/files/inter-latin-400-normal.woff2') format('woff2');
    font-weight: 400;
  }}
  @font-face {{
    font-family: 'Dv';
    src: url('/node_modules/@fontsource/tiro-devanagari-hindi/files/tiro-devanagari-hindi-devanagari-400-normal.woff2') format('woff2');
  }}
  * {{ box-sizing: border-box; margin: 0; padding: 0; }}
  body {{
    width: 1200px; height: 630px; overflow: hidden; position: relative;
    background:
      radial-gradient(62% 85% at 72% 45%, rgba(255, 250, 236, 0.95), rgba(241, 238, 232, 0) 70%),
      radial-gradient(50% 60% at 24% 30%, rgba(255, 255, 255, 0.72), rgba(241, 238, 232, 0) 75%),
      linear-gradient(135deg, #F5F2EC 0%, #ECE6DA 100%);
    color: #1D1B18;
    font-family: 'In', sans-serif;
  }}
  .frame {{
    position: absolute; inset: 22px;
    border: 1px solid rgba(168, 128, 48, 0.24);
    border-radius: 18px;
    pointer-events: none;
  }}
  .left {{
    position: absolute; left: 74px; top: 96px; width: 550px; z-index: 4;
  }}
  .eyebrow {{
    display: flex; align-items: baseline; gap: 14px;
    font-size: 13px; font-weight: 500; letter-spacing: 0.28em; text-transform: uppercase;
    color: #9A7428;
  }}
  .deva {{ font-family: 'Dv', serif; font-size: 24px; letter-spacing: 0; color: #5E5548; }}
  h1 {{
    margin-top: 22px;
    font-family: 'CG', serif; font-weight: 400; font-size: 92px; line-height: 0.95;
    letter-spacing: -0.015em; color: #1D1B18;
  }}
  .sub {{
    margin-top: 26px;
    font-family: 'CG', serif; font-style: italic; font-size: 30px; line-height: 1.32;
    color: #4E4A43; max-width: 500px;
  }}
  .pill {{
    margin-top: 40px; display: inline-flex; align-items: center; gap: 12px;
    padding: 13px 24px 12px; border-radius: 999px;
    background: rgba(255, 255, 255, 0.72);
    border: 1px solid rgba(168, 128, 48, 0.45);
    box-shadow: 0 12px 28px -16px rgba(80, 55, 10, 0.35);
    font-size: 12px; font-weight: 500; letter-spacing: 0.24em; text-transform: uppercase;
    color: #1D1B18;
  }}
  .dot {{ width: 8px; height: 8px; border-radius: 50%; background: #C9A45C; }}
  .right {{
    position: absolute; right: 0; top: 0; width: 620px; height: 630px; overflow: hidden;
  }}
  /* subtle dotted golden time-arc behind the coins */
  .arc {{
    position: absolute; inset: 0; z-index: 1;
  }}
  .hand {{
    position: absolute; right: 10px; bottom: -16px; width: 510px; z-index: 3;
    filter: drop-shadow(0 18px 28px rgba(45, 35, 20, 0.10));
  }}
  .coin {{
    position: absolute; z-index: 2; object-fit: contain;
    filter: drop-shadow(0 18px 22px rgba(55, 38, 10, 0.24)) drop-shadow(0 2px 4px rgba(0, 0, 0, 0.14));
  }}
  .c-main {{ width: 196px; height: 196px; left: 210px; top: 68px; z-index: 4; }}
  .c-2 {{ width: 124px; height: 124px; left: 68px; top: 152px; opacity: 0.96; }}
  .c-3 {{ width: 112px; height: 112px; left: 432px; top: 130px; opacity: 0.96; }}
  .c-4 {{ width: 86px; height: 86px; left: 32px; top: 310px; opacity: 0.88; }}
  .c-5 {{ width: 92px; height: 92px; left: 478px; top: 274px; opacity: 0.90; }}
  .glint {{
    position: absolute; left: 372px; top: 82px; width: 72px; height: 72px; z-index: 5;
    background: radial-gradient(circle, rgba(255,252,235,1) 0%, rgba(235,195,105,0.65) 18%, rgba(235,195,105,0) 65%);
  }}
  .glint::before, .glint::after {{
    content: ''; position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
    background: linear-gradient(90deg, transparent, rgba(255,244,205,0.95), transparent);
  }}
  .glint::before {{ width: 76px; height: 2px; }}
  .glint::after {{ width: 2px; height: 76px; background: linear-gradient(180deg, transparent, rgba(255,244,205,0.95), transparent); }}
</style>
</head>
<body>
  <div class="frame"></div>
  <div class="left">
    <div class="eyebrow"><span class="deva">१ — २१</span><span>21 Centuries of India</span></div>
    <h1>Toss of Time</h1>
    <p class="sub">Toss a coin to travel back in time through 2,000 years of Indian history — from the modern rupee to Kushan gold.</p>
    <div class="pill"><span class="dot"></span><span>Toss to travel · Tap to read</span></div>
  </div>
  <div class="right">
    <svg class="arc" viewBox="0 0 620 630">
      <path d="M 75 370 Q 305 60 535 330" fill="none" stroke="#B8913F" stroke-width="1.5" stroke-dasharray="2 7" opacity="0.55" />
      <circle cx="308" cy="166" r="118" fill="none" stroke="#B8913F" stroke-width="1" stroke-dasharray="1.5 6" opacity="0.35" />
    </svg>
    <img class="coin c-4" src="{c01}" />
    <img class="coin c-2" src="{c04}" />
    <img class="coin c-main" src="{c17}" />
    <img class="coin c-3" src="{c11}" />
    <img class="coin c-5" src="{c16}" />
    <div class="glint"></div>
    <img class="hand" src="data:image/png;base64,{hand_b64}" />
  </div>
</body>
</html>"""

og_path = os.path.join(ROOT, "tools", "_og_render.html")
with open(og_path, "w") as f:
    f.write(og_html)

with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={"width": 1200, "height": 630}, device_scale_factor=1)
    pg.goto("http://localhost:5173/tools/_og_render.html", wait_until="networkidle")
    pg.wait_for_timeout(800)
    png_bytes = pg.screenshot()
    b.close()

os.remove(og_path)

im = Image.open(io.BytesIO(png_bytes)).convert("RGB")
im.save(os.path.join(PUB, "og-image.jpg"), "JPEG", quality=88, optimize=True, progressive=True)
print("og-image.jpg:", os.path.getsize(os.path.join(PUB, "og-image.jpg")) // 1024, "KB")

def render_variant_og(out_name, eyebrow_deva, eyebrow_text, title_html, sub_text, pill_text, main_coin, side_coins):
    c_main = side_coins[0]
    html = f"""<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  @font-face {{ font-family: 'CG'; src: url('/node_modules/@fontsource/cormorant-garamond/files/cormorant-garamond-latin-400-normal.woff2') format('woff2'); font-weight: 400; }}
  @font-face {{ font-family: 'CG'; src: url('/node_modules/@fontsource/cormorant-garamond/files/cormorant-garamond-latin-500-normal.woff2') format('woff2'); font-weight: 500; }}
  @font-face {{ font-family: 'CG'; src: url('/node_modules/@fontsource/cormorant-garamond/files/cormorant-garamond-latin-400-italic.woff2') format('woff2'); font-weight: 400; font-style: italic; }}
  @font-face {{ font-family: 'In'; src: url('/node_modules/@fontsource/inter/files/inter-latin-500-normal.woff2') format('woff2'); font-weight: 500; }}
  @font-face {{ font-family: 'Dv'; src: url('/node_modules/@fontsource/tiro-devanagari-hindi/files/tiro-devanagari-hindi-devanagari-400-normal.woff2') format('woff2'); }}
  * {{ box-sizing: border-box; margin: 0; padding: 0; }}
  body {{
    width: 1200px; height: 630px; overflow: hidden; position: relative;
    background:
      radial-gradient(62% 85% at 72% 45%, rgba(255, 250, 236, 0.95), rgba(241, 238, 232, 0) 70%),
      radial-gradient(50% 60% at 24% 30%, rgba(255, 255, 255, 0.72), rgba(241, 238, 232, 0) 75%),
      linear-gradient(135deg, #F5F2EC 0%, #ECE6DA 100%);
    color: #1D1B18;
    font-family: 'In', sans-serif;
  }}
  .frame {{ position: absolute; inset: 22px; border: 1px solid rgba(168, 128, 48, 0.24); border-radius: 18px; pointer-events: none; }}
  .left {{ position: absolute; left: 74px; top: 96px; width: 570px; z-index: 4; }}
  .eyebrow {{ display: flex; align-items: baseline; gap: 14px; font-size: 13px; font-weight: 500; letter-spacing: 0.26em; text-transform: uppercase; color: #9A7428; }}
  .deva {{ font-family: 'Dv', serif; font-size: 22px; letter-spacing: 0; color: #5E5548; }}
  h1 {{ margin-top: 22px; font-family: 'CG', serif; font-weight: 400; font-size: 84px; line-height: 0.96; letter-spacing: -0.015em; color: #1D1B18; }}
  .sub {{ margin-top: 24px; font-family: 'CG', serif; font-style: italic; font-size: 30px; line-height: 1.32; color: #4E4A43; max-width: 520px; }}
  .pill {{ margin-top: 38px; display: inline-flex; align-items: center; gap: 12px; padding: 13px 24px 12px; border-radius: 999px; background: rgba(255, 255, 255, 0.74); border: 1px solid rgba(168, 128, 48, 0.45); box-shadow: 0 12px 28px -16px rgba(80, 55, 10, 0.35); font-size: 12px; font-weight: 500; letter-spacing: 0.24em; text-transform: uppercase; color: #1D1B18; }}
  .dot {{ width: 8px; height: 8px; border-radius: 50%; background: #C9A45C; }}
  .right {{ position: absolute; right: 0; top: 0; width: 600px; height: 630px; overflow: hidden; }}
  .arc {{ position: absolute; inset: 0; z-index: 1; }}
  .hand {{ position: absolute; right: 8px; bottom: -16px; width: 505px; z-index: 3; filter: drop-shadow(0 18px 28px rgba(45, 35, 20, 0.10)); }}
  .coin {{ position: absolute; z-index: 2; object-fit: contain; filter: drop-shadow(0 18px 22px rgba(55, 38, 10, 0.24)) drop-shadow(0 2px 4px rgba(0, 0, 0, 0.14)); }}
  .c-main {{ width: 204px; height: 204px; left: 196px; top: 72px; z-index: 4; }}
  .c-l {{ width: 132px; height: 132px; left: 48px; top: 176px; opacity: 0.94; }}
  .c-r {{ width: 126px; height: 126px; left: 416px; top: 158px; opacity: 0.94; }}
  .glint {{ position: absolute; left: 364px; top: 82px; width: 72px; height: 72px; z-index: 5; background: radial-gradient(circle, rgba(255,252,235,1) 0%, rgba(235,195,105,0.65) 18%, rgba(235,195,105,0) 65%); }}
</style>
</head>
<body>
  <div class="frame"></div>
  <div class="left">
    <div class="eyebrow"><span class="deva">{eyebrow_deva}</span><span>{eyebrow_text}</span></div>
    <h1>{title_html}</h1>
    <p class="sub">{sub_text}</p>
    <div class="pill"><span class="dot"></span><span>{pill_text}</span></div>
  </div>
  <div class="right">
    <svg class="arc" viewBox="0 0 600 630">
      <circle cx="298" cy="176" r="134" fill="none" stroke="#B8913F" stroke-width="1.2" stroke-dasharray="2 7" opacity="0.45" />
    </svg>
    <img class="coin c-l" src="{c_main}" />
    <img class="coin c-main" src="{main_coin}" />
    <img class="coin c-r" src="{side_coins[1]}" />
    <div class="glint"></div>
    <img class="hand" src="data:image/png;base64,{hand_b64}" />
  </div>
</body>
</html>"""
    p_tmp = os.path.join(ROOT, "tools", f"_og_{out_name}.html")
    with open(p_tmp, "w") as f:
        f.write(html)
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page(viewport={"width": 1200, "height": 630}, device_scale_factor=1)
        pg.goto(f"http://localhost:5173/tools/_og_{out_name}.html", wait_until="networkidle")
        pg.wait_for_timeout(600)
        b_png = pg.screenshot()
        b.close()
    os.remove(p_tmp)
    out_p = os.path.join(PUB, out_name)
    Image.open(io.BytesIO(b_png)).convert("RGB").save(out_p, "JPEG", quality=88, optimize=True, progressive=True)
    print(f"{out_name}:", os.path.getsize(out_p) // 1024, "KB")

render_variant_og(
    "og-bet.jpg",
    "निर्णय",
    "Settle a Bet · 21 Centuries",
    "Let History<br/>Decide",
    "Enter two choices, flick a coin into a random century, and share the Royal Decree.",
    "Toss to decide · Share the decree",
    c17,
    [c16, c11],
)

render_variant_og(
    "og-mint.jpg",
    "टकसाल",
    "The Royal Mint · Toss of Time",
    "Strike Your<br/>Own Coin",
    "Emboss your name in Kushan gold, Sultanate silver, or Mysore copper — then toss it.",
    "Strike · Toss · Share",
    c04,
    [c01, c11],
)

# 3. Favicons & App Icons (using real golden Jahangir Leo Mohur / clean gold coin vector)
favicon_svg = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <defs>
    <radialGradient id="g" cx="35%" cy="30%" r="70%">
      <stop offset="0%" stop-color="#FFF4CE"/>
      <stop offset="32%" stop-color="#E4C276"/>
      <stop offset="74%" stop-color="#B8913F"/>
      <stop offset="100%" stop-color="#87631F"/>
    </radialGradient>
  </defs>
  <circle cx="32" cy="32" r="29" fill="url(#g)"/>
  <circle cx="32" cy="32" r="24" fill="none" stroke="#FFF1C2" stroke-width="1.3" stroke-dasharray="1.6 2.8" opacity="0.85"/>
  <circle cx="32" cy="32" r="19" fill="none" stroke="#6E4E12" stroke-width="0.9" opacity="0.5"/>
  <text x="32" y="39" text-anchor="middle" font-family="Georgia, serif" font-size="21" fill="#5D400B" opacity="0.85">₹</text>
</svg>
"""
with open(os.path.join(PUB, "favicon.svg"), "w") as f:
    f.write(favicon_svg)

# Render crisp PNG icons from our real golden coin (#17 Jahangir Gold Mohur) on warm museum parchment
coin_ico = Image.open(os.path.join(PUB, "thumbs", "17_obv.webp")).convert("RGBA")

def make_square_icon(size, pad_ratio=0.10, bg=(241, 238, 232, 255)):
    canvas = Image.new("RGBA", (size, size), bg)
    inner = int(size * (1 - 2 * pad_ratio))
    c_res = coin_ico.resize((inner, inner), Image.LANCZOS)
    off = (size - inner) // 2
    canvas.alpha_composite(c_res, (off, off))
    return canvas

make_square_icon(180, pad_ratio=0.11).convert("RGB").save(os.path.join(PUB, "apple-touch-icon.png"), optimize=True)
make_square_icon(192, pad_ratio=0.09).save(os.path.join(PUB, "icon-192.png"), optimize=True)
make_square_icon(512, pad_ratio=0.09).save(os.path.join(PUB, "icon-512.png"), optimize=True)
# Transparent-background favicons for browser tabs
c32 = make_square_icon(32, pad_ratio=0.04, bg=(0, 0, 0, 0))
c16 = make_square_icon(16, pad_ratio=0.04, bg=(0, 0, 0, 0))
c32.save(os.path.join(PUB, "favicon-32x32.png"), optimize=True)
c16.save(os.path.join(PUB, "favicon-16x16.png"), optimize=True)
make_square_icon(48, pad_ratio=0.04, bg=(0, 0, 0, 0)).save(
    os.path.join(PUB, "favicon.ico"), format="ICO", sizes=[(16, 16), (32, 32), (48, 48)]
)

# 4. Web App Manifest
manifest = {
    "name": "Toss of Time — Travel Back in Time",
    "short_name": "Toss of Time",
    "description": "Toss a coin to travel back in time through 21 centuries of Indian history, from the modern rupee to 1st-century Kushan gold.",
    "start_url": "./",
    "display": "standalone",
    "orientation": "portrait",
    "background_color": "#F1EEE8",
    "theme_color": "#F1EEE8",
    "icons": [
        {"src": "./icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any maskable"},
        {"src": "./icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any maskable"},
    ],
}
with open(os.path.join(PUB, "site.webmanifest"), "w") as f:
    json.dump(manifest, f, indent=2)

# 5. robots.txt & sitemap.xml
with open(os.path.join(PUB, "robots.txt"), "w") as f:
    f.write(f"User-agent: *\nAllow: /\n\nSitemap: {SITE}/sitemap.xml\n")

coins = json.load(open(os.path.join(ROOT, "src", "data", "coins.json")))
urls = [
    f"  <url><loc>{SITE}/</loc><priority>1.0</priority></url>",
    f"  <url><loc>{SITE}/bet/</loc><priority>0.9</priority></url>",
    f"  <url><loc>{SITE}/mint/</loc><priority>0.9</priority></url>",
]
for c in coins:
    urls.append(f"  <url><loc>{SITE}/?coin={c['id']}&amp;view=detail</loc><priority>0.8</priority></url>")
sitemap = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + "\n".join(urls) + "\n</urlset>\n"
with open(os.path.join(PUB, "sitemap.xml"), "w") as f:
    f.write(sitemap)

print("All SEO assets generated cleanly.")
