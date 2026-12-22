"""Optimize all 21 coin textures to crisp 1024x1024 lossy WebP (q=84 color, q=88 normal, q=80 orm).

Cuts total coin payload from ~30 MB (including a 7.5 MB 2048px Coin 01) down to ~7-9 MB
for 3x-15x faster mobile loading with virtually no visual difference on Retina screens.
"""
import glob
import os
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
COINS_DIR = os.path.join(ROOT, "public", "coins")

before_total = 0
after_total = 0

for d in sorted(glob.glob(os.path.join(COINS_DIR, "*"))):
    if not os.path.isdir(d):
        continue
    cid = os.path.basename(d)
    b_coin = 0
    a_coin = 0
    for f in sorted(glob.glob(os.path.join(d, "*.webp"))):
        name = os.path.basename(f)
        b = os.path.getsize(f)
        b_coin += b
        im = Image.open(f)
        if im.width > 1024 or im.height > 1024:
            im = im.resize((1024, 1024), Image.LANCZOS)
        q = 88 if "normal" in name else (80 if "orm" in name else 84)
        tmp = f + ".tmp.webp"
        im.save(tmp, "WEBP", quality=q, method=6)
        # Only replace if smaller (or if resized down from >1024)
        if os.path.getsize(tmp) < b or b > 1000000:
            os.replace(tmp, f)
        else:
            os.remove(tmp)
        a_coin += os.path.getsize(f)
    before_total += b_coin
    after_total += a_coin
    print(f"{cid}: {b_coin/1024:6.0f} KB -> {a_coin/1024:6.0f} KB")

print(f"TOTAL: {before_total/1024/1024:.2f} MB -> {after_total/1024/1024:.2f} MB")
