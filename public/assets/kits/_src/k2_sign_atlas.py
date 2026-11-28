# SHADDAI Kit 2 - neon sign atlas (2048x2048, 2 cols x 4 rows, 1024x512 cells). Run with system Python + Pillow.
# Deterministic: same SIGNS list => same atlas. Cell order is the UV contract used by k2_signs.py.
import os, sys
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageChops

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "shaddai_sign_atlas_v01.png")
FONT = os.path.join(HERE, "fonts", "cinzel-latin-700-normal.ttf")
SIZE, CW, CH, PAD = 2048, 1024, 512, 6          # PAD >= 4 px keeps mip bleed out of neighbours

COL = {"gold": (232, 196, 92), "emerald": (0, 255, 156), "cyan": (95, 224, 255),
       "violet": (139, 92, 246), "crimson": (255, 59, 92)}
# OPEN: district -> colour mapping is derived from the art-bible agent keys; confirm with owner.
SIGNS = [("FORGE", "gold"), ("ACADEMY", "violet"), ("BANK", "emerald"), ("COLOSSEUM", "crimson"),
         ("MARKET", "emerald"), ("ARCADE", "cyan"), ("EMBASSY", "cyan"), ("SHADDAI", "gold")]


def chamfer(x0, y0, x1, y1, c):
    return [(x0+c,y0),(x1-c,y0),(x1,y0+c),(x1,y1-c),(x1-c,y1),(x0+c,y1),(x0,y1-c),(x0,y0+c)]


def tracked(draw, text, font, cx, cy, track, fill):
    widths = [draw.textlength(ch, font=font) for ch in text]
    total = sum(widths) + track * (len(text) - 1)
    x = cx - total / 2
    for ch, w in zip(text, widths):
        draw.text((x, cy), ch, font=font, fill=fill, anchor="lm"); x += w + track
    return total


def cell(text, rgb):
    w, h = CW - 2 * PAD, CH - 2 * PAD
    tube = Image.new("L", (w, h), 0); d = ImageDraw.Draw(tube)
    # frame: chamfered double rule + diamonds either side of the word
    d.line(chamfer(22, 22, w-23, h-23, 40) + [(62, 22)], fill=200, width=7)
    d.line(chamfer(44, 44, w-45, h-45, 28) + [(72, 44)], fill=110, width=3)
    size = 190
    while True:
        font = ImageFont.truetype(FONT, size)
        track = size * 0.12
        tw = sum(d.textlength(ch, font=font) for ch in text) + track * (len(text) - 1)
        if tw <= w - 260 or size <= 60: break
        size -= 4
    tracked(d, text, font, w / 2, h / 2 + size * 0.04, track, 255)
    for sx in (-1, 1):
        cx = w / 2 + sx * (tw / 2 + 62); cy = h / 2
        d.polygon([(cx, cy-20), (cx+20, cy), (cx, cy+20), (cx-20, cy)], fill=230)
    # neon: wide halo + tight halo in colour, white-hot core
    halo = ImageChops.add(tube.filter(ImageFilter.GaussianBlur(26)).point(lambda v: min(255, v * 2.2)),
                          tube.filter(ImageFilter.GaussianBlur(7)))
    img = Image.new("RGB", (w, h), (0, 0, 0))
    img.paste(Image.new("RGB", (w, h), rgb), mask=halo)
    core = tuple(int(c + (255 - c) * 0.65) for c in rgb)
    img.paste(Image.new("RGB", (w, h), core), mask=tube.point(lambda v: 255 if v > 120 else 0))
    return img


def main():
    atlas = Image.new("RGB", (SIZE, SIZE), (0, 0, 0))
    for i, (text, col) in enumerate(SIGNS):
        c, r = i % 2, i // 2
        atlas.paste(cell(text, COL[col]), (c * CW + PAD, r * CH + PAD))
    atlas.save(OUT, optimize=True)
    print(OUT, os.path.getsize(OUT))


if __name__ == "__main__":
    main()
