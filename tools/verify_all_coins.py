"""Build a visual contact sheet of all 21 coins' generated PBR maps (obv color, rev color, obv normal)
and verify every coin has all 7 required files (obv/rev color, normal, orm + shape.json).
"""
import json, os, sys
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REQUIRED = ["obv_color.webp", "obv_normal.webp", "obv_orm.webp",
            "rev_color.webp", "rev_normal.webp", "rev_orm.webp", "shape.json"]

missing = []
for i in range(1, 22):
    cid = f"{i:02d}"
    d = os.path.join(ROOT, "public", "coins", cid)
    for f in REQUIRED:
        if not os.path.exists(os.path.join(d, f)):
            missing.append(f"{cid}/{f}")
    if os.path.exists(os.path.join(d, "shape.json")):
        s = json.load(open(os.path.join(d, "shape.json")))
        if "obv" not in s or "rev" not in s:
            missing.append(f"{cid}/shape.json(incomplete)")

if missing:
    print("MISSING:", missing)
    sys.exit(1)

print("ALL 21 COINS COMPLETE (147 files verified)")

# Build 21-row x 3-col? Better: 7 rows x 3 coins per row (each coin shows obv+rev side by side = 420x220)
CW, CH = 440, 230
cols = 3
rows = 7
sheet = Image.new("RGB", (CW * cols, CH * rows), "#f4f2ee")
draw = ImageDraw.Draw(sheet)

for idx in range(21):
    cid = f"{idx + 1:02d}"
    d = os.path.join(ROOT, "public", "coins", cid)
    obv = Image.open(os.path.join(d, "obv_color.webp")).convert("RGB").resize((200, 200))
    rev = Image.open(os.path.join(d, "rev_color.webp")).convert("RGB").resize((200, 200))
    x0 = (idx % cols) * CW
    y0 = (idx // cols) * CH
    draw.text((x0 + 12, y0 + 5), f"#{cid}  obv / rev", fill="#222")
    sheet.paste(obv, (x0 + 12, y0 + 24))
    sheet.paste(rev, (x0 + 224, y0 + 24))

out_path = "/tmp/all_21_coins_sheet.jpg"
sheet.save(out_path, quality=88)
print("saved", out_path, sheet.size)

# Also save crafted coins normal+color closeups (09, 15, 19, 20, 21)
c2 = Image.new("RGB", (240 * 4, 260 * 5), "#f4f2ee")
d2 = ImageDraw.Draw(c2)
for r_i, cid in enumerate(["09", "15", "19", "20", "21"]):
    d = os.path.join(ROOT, "public", "coins", cid)
    for c_i, fn in enumerate(["obv_color.webp", "obv_normal.webp", "rev_color.webp", "rev_normal.webp"]):
        im = Image.open(os.path.join(d, fn)).convert("RGB").resize((220, 220))
        c2.paste(im, (c_i * 240 + 10, r_i * 260 + 28))
        d2.text((c_i * 240 + 10, r_i * 260 + 8), f"{cid} {fn[:-5]}", fill="#222")
c2.save("/tmp/crafted_check.jpg", quality=90)
print("saved /tmp/crafted_check.jpg")
