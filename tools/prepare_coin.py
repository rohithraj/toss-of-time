"""Turn museum photographs of a coin into PBR texture sets for the 3D coin.

Usage:
  python3 tools/prepare_coin.py ID --pair SRC            # one image, both faces side by side
  python3 tools/prepare_coin.py ID --obv SRC --rev SRC   # two separate images
Options: --metal gold|silver|copper|billon|brass|nickel|steel  --size 1024|2048
         --swap (reverse the left/right order in --pair)  --rot-obv DEG --rot-rev DEG

Outputs public/coins/ID/{obv,rev}_{color,normal,orm}.webp and shape.json.
  color  : de-lit albedo, background replaced by an edge-extended fill
  normal : tangent-space normal map (OpenGL convention, +Y up)
  orm    : R = ambient occlusion, G = roughness, B = metalness (three.js packing)
  shape  : polar outline r(theta) of each face (normalised, 0..1) + metadata
"""
import argparse, json, os
import cv2
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
N_OUTLINE = 256
METAL = {  # base roughness, metalness
    "gold": (0.30, 1.0), "silver": (0.34, 1.0), "copper": (0.46, 0.85), "billon": (0.40, 0.95),
    "brass": (0.40, 0.95), "nickel": (0.30, 1.0), "steel": (0.28, 1.0), "bronze": (0.46, 0.85),
    "lead": (0.60, 0.6),
}


def segment(img):
    """Return a list of coin masks (largest first) for an image on a fairly plain background."""
    h, w = img.shape[:2]
    lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB).astype(np.float32)
    b = max(4, int(0.03 * min(h, w)))
    border = np.concatenate([lab[:b].reshape(-1, 3), lab[-b:].reshape(-1, 3),
                             lab[:, :b].reshape(-1, 3), lab[:, -b:].reshape(-1, 3)])
    bg = np.median(border, axis=0)
    dist = np.linalg.norm(lab - bg, axis=2)
    spread = np.percentile(np.linalg.norm(border - bg, axis=1), 97)
    d8 = np.clip(dist / max(dist.max(), 1) * 255, 0, 255).astype(np.uint8)
    otsu, _ = cv2.threshold(d8, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    thr = max(otsu, spread / max(dist.max(), 1) * 255 * 1.15)
    fg = (d8 > thr).astype(np.uint8)
    k = max(3, int(min(h, w) * 0.006)) | 1
    fg = cv2.morphologyEx(fg, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k * 3, k * 3)))
    fg = cv2.morphologyEx(fg, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))

    n, lbl, stats, _ = cv2.connectedComponentsWithStats(fg)
    comps = sorted(range(1, n), key=lambda i: -stats[i, cv2.CC_STAT_AREA])
    masks = []
    for i in comps[:2]:
        if stats[i, cv2.CC_STAT_AREA] < 0.04 * h * w:
            continue
        m = (lbl == i).astype(np.uint8)
        m = fill_holes(m)
        # GrabCut refinement around the rough mask
        x, y, ww, hh = cv2.boundingRect(m)
        pad = int(0.06 * max(ww, hh))
        x0, y0, x1, y1 = max(0, x - pad), max(0, y - pad), min(w, x + ww + pad), min(h, y + hh + pad)
        sub = img[y0:y1, x0:x1]
        gm = np.full(sub.shape[:2], cv2.GC_PR_BGD, np.uint8)
        ms = m[y0:y1, x0:x1]
        er = cv2.erode(ms, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k * 4, k * 4)))
        di = cv2.dilate(ms, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k * 2, k * 2)))
        gm[ms > 0] = cv2.GC_PR_FGD
        gm[er > 0] = cv2.GC_FGD
        gm[di == 0] = cv2.GC_BGD
        try:
            cv2.grabCut(sub, gm, None, np.zeros((1, 65), np.float64), np.zeros((1, 65), np.float64), 4,
                        cv2.GC_INIT_WITH_MASK)
            ref = np.isin(gm, [cv2.GC_FGD, cv2.GC_PR_FGD]).astype(np.uint8)
        except cv2.error:
            ref = ms
        full = np.zeros((h, w), np.uint8)
        full[y0:y1, x0:x1] = ref
        n2, l2, s2, _ = cv2.connectedComponentsWithStats(full)
        if n2 > 1:
            j = 1 + int(np.argmax(s2[1:, cv2.CC_STAT_AREA]))
            full = (l2 == j).astype(np.uint8)
        full = fill_holes(full)
        # smooth the contour
        sm = cv2.GaussianBlur(full.astype(np.float32), (0, 0), k * 0.8)
        masks.append((sm > 0.5).astype(np.uint8))
    return masks


def circle_mask(img):
    """Fallback: fit the dominant circle (for round coins on busy/tight backgrounds)."""
    h, w = img.shape[:2]
    g = cv2.medianBlur(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY), 7)
    mn = int(min(h, w) * 0.30)
    mx = int(min(h, w) * 0.52)
    cs = cv2.HoughCircles(g, cv2.HOUGH_GRADIENT, dp=1.2, minDist=min(h, w), param1=90, param2=40,
                          minRadius=mn, maxRadius=mx)
    if cs is None:
        cx, cy, r = w / 2, h / 2, min(h, w) * 0.46
    else:
        cx, cy, r = max(cs[0], key=lambda c: c[2])
    m = np.zeros((h, w), np.uint8)
    cv2.circle(m, (int(cx), int(cy)), int(r * 0.985), 1, -1)
    return m


def fill_holes(m):
    h, w = m.shape
    ff = np.zeros((h + 2, w + 2), np.uint8)
    inv = (1 - m).astype(np.uint8)
    cv2.floodFill(inv, ff, (0, 0), 0)
    return (m | inv).astype(np.uint8)


def polar_outline(mask, cx, cy):
    h, w = mask.shape
    rmax_search = np.hypot(h, w)
    rs = []
    for t in np.linspace(0, 2 * np.pi, N_OUTLINE, endpoint=False):
        dx, dy = np.cos(t), -np.sin(t)  # theta counter-clockwise with y up
        lo, r = 0.0, 0.0
        step = 1.0
        while r < rmax_search:
            x, y = int(round(cx + dx * r)), int(round(cy + dy * r))
            if x < 0 or y < 0 or x >= w or y >= h or not mask[y, x]:
                break
            lo = r
            r += step
        rs.append(lo)
    rs = np.array(rs)
    # circular smoothing
    k = np.exp(-0.5 * (np.arange(-6, 7) / 2.0) ** 2)
    k /= k.sum()
    rs = np.convolve(np.concatenate([rs[-6:], rs, rs[:6]]), k, mode="same")[6:-6]
    return rs


def norm_blur(x, m, sigma):
    a = cv2.GaussianBlur(x * m, (0, 0), sigma)
    b = cv2.GaussianBlur(m, (0, 0), sigma)
    return a / np.maximum(b, 1e-4)


def edge_fill(img, m):
    """Replace pixels outside the mask with a smooth extension of the coin's colour."""
    out = img.copy()
    m3 = m[..., None]
    filled = img * m3
    acc_w = m.copy()
    result = np.zeros_like(img)
    have = np.zeros_like(m)
    for s in [2, 4, 8, 16, 32, 64, 128]:
        a = cv2.GaussianBlur(filled, (0, 0), s)
        b = cv2.GaussianBlur(acc_w, (0, 0), s)
        val = a / np.maximum(b[..., None], 1e-5)
        take = (b > 0.02) & (have == 0)
        result[take] = val[take]
        have[take] = 1
    result[have == 0] = img[m > 0].mean(axis=0)
    out = img * m3 + result * (1 - m3)
    return out


def face_maps(img, mask, size, metal, rot=0.0, boost=1.0):
    m_u8 = mask
    M = cv2.moments(m_u8, binaryImage=True)
    cx, cy = M["m10"] / M["m00"], M["m01"] / M["m00"]
    rs = polar_outline(m_u8, cx, cy)
    rmax = rs.max()
    # crop a square of half-size rmax around the centroid
    half = rmax * 1.0
    src = np.float32([[cx - half, cy - half], [cx + half, cy - half], [cx - half, cy + half]])
    dst = np.float32([[0, 0], [size, 0], [0, size]])
    A = cv2.getAffineTransform(src, dst)
    if rot:
        R = cv2.getRotationMatrix2D((size / 2, size / 2), rot, 1.0)
        A = np.vstack([R, [0, 0, 1]]) @ np.vstack([A, [0, 0, 1]])
        A = A[:2]
    col = cv2.warpAffine(img, A, (size, size), flags=cv2.INTER_LANCZOS4, borderMode=cv2.BORDER_REPLICATE)
    msk = cv2.warpAffine(m_u8.astype(np.float32), A, (size, size), flags=cv2.INTER_LINEAR)
    msk = (msk > 0.5).astype(np.float32)
    if rot:
        Mm = cv2.moments(msk.astype(np.uint8), binaryImage=True)
        rs = polar_outline(msk.astype(np.uint8), Mm["m10"] / Mm["m00"], Mm["m01"] / Mm["m00"])
        rs = rs / (size / 2)
    else:
        rs = rs / rmax
    er = cv2.erode(msk, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))

    f = col.astype(np.float32) / 255.0
    lab = cv2.cvtColor(f, cv2.COLOR_BGR2LAB)
    L = lab[..., 0] / 100.0

    # --- de-light: remove broad baked-in lighting gradients
    low = norm_blur(L, er, size * 0.10)
    mean_low = (low * er).sum() / er.sum()
    lab[..., 0] = np.clip((L - (low - mean_low) * 0.7) * 100.0, 0, 100)
    # soften clipped specular highlights
    hi = np.clip((lab[..., 0] - 88) / 12, 0, 1)
    lab[..., 0] -= hi * 8
    albedo = cv2.cvtColor(lab, cv2.COLOR_LAB2BGR)
    albedo = np.clip(albedo, 0, 1)
    albedo = edge_fill(albedo, er)

    # --- height from shading (band-passed luminance)
    Ls = cv2.GaussianBlur(L, (0, 0), max(0.6, size / 2048))
    fine = Ls - norm_blur(Ls, er, size * 0.012)
    mid = Ls - norm_blur(Ls, er, size * 0.045)
    h = 0.55 * fine + 0.45 * mid
    h *= er
    lo_, hi_ = np.percentile(h[er > 0], [1, 99])
    h = np.clip((h - lo_) / max(hi_ - lo_, 1e-6) * 2 - 1, -1, 1) * er
    # rim fall-off so the very edge rounds down
    dist = cv2.distanceTransform((er > 0).astype(np.uint8), cv2.DIST_L2, 5) / (size / 2)
    rim = np.clip(dist / 0.025, 0, 1)
    height = (h * 0.85 + (rim - 1) * 1.6).astype(np.float32)

    strength = 2.6 * boost * size / 1024
    gx = cv2.Sobel(height, cv2.CV_32F, 1, 0, ksize=3) / 8.0 * strength
    gy = cv2.Sobel(height, cv2.CV_32F, 0, 1, ksize=3) / 8.0 * strength
    nx, ny, nz = -gx, gy, np.ones_like(gx)  # image rows go down; +Y (green) is up
    ln = np.sqrt(nx * nx + ny * ny + nz * nz)
    nrm = np.stack([nz / ln, ny / ln, nx / ln], axis=2)  # BGR order for cv2 -> RGB = (x, y, z)
    nrm = (nrm * 0.5 + 0.5)

    # --- ORM: occlusion in recesses, rougher recesses / polished high points
    base_r, metalness = METAL.get(metal, (0.38, 1.0))
    band = mid / max(np.percentile(np.abs(mid[er > 0]), 98), 1e-6)
    ao = np.clip(1.0 + np.minimum(band, 0) * 0.45, 0.45, 1.0)
    rough = np.clip(base_r + (-band) * 0.10 + (1 - rim) * 0.1, 0.12, 0.85)
    # tarnish: darker albedo -> rougher, a touch less metallic
    lum = cv2.cvtColor(albedo.astype(np.float32), cv2.COLOR_BGR2GRAY)
    rough = np.clip(rough + (0.35 - lum) * 0.25, 0.12, 0.9)
    met = np.full_like(ao, metalness) - np.clip(0.3 - lum, 0, 0.3) * (1.0 - metalness) * 2
    orm = np.stack([met, rough, ao], axis=2)  # BGR -> RGB = (ao, rough, metal)
    orm = edge_fill(orm.astype(np.float32), er)

    rim_col = albedo[(er > 0) & (dist < 0.06)].mean(axis=0)[::-1]  # RGB
    return {
        "color": (albedo * 255).astype(np.uint8),
        "normal": (nrm * 255).astype(np.uint8),
        "orm": (np.clip(orm, 0, 1) * 255).astype(np.uint8),
        "outline": rs, "rim": rim_col, "mask": (er * 255).astype(np.uint8),
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("id")
    ap.add_argument("--pair")
    ap.add_argument("--obv")
    ap.add_argument("--rev")
    ap.add_argument("--metal", default="silver")
    ap.add_argument("--size", type=int, default=1024)
    ap.add_argument("--swap", action="store_true")
    ap.add_argument("--rot-obv", type=float, default=0)
    ap.add_argument("--rot-rev", type=float, default=0)
    ap.add_argument("--debug", action="store_true")
    ap.add_argument("--split", action="store_true", help="split --pair image into halves")
    ap.add_argument("--circle", action="store_true", help="force circular masks")
    ap.add_argument("--boost", type=float, default=1.0, help="relief normal strength multiplier")
    a = ap.parse_args()

    faces = {}
    if a.pair and a.split:
        img = cv2.imread(a.pair)
        h, w = img.shape[:2]
        halves = [(0, w // 2), (w // 2, w)]
        if a.swap:
            halves = halves[::-1]
        for k, (x0, x1) in zip(("obv", "rev"), halves):
            m = np.zeros((h, w), np.uint8)
            sub = img[:, x0:x1]
            sm = segment(sub)
            if sm and not a.circle and sm[0].sum() > 0.25 * sub.shape[0] * sub.shape[1]:
                m[:, x0:x1] = sm[0]
            else:
                m[:, x0:x1] = circle_mask(sub)
            faces[k] = (img, m)
    elif a.pair:
        img = cv2.imread(a.pair)
        masks = segment(img)
        assert len(masks) >= 2, f"expected two coins in {a.pair}, found {len(masks)}"
        xs = [cv2.moments(m, True)["m10"] / cv2.moments(m, True)["m00"] for m in masks[:2]]
        order = np.argsort(xs)
        if a.swap:
            order = order[::-1]
        faces["obv"] = (img, masks[order[0]])
        faces["rev"] = (img, masks[order[1]])
    else:
        for k, p in (("obv", a.obv), ("rev", a.rev)):
            if not p:
                continue
            img = cv2.imread(p)
            if a.circle:
                m = circle_mask(img)
            else:
                masks = segment(img)
                assert masks, f"no coin found in {p}"
                m = masks[0]
            faces[k] = (img, m)

    out = os.path.join(ROOT, "public", "coins", a.id)
    os.makedirs(out, exist_ok=True)
    meta = {"id": a.id, "metal": a.metal, "size": a.size}
    for k, (img, m) in faces.items():
        r = face_maps(img, m, a.size, a.metal, a.rot_obv if k == "obv" else a.rot_rev, a.boost)
        q = [cv2.IMWRITE_WEBP_QUALITY, 92]
        cv2.imwrite(os.path.join(out, f"{k}_color.webp"), r["color"], q)
        cv2.imwrite(os.path.join(out, f"{k}_normal.webp"), r["normal"], [cv2.IMWRITE_WEBP_QUALITY, 96])
        cv2.imwrite(os.path.join(out, f"{k}_orm.webp"), r["orm"], q)
        if a.debug:
            cv2.imwrite(os.path.join(out, f"_{k}_mask.png"), r["mask"])
        meta[k] = {"outline": [round(float(x), 4) for x in r["outline"]],
                   "rim": [round(float(x), 4) for x in r["rim"]]}
    with open(os.path.join(out, "shape.json"), "w") as fh:
        json.dump(meta, fh)
    print("wrote", out)


if __name__ == "__main__":
    main()
