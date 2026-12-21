"""Generate high-fidelity PBR maps for crafted coin faces:
  - 09 reverse: Mihira Bhoja Adivaraha dramma (Nagari legend on matching struck silver)
  - 15 reverse: Deva Raya I gold pagoda (3-line Nagari legend on matching struck gold)
  - 20 obverse & reverse: 1950 Republic of India One Rupee (pure nickel)
  - 21 obverse & reverse: Modern Indian One Rupee (2019 grain series, ferritic stainless steel)

Uses headless Chromium to render crisp vector relief masks (with proper Devanagari
shaping & curved SVG textPaths), then converts them to bevelled 3D heightfields,
tangent-space normal maps, metallic albedo with micro-grain, and ORM maps.
"""
import base64, json, os, math
import cv2
import numpy as np
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SZ = 1024
N_OUTLINE = 256


def load_b64(path):
    with open(path, "rb") as f:
        return base64.b64encode(f.read()).decode("ascii")


def make_emblem_relief(crop_motto=True):
    """Prepare the State Emblem of India (Lion Capital) as a sculpted white-on-transparent relief PNG."""
    p = os.path.join(ROOT, "tools", "sources", "emblem_india.png")
    im = cv2.imread(p, cv2.IMREAD_UNCHANGED)
    alpha = im[:, :, 3].astype(np.float32) / 255.0
    if crop_motto:
        # Remove the bottom ~11% where the SVG places the motto text, so we place crisp coin typography cleanly
        alpha = alpha[:int(alpha.shape[0] * 0.89), :]

    # Pad with 24px transparent border so floodFill from (0,0) always reaches the entire exterior
    pad = 24
    alpha = cv2.copyMakeBorder(alpha, pad, pad, pad, pad, cv2.BORDER_CONSTANT, value=0.0)
    solid = (alpha > 0.25).astype(np.uint8)
    # Close tiny gaps along the lion contours to form a clean sculptural body mask
    closed = cv2.morphologyEx(solid, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (17, 17)))
    h, w = closed.shape
    ff = np.zeros((h + 2, w + 2), np.uint8)
    ext = (1 - closed).copy()
    cv2.floodFill(ext, ff, (0, 0), 0)
    body = (closed | ext).astype(np.float32)

    # Distance transform inside the silhouette gives true rounded bas-relief lion depth
    dt = cv2.distanceTransform((body > 0.5).astype(np.uint8), cv2.DIST_L2, 5)
    dt = np.clip(dt / max(np.percentile(dt[body > 0.5], 92), 1.0), 0, 1)
    vol = np.power(dt, 0.52) * 0.68 + body * 0.22
    # Engrave the fine line art on top of the rounded lion volume
    relief = np.clip(vol + alpha * 0.28 - (body * (1.0 - alpha)) * 0.14, 0, 1) * body

    ys, xs = np.where(body > 0.5)
    y0, y1 = max(0, ys.min() - 6), min(h, ys.max() + 6)
    x0, x1 = max(0, xs.min() - 6), min(w, xs.max() + 6)
    crop = relief[y0:y1, x0:x1]
    crop_a = body[y0:y1, x0:x1]
    out = np.zeros((crop.shape[0], crop.shape[1], 4), np.uint8)
    v = np.clip(crop * 255, 0, 255).astype(np.uint8)
    out[:, :, 0] = v
    out[:, :, 1] = v
    out[:, :, 2] = v
    out[:, :, 3] = np.clip(crop_a * 255, 0, 255).astype(np.uint8)
    _, buf = cv2.imencode(".png", out)
    return base64.b64encode(buf.tobytes()).decode("ascii")


def render_svgs(svg_map):
    """Render a dict of {name: svg_string} via Chromium at 1024x1024 and return {name: float32 array 0..1}."""
    deva_font = os.path.join(
        ROOT, "node_modules", "@fontsource", "tiro-devanagari-hindi", "files",
        "tiro-devanagari-hindi-devanagari-400-normal.woff2"
    )
    deva_b64 = load_b64(deva_font) if os.path.exists(deva_font) else ""
    font_css = f"""
    @font-face {{
      font-family: 'TiroDeva';
      src: url('data:font/woff2;base64,{deva_b64}') format('woff2');
      font-weight: 400;
    }}
    """ if deva_b64 else ""

    results = {}
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--no-sandbox"])
        pg = b.new_page(viewport={"width": SZ, "height": SZ}, device_scale_factor=1)
        for name, svg in svg_map.items():
            html = f"""<!doctype html><html><head><meta charset="utf-8"><style>
            {font_css}
            html,body{{margin:0;padding:0;width:{SZ}px;height:{SZ}px;background:#000;overflow:hidden;}}
            svg{{display:block;width:{SZ}px;height:{SZ}px;}}
            </style></head><body>{svg}</body></html>"""
            pg.set_content(html, wait_until="load")
            pg.evaluate("document.fonts.ready")
            pg.wait_for_timeout(100)
            png = pg.screenshot(type="png")
            arr = cv2.imdecode(np.frombuffer(png, np.uint8), cv2.IMREAD_GRAYSCALE).astype(np.float32) / 255.0
            results[name] = arr
        b.close()
    return results


def fbm_noise(h, w, seed=1, octaves=(4, 12, 32, 96)):
    rng = np.random.default_rng(seed)
    out = np.zeros((h, w), np.float32)
    amp = 0.5
    tot = 0.0
    for sz in octaves:
        n = rng.standard_normal((sz, sz)).astype(np.float32)
        up = cv2.resize(n, (w, h), interpolation=cv2.INTER_CUBIC)
        out += up * amp
        tot += amp
        amp *= 0.5
    return out / tot


def bevel_mask(mask, radius=8.0, soft=1.5):
    """Turn a crisp 0..1 design mask into a smooth bevelled metallic relief heightfield."""
    # Preserve existing graded heights (like emblem) while bevelling hard edges
    binary = (mask > 0.12).astype(np.uint8)
    dt = cv2.distanceTransform(binary, cv2.DIST_L2, 5)
    bev = np.clip(dt / radius, 0, 1)
    bev = np.sqrt(bev)  # rounded dome-like struck metal profile
    # Combine graded values with bevel
    h = np.maximum(mask * 0.65, mask * bev)
    h = cv2.GaussianBlur(h.astype(np.float32), (0, 0), soft)
    return np.clip(h, 0, 1)


def height_to_pbr(height, base_bgr, metal, *, modern=True, worn=0.0, seed=7, outline_mask=None):
    """Convert a 0..1 heightfield into (color_u8, normal_u8, orm_u8, rim_rgb)."""
    h, w = height.shape
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    cx, cy = w / 2.0, h / 2.0
    dx, dy = (xx - cx) / (w / 2.0), (yy - cy) / (h / 2.0)
    r = np.sqrt(dx * dx + dy * dy)
    ang = np.arctan2(dy, dx)

    # Radial mint luster (cartwheel sheen) for modern coins; hammered dimples for ancient
    micro = fbm_noise(h, w, seed=seed, octaves=(8, 24, 64, 192))
    fine_grain = fbm_noise(h, w, seed=seed + 101, octaves=(48, 128, 256))
    if modern:
        # subtle radial cartwheel micro-brushing
        rad_noise = fbm_noise(h, w, seed=seed + 13, octaves=(16, 48))
        cartwheel = np.cos(ang * 2.0 + 0.6) * 0.015 + np.sin(ang * 4.0) * 0.008
        field_tex = micro * 0.014 + fine_grain * 0.012 + cartwheel + rad_noise * 0.008
        h_total = height + fine_grain * 0.012 + micro * 0.015
    else:
        hammer = fbm_noise(h, w, seed=seed + 29, octaves=(6, 16, 40, 110))
        field_tex = hammer * 0.055 + fine_grain * 0.03
        h_total = height + hammer * 0.14 + fine_grain * 0.05

    # Rim rounding at outer edge
    if outline_mask is not None:
        dist = cv2.distanceTransform((outline_mask > 0.5).astype(np.uint8), cv2.DIST_L2, 5) / (w / 2.0)
        rim_fall = np.clip(dist / 0.028, 0, 1)
    else:
        rim_fall = np.clip((1.0 - r) / 0.025, 0, 1)
    h_total = (h_total + (rim_fall - 1.0) * 0.85).astype(np.float32)

    # Normal map (OpenGL +Y up)
    strength = (5.2 if modern else 4.8) * (w / 1024.0)
    gx = cv2.Sobel(h_total, cv2.CV_32F, 1, 0, ksize=3) / 8.0 * strength
    gy = cv2.Sobel(h_total, cv2.CV_32F, 0, 1, ksize=3) / 8.0 * strength
    nx, ny, nz = -gx, gy, np.ones_like(gx)
    ln = np.sqrt(nx * nx + ny * ny + nz * nz)
    nrm = np.stack([nz / ln, ny / ln, nx / ln], axis=2) * 0.5 + 0.5

    # Ambient occlusion around the base of raised elements
    blur_h = cv2.GaussianBlur(height, (0, 0), 8.0)
    crevice = np.clip(blur_h - height, 0, 1)  # darkens right next to raised walls
    ao = np.clip(1.0 - crevice * (0.75 if modern else 0.95) - (1.0 - rim_fall) * 0.25, 0.35, 1.0)

    # Albedo: metallic base + crest polish + crevice patina
    albedo = np.ones((h, w, 3), np.float32) * np.array(base_bgr, np.float32)[None, None, :]
    crest_lift = height * (0.14 if modern else 0.34)
    field_drop = (1.0 - height) * (0.04 if modern else 0.18)
    patina = crevice * (0.22 if modern else 0.38)
    albedo = albedo * (1.0 + field_tex[..., None] + crest_lift[..., None] - field_drop[..., None] - patina[..., None])
    if worn > 0:
        tarn = np.clip(-micro, 0, 1) * worn
        albedo = albedo * (1.0 - tarn[..., None] * 0.35)
    albedo = np.clip(albedo, 0.04, 0.96)

    # Roughness & metalness
    base_r, metalness = {
        "gold": (0.30, 1.0),
        "silver": (0.35, 1.0),
        "nickel": (0.27, 1.0),
        "steel": (0.24, 1.0),
    }[metal]
    # Modern coin: satin-frost raised motif slightly brighter/micro-frosted, polished mirror-satin field
    if modern:
        rough = np.clip(base_r + height * 0.08 + crevice * 0.18 + fine_grain * 0.035, 0.16, 0.65)
    else:
        rough = np.clip(base_r - height * 0.07 + crevice * 0.22 + (1.0 - rim_fall) * 0.1 + micro * 0.06, 0.18, 0.82)
    met = np.full((h, w), metalness, np.float32) - crevice * 0.06
    orm = np.stack([met, rough, ao], axis=2)  # BGR -> RGB = (ao, rough, metal)

    rim_col = albedo[(r > 0.88) & (r < 0.97)].mean(axis=0)[::-1]  # RGB
    return (
        (albedo * 255).astype(np.uint8),
        (nrm * 255).astype(np.uint8),
        (np.clip(orm, 0, 1) * 255).astype(np.uint8),
        [round(float(x), 4) for x in rim_col],
    )


def svg_20_obv(emblem_b64):
    # 1950 Republic of India One Rupee Obverse: Lion Capital + GOVERNMENT OF INDIA + beaded rim
    dots = []
    for i in range(110):
        a = (i / 110.0) * 2 * math.pi
        x = 512 + 448 * math.cos(a)
        y = 512 + 448 * math.sin(a)
        dots.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="5.5" fill="#fff"/>')
    return f"""<svg viewBox="0 0 1024 1024" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <path id="topArc" d="M 152,512 A 360,360 0 1,1 872,512" />
        <path id="botArc" d="M 862,535 A 352,352 0 0,1 162,535" />
      </defs>
      <!-- raised outer rim -->
      <circle cx="512" cy="512" r="486" fill="none" stroke="#fff" stroke-width="34"/>
      {''.join(dots)}
      <!-- Lion Capital of Ashoka -->
      <image href="data:image/png;base64,{emblem_b64}" x="322" y="218" width="380" height="585" preserveAspectRatio="xMidYMid meet"/>
      <!-- GOVERNMENT OF INDIA -->
      <text fill="#fff" font-family="FreeSerif, Georgia, serif" font-weight="700" font-size="60" letter-spacing="10">
        <textPath href="#topArc" startOffset="50%" text-anchor="middle">GOVERNMENT OF INDIA</textPath>
      </text>
      <!-- small ornamental diamond at bottom -->
      <polygon points="512,840 524,854 512,868 500,854" fill="#fff"/>
    </svg>"""


def corn_ear_svg(mirror=False):
    # Detailed curved ear of corn/grain flanking the numeral 1 on the 1950 rupee
    t = 'transform="translate(1024,0) scale(-1,1)"' if mirror else ""
    grains = []
    # Curve from (435, 765) sweeping out to (215, 505) and curling up to (365, 255)
    pts = [
        (378, 725, -42), (340, 682, -48), (305, 634, -55), (278, 582, -62),
        (260, 526, -72), (255, 468, -82), (264, 410, -70), (284, 355, -52),
        (314, 305, -36), (350, 265, -22),
    ]
    for x, y, ang in pts:
        grains.append(
            f'<g transform="translate({x},{y}) rotate({ang})">'
            f'<ellipse cx="-14" cy="-6" rx="19" ry="9" transform="rotate(-24)" fill="#fff"/>'
            f'<ellipse cx="14" cy="-6" rx="19" ry="9" transform="rotate(24)" fill="#fff"/>'
            f'</g>'
        )
    # Whiskers/awns at top
    return f"""<g {t}>
      <path d="M 455,780 Q 330,720 262,560 Q 235,440 315,300 Q 345,258 380,235" fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round"/>
      <path d="M 380,235 Q 405,212 432,205" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"/>
      <path d="M 358,255 Q 375,218 400,198" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/>
      <path d="M 335,280 Q 342,235 362,208" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/>
      {''.join(grains)}
    </g>"""


def svg_20_rev():
    # 1950 Republic One Rupee Reverse: numeral 1 between two ears of corn, एक रुपया above, RUPEE 1950 below
    dots = []
    for i in range(110):
        a = (i / 110.0) * 2 * math.pi
        x = 512 + 448 * math.cos(a)
        y = 512 + 448 * math.sin(a)
        dots.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="5.5" fill="#fff"/>')
    return f"""<svg viewBox="0 0 1024 1024" xmlns="http://www.w3.org/2000/svg">
      <circle cx="512" cy="512" r="486" fill="none" stroke="#fff" stroke-width="34"/>
      {''.join(dots)}
      {corn_ear_svg(False)}
      {corn_ear_svg(True)}
      <!-- tie knot at bottom of wreath -->
      <circle cx="512" cy="792" r="14" fill="#fff"/>
      <!-- एक रुपया above -->
      <text x="512" y="330" text-anchor="middle" fill="#fff" font-family="TiroDeva, FreeSerif, serif" font-size="68" font-weight="600">एक रुपया</text>
      <!-- bold numeral 1 -->
      <text x="512" y="592" text-anchor="middle" fill="#fff" font-family="FreeSerif, Georgia, serif" font-size="275" font-weight="700">1</text>
      <!-- RUPEE and 1950 below -->
      <text x="512" y="675" text-anchor="middle" fill="#fff" font-family="FreeSerif, Georgia, serif" font-size="60" font-weight="700" letter-spacing="10">RUPEE</text>
      <text x="512" y="748" text-anchor="middle" fill="#fff" font-family="FreeSerif, Georgia, serif" font-size="54" font-weight="700" letter-spacing="7">1950</text>
    </svg>"""


def svg_21_obv(emblem_b64):
    # Modern ₹1 (2019 grain series) Obverse: Lion Capital, सत्यमेव जयते below, भारत left, INDIA right
    return f"""<svg viewBox="0 0 1024 1024" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <path id="leftArc" d="M 155,700 A 405,405 0 0,1 155,324" />
        <path id="rightArc" d="M 869,324 A 405,405 0 0,1 869,700" />
      </defs>
      <!-- modern smooth raised rim -->
      <circle cx="512" cy="512" r="486" fill="none" stroke="#fff" stroke-width="32"/>
      <!-- Lion Capital of Ashoka -->
      <image href="data:image/png;base64,{emblem_b64}" x="327" y="190" width="370" height="570" preserveAspectRatio="xMidYMid meet"/>
      <!-- सत्यमेव जयते -->
      <text x="512" y="810" text-anchor="middle" fill="#fff" font-family="TiroDeva, FreeSerif, serif" font-size="50" font-weight="500">सत्यमेव जयते</text>
      <!-- भारत (left) and INDIA (right) -->
      <text fill="#fff" font-family="TiroDeva, FreeSerif, serif" font-size="88" font-weight="600">
        <textPath href="#leftArc" startOffset="50%" text-anchor="middle">भारत</textPath>
      </text>
      <text fill="#fff" font-family="FreeSans, Arial, sans-serif" font-size="76" font-weight="700" letter-spacing="10">
        <textPath href="#rightArc" startOffset="50%" text-anchor="middle">INDIA</textPath>
      </text>
    </svg>"""


def svg_21_rev():
    # Modern ₹1 (2019 grain series) Reverse: stylized pair of grain stalks on left, ₹ above large 1, ONE RUPEE, 2019
    grains = []
    # Two graceful stylized grain stalks curving up the left side (the 2019 NID grain motif)
    stalk1 = [(265, 760, -18), (242, 680, -12), (228, 595, -5), (228, 508, 4), (244, 422, 14), (274, 342, 24), (318, 272, 34)]
    for x, y, a in stalk1:
        grains.append(
            f'<g transform="translate({x},{y}) rotate({a})">'
            f'<ellipse cx="-20" cy="-10" rx="28" ry="11" transform="rotate(-38)" fill="#fff"/>'
            f'<ellipse cx="20" cy="-10" rx="28" ry="11" transform="rotate(38)" fill="#fff"/>'
            f'</g>'
        )
    stalk2 = [(322, 745, -14), (304, 670, -8), (296, 595, 0), (302, 520, 10), (320, 448, 20)]
    for x, y, a in stalk2:
        grains.append(
            f'<g transform="translate({x},{y}) rotate({a})">'
            f'<ellipse cx="-16" cy="-8" rx="22" ry="9" transform="rotate(-36)" fill="#fff"/>'
            f'<ellipse cx="16" cy="-8" rx="22" ry="9" transform="rotate(36)" fill="#fff"/>'
            f'</g>'
        )
    return f"""<svg viewBox="0 0 1024 1024" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <path id="topHindi" d="M 380,158 A 395,395 0 0,1 855,345" />
        <path id="botEng" d="M 390,875 A 405,405 0 0,0 875,670" />
      </defs>
      <circle cx="512" cy="512" r="486" fill="none" stroke="#fff" stroke-width="32"/>
      <!-- Stylized grain stalks on left -->
      <path d="M 285,820 Q 210,560 250,390 Q 280,295 342,235" fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round"/>
      <path d="M 332,795 Q 290,610 326,425" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round"/>
      {''.join(grains)}
      <!-- एक रुपया upper-right arc -->
      <text fill="#fff" font-family="TiroDeva, FreeSerif, serif" font-size="60" font-weight="500">
        <textPath href="#topHindi" startOffset="48%" text-anchor="middle">एक रुपया</textPath>
      </text>
      <!-- ₹ symbol -->
      <text x="585" y="370" text-anchor="middle" fill="#fff" font-family="FreeSans, Arial, sans-serif" font-size="118" font-weight="700">₹</text>
      <!-- Large modern numeral 1 -->
      <text x="585" y="655" text-anchor="middle" fill="#fff" font-family="FreeSans, Arial, sans-serif" font-size="310" font-weight="700">1</text>
      <!-- Year 2019 at left-bottom -->
      <text x="585" y="758" text-anchor="middle" fill="#fff" font-family="FreeSans, Arial, sans-serif" font-size="56" font-weight="600" letter-spacing="6">2019</text>
      <!-- ONE RUPEE along lower-right arc -->
      <text fill="#fff" font-family="FreeSans, Arial, sans-serif" font-size="52" font-weight="700" letter-spacing="8">
        <textPath href="#botEng" startOffset="50%" text-anchor="middle">ONE RUPEE</textPath>
      </text>
      <!-- Mumbai diamond mint mark -->
      <polygon points="585,786 595,798 585,810 575,798" fill="#fff"/>
    </svg>"""


def svg_09_rev():
    # Adivaraha dramma reverse: 2-line Nagari legend श्रीमदादि / वराह above degenerate fire altar + dots
    return """<svg viewBox="0 0 1024 1024" xmlns="http://www.w3.org/2000/svg">
      <!-- slightly worn uneven Nagari strokes -->
      <text x="512" y="375" text-anchor="middle" fill="#fff" font-family="TiroDeva, FreeSerif, serif" font-size="132" font-weight="700" letter-spacing="6">श्रीमदादि</text>
      <text x="512" y="545" text-anchor="middle" fill="#fff" font-family="TiroDeva, FreeSerif, serif" font-size="136" font-weight="700" letter-spacing="10">वराह</text>
      <!-- stylized degenerate Sasanian fire altar with flanking pellets below -->
      <rect x="430" y="625" width="164" height="24" rx="10" fill="#fff"/>
      <rect x="486" y="648" width="52" height="90" rx="14" fill="#fff"/>
      <rect x="415" y="732" width="194" height="28" rx="12" fill="#fff"/>
      <circle cx="348" cy="690" r="22" fill="#fff"/>
      <circle cx="676" cy="690" r="22" fill="#fff"/>
      <circle cx="378" cy="752" r="14" fill="#fff"/>
      <circle cx="646" cy="752" r="14" fill="#fff"/>
    </svg>"""


def svg_15_rev():
    # Deva Raya I gold pagoda reverse: 3-line Nagari legend श्री प्र / ताप दे / वराय with horizontal rules
    return """<svg viewBox="0 0 1024 1024" xmlns="http://www.w3.org/2000/svg">
      <text x="512" y="340" text-anchor="middle" fill="#fff" font-family="TiroDeva, FreeSerif, serif" font-size="140" font-weight="700" letter-spacing="14">श्री प्र</text>
      <rect x="235" y="392" width="554" height="18" rx="9" fill="#fff"/>
      <text x="512" y="555" text-anchor="middle" fill="#fff" font-family="TiroDeva, FreeSerif, serif" font-size="140" font-weight="700" letter-spacing="12">ताप दे</text>
      <rect x="235" y="604" width="554" height="18" rx="9" fill="#fff"/>
      <text x="512" y="768" text-anchor="middle" fill="#fff" font-family="TiroDeva, FreeSerif, serif" font-size="140" font-weight="700" letter-spacing="14">वराय</text>
    </svg>"""


def write_maps(cid, side, col, nrm, orm):
    out = os.path.join(ROOT, "public", "coins", cid)
    os.makedirs(out, exist_ok=True)
    cv2.imwrite(os.path.join(out, f"{side}_color.webp"), col, [cv2.IMWRITE_WEBP_QUALITY, 92])
    cv2.imwrite(os.path.join(out, f"{side}_normal.webp"), nrm, [cv2.IMWRITE_WEBP_QUALITY, 96])
    cv2.imwrite(os.path.join(out, f"{side}_orm.webp"), orm, [cv2.IMWRITE_WEBP_QUALITY, 92])


def outline_to_mask(outline, size=1024):
    pts = []
    cx, cy, R = size / 2.0, size / 2.0, size / 2.0
    for i, r in enumerate(outline):
        th = (i / len(outline)) * 2 * math.pi
        pts.append([cx + math.cos(th) * r * R, cy - math.sin(th) * r * R])
    m = np.zeros((size, size), np.uint8)
    cv2.fillPoly(m, [np.array(pts, np.int32)], 1)
    return m.astype(np.float32)


def main():
    emblem_b64 = make_emblem_relief()
    svgs = {
        "09_rev": svg_09_rev(),
        "15_rev": svg_15_rev(),
        "20_obv": svg_20_obv(emblem_b64),
        "20_rev": svg_20_rev(),
        "21_obv": svg_21_obv(emblem_b64),
        "21_rev": svg_21_rev(),
    }
    masks = render_svgs(svgs)

    # 1. Coin 09 reverse (match existing 09 obverse silver color & outline)
    s09_path = os.path.join(ROOT, "public", "coins", "09", "shape.json")
    s09 = json.load(open(s09_path))
    obv09 = cv2.imread(os.path.join(ROOT, "public", "coins", "09", "obv_color.webp")).astype(np.float32) / 255.0
    m09 = outline_to_mask(s09["obv"]["outline"], SZ)
    base09 = obv09[m09 > 0.5].mean(axis=0)  # BGR
    h09 = bevel_mask(masks["09_rev"], radius=16.0, soft=4.0)
    col, nrm, orm, rim = height_to_pbr(h09, base09, "silver", modern=False, worn=0.35, seed=9, outline_mask=m09)
    write_maps("09", "rev", col, nrm, orm)
    s09["rev"] = {"outline": s09["obv"]["outline"], "rim": rim}
    json.dump(s09, open(s09_path, "w"))
    print("crafted 09 rev")

    # 2. Coin 15 reverse (match existing 15 obverse rich gold color & outline)
    s15_path = os.path.join(ROOT, "public", "coins", "15", "shape.json")
    s15 = json.load(open(s15_path))
    obv15 = cv2.imread(os.path.join(ROOT, "public", "coins", "15", "obv_color.webp")).astype(np.float32) / 255.0
    m15 = outline_to_mask(s15["obv"]["outline"], SZ)
    base15 = obv15[m15 > 0.5].mean(axis=0)  # BGR
    h15 = bevel_mask(masks["15_rev"], radius=18.0, soft=4.5)
    col, nrm, orm, rim = height_to_pbr(h15, base15, "gold", modern=False, worn=0.2, seed=15, outline_mask=m15)
    write_maps("15", "rev", col, nrm, orm)
    s15["rev"] = {"outline": s15["obv"]["outline"], "rim": rim}
    json.dump(s15, open(s15_path, "w"))
    print("crafted 15 rev")

    # 3. Coin 20: 1950 First Republic One Rupee (pure nickel: warm-cool luminous silver-nickel)
    circ = [1.0] * N_OUTLINE
    meta20 = {"id": "20", "metal": "nickel", "size": SZ}
    nickel_bgr = [0.76, 0.78, 0.79]  # subtle warm nickel tint
    for side in ("obv", "rev"):
        h20 = bevel_mask(masks[f"20_{side}"], radius=9.0, soft=1.6)
        col, nrm, orm, rim = height_to_pbr(h20, nickel_bgr, "nickel", modern=True, worn=0.06, seed=20 + (0 if side == "obv" else 1))
        write_maps("20", side, col, nrm, orm)
        meta20[side] = {"outline": circ, "rim": rim}
    json.dump(meta20, open(os.path.join(ROOT, "public", "coins", "20", "shape.json"), "w"))
    print("crafted 20 obv+rev")

    # 4. Coin 21: Modern ₹1 (2019 grain series, ferritic stainless steel: bright crisp cool steel)
    meta21 = {"id": "21", "metal": "steel", "size": SZ}
    steel_bgr = [0.83, 0.82, 0.81]  # crisp cool stainless steel
    for side in ("obv", "rev"):
        h21 = bevel_mask(masks[f"21_{side}"], radius=8.5, soft=1.4)
        col, nrm, orm, rim = height_to_pbr(h21, steel_bgr, "steel", modern=True, worn=0.02, seed=21 + (0 if side == "obv" else 1))
        write_maps("21", side, col, nrm, orm)
        meta21[side] = {"outline": circ, "rim": rim}
    json.dump(meta21, open(os.path.join(ROOT, "public", "coins", "21", "shape.json"), "w"))
    print("crafted 21 obv+rev")


if __name__ == "__main__":
    main()
