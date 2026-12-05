#!/usr/bin/env python3
"""Code-drawn 4-view sheets for the council cast (soccer kits).

Draws TOP / SIDE / FRONT / BACK pixel views at native resolution with
PIL, one pixel per art pixel, aligned by construction: every view is
painted from the same z-band table, so SIDE height == FRONT height,
TOP width == FRONT width and TOP length == SIDE length exactly.

Usage (from repo root):
    python3 tools/sprite-stacking/scripts/draw_views.py [AGENT ...]
Output:
    public/assets/games/soccer/sprites-stacked/views/<AGENT>-views.png
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / "public/assets/games/soccer/sprites-stacked/views"

OUTLINE = (18, 16, 22)
DARK = (20, 16, 24)


def hx(s):
    s = s.lstrip('#')
    return tuple(int(s[i:i + 2], 16) for i in (0, 2, 4))


def shade(c, f):
    return tuple(max(0, min(255, round(v * f))) for v in c)


AGENTS = {
    'SHADDAI': dict(kit='#ffd35c', kit2='#241a06', shorts='#171106', pattern='solid',
                    skin='#e8b08a', hair='#d9a441', sig='crown'),
    'NEXUS':   dict(kit='#2de6ff', kit2='#eafcff', shorts='#0a1c28', pattern='sash',
                    skin='#d99e73', hair='#10222e', sig='visorfin'),
    'ZEROX':   dict(kit='#38ffb0', kit2='#05231a', shorts='#0c1410', pattern='stripes',
                    skin='#8a5a3b', hair='#0c2a1e', sig='tails', tail='#38b0ff'),
    'ORACLE':  dict(kit='#b98cff', kit2='#2a1450', shorts='#1c1030', pattern='hoops',
                    skin='#caa27e', hair='#6a3ec9', sig='hood'),
    'TURTLE':  dict(kit='#5cff7a', kit2='#eaffea', shorts='#eef4ee', pattern='stripes',
                    skin='#f0c8a0', hair='#2e7a3e', sig='tails', tail='#3ec95c'),
    'QUILL':   dict(kit='#ff9f45', kit2='#2a1602', shorts='#201409', pattern='solid',
                    skin='#a06a42', hair='#f2ead8', sig='spikes'),
    'PIKADON': dict(kit='#ff5a7a', kit2='#eaf6ff', shorts='#160a10', pattern='sash',
                    skin='#7a4a2e', hair='#1c1020', sig='horns'),
}

FW, FH = 36, 48      # front/back native size
SW = 18              # side width (== top height, the body depth)
DIGITS = {
    '1': ['.#.', '##.', '.#.', '.#.', '###'],
    '0': ['###', '#.#', '#.#', '#.#', '###'],
}


class View:
    """RGBA pixel canvas. Front/back/side use (x, z) with z up from 0.
    Top uses (x, d) with d = image row, 0 = back, max = front (down)."""

    def __init__(self, w, h):
        self.w, self.h = w, h
        self.a = np.zeros((h, w, 4), np.uint8)

    def px(self, x, y, c):
        if 0 <= x < self.w and 0 <= y < self.h:
            self.a[y, x] = (*c, 255)

    def rect_xz(self, x0, x1, z0, z1, c):
        for x in range(x0, x1 + 1):
            for z in range(z0, z1 + 1):
                self.px(x, self.h - 1 - z, c)

    def rect_xd(self, x0, x1, d0, d1, c):
        for x in range(x0, x1 + 1):
            for d in range(d0, d1 + 1):
                self.px(x, d, c)

    def outline(self):
        m = self.a[..., 3] > 0
        p = np.pad(m, 1)
        edge = (~m) & (p[:-2, 1:-1] | p[2:, 1:-1] | p[1:-1, :-2] | p[1:-1, 2:])
        self.a[edge] = (*OUTLINE, 255)

    def img(self):
        return Image.fromarray(self.a, 'RGBA')


def pattern(cfg, x, z):
    kit, kit2, pat = hx(cfg['kit']), hx(cfg['kit2']), cfg['pattern']
    if pat == 'stripes':
        return kit2 if (x // 4) % 2 == 1 else kit
    if pat == 'hoops':
        return kit2 if (z // 4) % 2 == 1 else kit
    if pat == 'sash':
        return kit2 if ((x + z) % 16) < 5 else kit
    return kit


def draw_frontback(cfg, back=False):
    v = View(FW, FH)
    kit, kit2, shorts = hx(cfg['kit']), hx(cfg['kit2']), hx(cfg['shorts'])
    skin, hair, sig = hx(cfg['skin']), hx(cfg['hair']), cfg['sig']
    boot = (23, 19, 14)
    # boots / socks / legs
    for (x0, x1) in ((6, 12), (23, 29)):
        v.rect_xz(x0, x1, 0, 2, boot)
        v.rect_xz(x0, x0 + 2, 0, 0, shade(boot, 1.8))
    for (x0, x1) in ((7, 11), (24, 28)):
        v.rect_xz(x0, x1, 3, 9, kit)                 # socks
        v.rect_xz(x0, x1, 8, 9, kit2)                # turnover band
        v.rect_xz(x0, x1, 10, 15, skin)              # skin legs
    # shorts
    v.rect_xz(5, 30, 18, 21, shorts)
    v.rect_xz(6, 12, 16, 17, shorts)
    v.rect_xz(23, 29, 16, 17, shorts)
    v.rect_xz(5, 5, 16, 21, kit)                     # side stripe
    v.rect_xz(30, 30, 16, 21, kit)
    # arms (sleeve / forearm / hand), both sides
    for (x0, x1) in ((2, 5), (30, 33)):
        v.rect_xz(x0, x1, 29, 35, kit)
        v.rect_xz(x0, x1, 29, 29, kit2)
        v.rect_xz(x0, x1, 22, 28, skin)
        v.rect_xz(x0, x1, 20, 21, skin)
    # jersey torso with pattern
    for x in range(7, 29):
        for z in range(22, 36):
            v.px(x, FH - 1 - z, pattern(cfg, x, z))
    v.rect_xz(7, 28, 22, 22, kit2)                   # hem trim
    v.rect_xz(7, 28, 35, 35, kit2)                   # collar trim
    if back:
        num = shade(kit, 0.32) if sum(kit) > 200 else kit2
        for i, ch in enumerate('10'):
            ox = 13 + i * 5
            for r, row in enumerate(DIGITS[ch]):
                for c, cell in enumerate(row):
                    if cell == '#':
                        v.rect_xz(ox + c, ox + c, 30 - r, 30 - r, num)
        if sig == 'tails':
            tail = hx(cfg['tail'])
            for (x0, x1) in ((3, 5), (30, 32)):
                for z in range(28, 39):
                    dx = (z // 4) % 2
                    v.rect_xz(x0 + dx, x1 + dx, z, z, tail)
    else:
        v.rect_xz(16, 17, 30, 31, shade(kit, 0.4))   # chest badge
    # neck + head
    v.rect_xz(15, 20, 36, 36, skin if sig != 'hood' else hair)
    if sig == 'hood':
        v.rect_xz(11, 24, 37, 46, hair)
        v.rect_xz(13, 22, 38, 43, (42, 26, 62))      # face shadow
        v.rect_xz(14, 15, 41, 41, (217, 184, 255))   # glowing eyes
        v.rect_xz(20, 21, 41, 41, (217, 184, 255))
    else:
        v.rect_xz(12, 23, 37, 46, skin)
        v.rect_xz(12, 23, 44, 46, hair)              # hair top
        v.rect_xz(12, 12, 42, 43, hair)
        v.rect_xz(23, 23, 42, 43, hair)
        if back:
            v.rect_xz(12, 23, 40, 46, hair)          # back of head is hair
        elif sig == 'visorfin':
            v.rect_xz(12, 23, 40, 42, (10, 20, 32))  # visor band
            v.rect_xz(14, 15, 41, 41, (45, 230, 255))
            v.rect_xz(20, 21, 41, 41, (45, 230, 255))
        else:
            v.rect_xz(14, 15, 40, 40, DARK)          # eyes
            v.rect_xz(20, 21, 40, 40, DARK)
            v.rect_xz(14, 15, 42, 42, shade(skin, 0.7))   # brows
            v.rect_xz(20, 21, 42, 42, shade(skin, 0.7))
            v.rect_xz(16, 18, 38, 38, shade(skin, 0.75))  # mouth
    # signatures (front + back where they live)
    if sig == 'crown':
        bright = (255, 225, 120)
        v.rect_xz(12, 23, 46, 46, bright)
        for x in (13, 17, 18, 22):
            v.rect_xz(x, x, 47, 47, bright)
    elif sig == 'spikes':
        v.rect_xz(12, 13, 46, 46, hair)
        v.rect_xz(16, 17, 46, 47, hair)
        v.rect_xz(20, 21, 46, 46, hair)
        v.rect_xz(23, 23, 46, 46, hair)
    elif sig == 'horns':
        ivory = (242, 234, 216)
        for (pts) in (((11, 44), (10, 45), (10, 46), (9, 47)),
                      ((24, 44), (25, 45), (25, 46), (26, 47))):
            for (x, z) in pts:
                v.rect_xz(x, x, z, z, ivory)
    v.outline()
    return v.img()


def draw_side(cfg):
    v = View(SW, FH)
    kit, kit2, shorts = hx(cfg['kit']), hx(cfg['kit2']), hx(cfg['shorts'])
    skin, hair, sig = hx(cfg['skin']), hx(cfg['hair']), cfg['sig']
    boot = (23, 19, 14)
    v.rect_xz(1, 9, 0, 2, boot)                      # boot, toe at front (x small)
    v.rect_xz(1, 3, 0, 0, shade(boot, 1.8))
    v.rect_xz(4, 9, 3, 9, kit)                       # sock
    v.rect_xz(4, 9, 8, 9, kit2)
    v.rect_xz(4, 9, 10, 15, skin)
    v.rect_xz(1, 15, 16, 21, shorts)                 # shorts (widened 2026-11-22)
    for x in range(1, 17):                           # jersey torso (widened 2026-11-22: was 2..12, carved to a sliver in profile)
        for z in range(22, 36):
            v.px(x, FH - 1 - z, pattern(cfg, x, z))
    v.rect_xz(5, 9, 29, 35, kit)                     # arm: sleeve
    v.rect_xz(5, 9, 29, 29, kit2)
    v.rect_xz(5, 9, 22, 28, skin)                    # forearm
    v.rect_xz(5, 8, 20, 21, skin)                    # hand
    if sig == 'tails':
        v.rect_xz(14, 15, 28, 37, hx(cfg['tail']))   # tail silhouette behind
    v.rect_xz(4, 13, 36, 36, skin if sig != 'hood' else hair)
    if sig == 'hood':
        v.rect_xz(1, 15, 37, 46, hair)
        v.rect_xz(4, 7, 38, 43, (42, 26, 62))
        v.rect_xz(5, 5, 41, 41, (217, 184, 255))
    else:
        v.rect_xz(2, 14, 37, 46, skin)
        v.rect_xz(2, 2, 39, 40, skin)                # nose
        v.rect_xz(2, 14, 44, 46, hair)
        v.rect_xz(12, 13, 40, 46, hair)
        if sig == 'visorfin':
            v.rect_xz(4, 9, 40, 42, (10, 20, 32))
            v.rect_xz(5, 5, 41, 41, (45, 230, 255))
            v.rect_xz(6, 10, 46, 46, (16, 34, 46))   # fin base
            v.rect_xz(7, 9, 47, 47, (16, 34, 46))    # fin
        else:
            v.rect_xz(5, 5, 40, 40, DARK)
    if sig == 'crown':
        bright = (255, 225, 120)
        v.rect_xz(3, 14, 46, 46, bright)
        for x in (6, 9):
            v.rect_xz(x, x, 47, 47, bright)
    elif sig == 'spikes':
        v.rect_xz(3, 14, 46, 46, hair)
        for x in (5, 8, 11):
            v.rect_xz(x, x, 47, 47, hair)
    elif sig == 'horns':
        ivory = (242, 234, 216)
        for (x, z) in ((11, 45), (12, 46), (12, 47)):
            v.rect_xz(x, x, z, z, ivory)
    v.outline()
    return v.img()


def draw_top(cfg):
    v = View(FW, SW)   # 36 wide, 18 deep; row d: 0 = back, 17 = front (down)
    kit, kit2 = hx(cfg['kit']), hx(cfg['kit2'])
    skin, hair, sig = hx(cfg['skin']), hx(cfg['hair']), cfg['sig']
    boot = (23, 19, 14)
    for (x0, x1) in ((6, 12), (23, 29)):             # feet at the front
        v.rect_xd(x0, x1, 12, 17, boot)
    for (x0, x1) in ((2, 5), (30, 33)):              # arms at the sides
        v.rect_xd(x0, x1, 5, 8, kit)
        v.rect_xd(x0, x1, 9, 12, skin)
    v.rect_xd(2, 4, 12, 13, skin)                    # hands
    v.rect_xd(31, 33, 12, 13, skin)
    for x in range(7, 29):                           # torso footprint (depth widened 2026-11-22)
        for d in range(1, 17):
            v.px(x, d, pattern(cfg, x, 30 - d))
    v.rect_xd(7, 28, 1, 1, shade(kit, 0.8))          # shoulder shade lines
    v.rect_xd(7, 28, 16, 16, shade(kit, 0.8))
    if sig == 'tails':
        v.rect_xd(3, 5, 0, 3, hx(cfg['tail']))
        v.rect_xd(30, 32, 0, 3, hx(cfg['tail']))
    head_c = shade(hair, 0.62)                         # top of the head, darker than the face-side hair
    for x in range(36):
        for d in range(18):
            if (x - 17.5) ** 2 / 24 + (d - 8) ** 2 / 52 <= 1.0:
                v.px(x, d, head_c)
    if sig == 'hood':
        for x in range(36):
            for d in range(18):
                if (x - 17.5) ** 2 / 42 + (d - 8) ** 2 / 64 <= 1.0:
                    v.px(x, d, hair)
    elif sig == 'visorfin':
        v.rect_xd(17, 18, 2, 13, (16, 34, 46))       # fin, front-back line
    elif sig == 'crown':
        bright = (255, 225, 120)
        for (x, d) in ((11, 8), (24, 8), (17, 2), (18, 2), (17, 14), (18, 14),
                       (13, 4), (22, 4), (13, 12), (22, 12)):
            v.rect_xd(x, x, d, d, bright)
    elif sig == 'horns':
        ivory = (242, 234, 216)
        v.rect_xd(10, 11, 2, 3, ivory)
        v.rect_xd(24, 25, 2, 3, ivory)
    elif sig == 'spikes':
        for (x, d) in ((14, 5), (21, 5), (17, 11), (14, 11), (21, 11)):
            v.rect_xd(x, x, d, d, shade(hair, 0.9))
    v.outline()
    return v.img()


def sheet(agent):
    cfg = AGENTS[agent]
    views = [draw_top(cfg), draw_side(cfg), draw_frontback(cfg), draw_frontback(cfg, back=True)]
    scale, gap, margin = 8, 48, 24
    ups = [im.resize((im.width * scale, im.height * scale), Image.NEAREST) for im in views]
    W = margin * 2 + sum(im.width for im in ups) + gap * (len(ups) - 1)
    H = margin * 2 + max(im.height for im in ups)
    out = Image.new('RGB', (W, H), (255, 255, 255))
    x = margin
    for im in ups:
        out.paste(im, (x, margin), im)
        x += im.width + gap
    return out


def main():
    names = sys.argv[1:] or list(AGENTS)
    OUT.mkdir(parents=True, exist_ok=True)
    for name in names:
        p = OUT / f"{name}-views.png"
        sheet(name).save(p)
        print("wrote", p)


if __name__ == '__main__':
    main()
