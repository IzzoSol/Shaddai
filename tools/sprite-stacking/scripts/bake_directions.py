#!/usr/bin/env python3
"""Headless 16-direction bake for a carved slice strip.

Renders the stack at 16 facings into one horizontal sheet plus a JSON
meta file (frame size + ground anchor). Same loop as every stacked
renderer: bottom slice first, each slice rotated around the footprint
centre, squashed by the camera pitch, lifted `spacing` per slice.

Direction convention: direction 0 faces the viewer (the FRONT view,
character front pointing down-screen); indices increase CLOCKWISE
seen from above (0 = front, 4 = character's left profile on screen
right... verified against the rotation strip before shipping).

Usage:
    python3 bake_directions.py slices.png baked.png [--count 48]
        [--squash 0.85] [--scale 3] [--dirs 16]
"""
import argparse
import json
import math
from pathlib import Path

from PIL import Image


def bake(strip, count, squash=0.85, scale=3, dirs=16, spacing=1.0):
    if strip.width % count != 0:
        raise SystemExit(f"strip width {strip.width} not divisible by slice count {count}")
    sw, sh = strip.width // count, strip.height
    slices = [strip.crop((i * sw, 0, (i + 1) * sw, sh)) for i in range(count)]
    D = math.ceil(math.hypot(sw, sh)) + 2            # square layer canvas (art px)
    DS = D * scale
    sq_h = round(DS * squash)
    margin = 2 * scale
    frame_w = DS + margin * 2
    frame_h = sq_h + (count - 1) * round(spacing * scale) + margin * 2
    base_cy = margin + sq_h // 2 + (count - 1) * round(spacing * scale)  # centre of z=0 footprint
    sheet = Image.new('RGBA', (frame_w * dirs, frame_h), (0, 0, 0, 0))
    for k in range(dirs):
        # k=0: front (no rotation). Clockwise from above == PIL rotate by
        # -k*22.5 (PIL positive angles turn counter-clockwise on screen).
        ang = -k * (360.0 / dirs)
        frame = Image.new('RGBA', (frame_w, frame_h), (0, 0, 0, 0))
        for z, sl in enumerate(slices):
            layer = Image.new('RGBA', (DS, DS), (0, 0, 0, 0))
            big = sl.resize((sw * scale, sh * scale), Image.NEAREST)
            layer.paste(big, ((DS - sw * scale) // 2, (DS - sh * scale) // 2), big)
            rot = layer.rotate(ang, resample=Image.NEAREST, center=(DS / 2, DS / 2))
            squashed = rot.resize((DS, sq_h), Image.NEAREST)
            y = base_cy - z * round(spacing * scale) - sq_h // 2
            frame.alpha_composite(squashed, (margin, y))
        sheet.alpha_composite(frame, (k * frame_w, 0))
    meta = {
        "dirs": dirs, "frameW": frame_w, "frameH": frame_h,
        "anchorX": frame_w // 2, "anchorY": base_cy,
        "sliceCount": count, "sliceW": sw, "sliceH": sh,
        "squash": squash, "scale": scale,
        "note": "dir 0 = facing viewer (front); indices increase clockwise from above; anchor = ground contact centre of the z=0 footprint",
    }
    return sheet, meta


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('slices')
    ap.add_argument('out')
    ap.add_argument('--count', type=int, default=48)
    ap.add_argument('--squash', type=float, default=0.85)
    ap.add_argument('--scale', type=int, default=3)
    ap.add_argument('--dirs', type=int, default=16)
    a = ap.parse_args()
    strip = Image.open(a.slices).convert('RGBA')
    sheet, meta = bake(strip, a.count, a.squash, a.scale, a.dirs)
    sheet.save(a.out)
    Path(str(a.out).rsplit('.', 1)[0] + '.json').write_text(json.dumps(meta, indent=1))
    print(f"baked {a.dirs} dirs, frame {meta['frameW']}x{meta['frameH']}, anchor "
          f"({meta['anchorX']},{meta['anchorY']}) -> {a.out}")


if __name__ == '__main__':
    main()
