# SHADDAI Kit 25c - MATRIX code-rain glyph sheet for the park walls (owner ref 2026-10-15: green glyph wall; SHADDAI neon-green hero theme).
# 512 x 1024, tiles vertically (the game scrolls it down the wall in the shader). Glyphs: digits, latin, and the Hebrew letters of
# "El Shaddai" (alef lamed shin dalet yod). Each column = one falling stream: bright head, fading tail, random breaks. RGB = colour,
# A unused. Plain Python + Pillow (Windows fonts: Consolas for latin/digits, Arial for Hebrew).
import os, sys, random
from PIL import Image, ImageDraw, ImageFont
W, H, CELL = 512, 1024, 16
OUT = sys.argv[1] if len(sys.argv) > 1 else "."
rnd = random.Random(25)
lat = ImageFont.truetype(r"C:\Windows\Fonts\consolab.ttf", 15); heb = ImageFont.truetype(r"C:\Windows\Fonts\arialbd.ttf", 15)
G_LAT = list("0123456789ABCDEFXYZ$#%&+=<>") ; G_HEB = list("\u05d0\u05dc\u05e9\u05d3\u05d9")
img = Image.new("RGB", (W, H), (0, 0, 0)); dr = ImageDraw.Draw(img)
rows = H // CELL
for c in range(W // CELL):
    head = rnd.randrange(rows); tail = rnd.randint(10, 40); gaps = set(rnd.sample(range(rows), rnd.randint(4, 14)))
    for r in range(rows):
        d = (head - r) % rows                                  # distance behind the head (wraps -> seamless vertically)
        if d > tail or r in gaps: continue
        k = 1.0 - d / tail
        col = (210, 255, 220) if d == 0 else (int(10 + 40 * k), int(60 + 195 * k ** 1.3), int(30 + 70 * k))
        hebrew = rnd.random() < 0.18; ch = rnd.choice(G_HEB if hebrew else G_LAT)
        dr.text((c * CELL + 2, r * CELL), ch, fill=col, font=heb if hebrew else lat)
img.save(os.path.join(OUT, "matrix_glyphs.png"), optimize=True)
print("ok")
