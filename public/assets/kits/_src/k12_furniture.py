# SHADDAI Kit 12 - futuristic furniture (owner refs: chunky chamfered sci-fi set + home inventory). One node per
# world-interiors-v3.js FALLBACK kind, named furn_<kind>, sized to its footprint fp [w, d] and height h.
# Contract: metres, origin = floor centre of the footprint, item FRONT = three.js +z = Blender -Y. Run inside
# Blender 5.x after k1_tower.py is exec'd (reuses MB, mat_body, mat_emit, PAL, chamfer_rect, poly).
# Two materials per mesh: body (vertex colour) + soft cyan screen/glow.
import bpy, math

def _hx(h): return srgb_to_lin((((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255))
SHELL, SHELL2, DARK, CUSH, CUSH2, GOLD, FELT, LEAF, WOOD = (_hx(0xc9ccd1), _hx(0x8d939b), _hx(0x22262c), _hx(0x0f5e5c),
                                                         _hx(0xd98a2b), _hx(0xd4af37), _hx(0x0e5a34), _hx(0x2f8a4a), _hx(0x6b4a30))

# kind -> (w, d, h) from FALLBACK
FP = {"counter": (3.0, 0.8, 1.05), "shelf": (2.0, 0.5, 2.1), "holo-shelf": (1.6, 0.6, 2.0), "desk": (1.6, 1.6, 0.75),
      "meeting-table": (3.6, 2.4, 0.75), "sofa": (2.2, 0.9, 0.8), "bed-pod": (2.2, 1.3, 1.1), "wardrobe": (1.2, 0.6, 2.2),
      "stash": (1.0, 0.6, 0.9), "terminal": (0.8, 0.6, 1.4), "mail-terminal": (0.7, 0.5, 1.3), "server-rack": (0.8, 1.0, 2.2),
      "workbench": (2.0, 0.9, 0.95), "anvil-station": (2.0, 1.6, 1.1), "class-desk-row": (4.0, 1.4, 0.75), "lectern": (0.8, 0.6, 1.2),
      "gallery-frame": (1.6, 0.12, 1.4), "arcade-cabinet": (0.9, 0.9, 1.9), "casino-table": (2.4, 1.4, 0.8), "bar-counter": (3.0, 1.4, 1.1),
      "planter": (0.8, 0.8, 1.0), "stall": (2.4, 1.6, 2.4), "broadcast-desk": (2.4, 1.2, 0.9), "lift": (2.2, 2.2, 3.0),
      "hydro-station": (1.6, 0.7, 1.1), "comms-console": (1.2, 0.8, 1.3), "grow-rack": (2.0, 0.7, 2.4), "rug": (3.0, 2.0, 0.02),
      "ceiling-light": (1.2, 1.2, 0.08)}


class F:
    """Chunky builder: chamfered blocks (vertical edges bevelled) + glow panels. Front = -Y."""
    def __init__(s): s.m = MB()
    def blk(s, cx, cy, z0, w, d, h, col, c=0.06):
        c = min(c, w * 0.3, d * 0.3)
        s.m.prism([(cx + a, cy + b) for a, b in chamfer_rect(w, d, c)], z0, z0 + h, 0, col, bottom=True)
    def glow(s, cx, y, z0, w, h, face=-1, t=0.015):
        """Glow panel on a -Y (face=-1) or +Y face plane at y."""
        y0, y1 = (y - t, y) if face < 0 else (y, y + t)
        s.m.box(cx - w / 2, y0, z0, cx + w / 2, y1, z0 + h, mat=1)
    def top_glow(s, cx, cy, z, w, d):
        s.m.box(cx - w / 2, cy - d / 2, z, cx + w / 2, cy + d / 2, z + 0.012, mat=1, bottom=False)
    def chair(s, cx, cy, face=-1, col=CUSH2):
        """Chunky lounge chair facing `face` (-1 = toward -Y)."""
        s.blk(cx, cy, 0, 0.5, 0.5, 0.12, DARK, 0.08)
        s.blk(cx, cy, 0.12, 0.58, 0.56, 0.3, col, 0.1)
        s.blk(cx, cy - face * 0.24, 0.42, 0.58, 0.14, 0.45, col, 0.06)
    def stool(s, cx, cy):
        s.blk(cx, cy, 0, 0.3, 0.3, 0.42, DARK, 0.05); s.blk(cx, cy, 0.42, 0.42, 0.42, 0.1, CUSH2, 0.08)
    def screen(s, cx, cy, z0, w, h, tilt=0.0):
        """Slab monitor facing -Y with glowing face."""
        s.blk(cx, cy, z0, w + 0.06, 0.06, h + 0.06, DARK, 0.02)
        s.glow(cx, cy - 0.031, z0 + 0.03, w, h)


def build_kind(kind):
    w, d, h = FP[kind]; f = F(); W2, D2 = w / 2, d / 2
    if kind == "counter":
        f.blk(0, 0, 0, w, d * 0.9, h - 0.06, SHELL2); f.blk(0, 0, h - 0.06, w + 0.08, d, 0.06, SHELL)
        f.glow(0, -d * 0.45, 0.3, w * 0.85, 0.06)
    elif kind in ("shelf", "holo-shelf"):
        f.blk(-W2 + 0.05, 0, 0, 0.1, d, h, SHELL2); f.blk(W2 - 0.05, 0, 0, 0.1, d, h, SHELL2); f.blk(0, D2 - 0.03, 0, w, 0.06, h, DARK)
        for k in range(5):
            z = 0.1 + k * (h - 0.2) / 4
            f.blk(0, 0, z, w - 0.2, d - 0.04, 0.04, SHELL)
            if kind == "holo-shelf": f.glow(0, -D2 + 0.02, z + 0.04, w - 0.25, 0.02)
            elif k < 4:
                for j in range(3): f.blk(-W2 + 0.35 + j * (w - 0.7) / 2, 0, z + 0.04, 0.22, 0.22, 0.18 + 0.06 * ((j + k) % 2), [CUSH2, CUSH, GOLD][(j + k) % 3], 0.03)
    elif kind == "desk":
        f.blk(0, 0.35, 0, 0.12, 0.6, 0.72, DARK); f.blk(-0.65, 0.35, 0, 0.12, 0.6, 0.72, DARK); f.blk(0.65, 0.35, 0, 0.12, 0.6, 0.72, DARK)
        f.blk(0, 0.35, 0.72, w, 0.8, 0.05, SHELL); f.screen(0, 0.6, 0.8, 0.7, 0.4)
        f.blk(0, 0.5, 0.77, 0.4, 0.14, 0.02, DARK); f.chair(0, -0.45, face=1)
    elif kind == "meeting-table":
        f.blk(0, 0, 0, 0.6, 0.4, 0.7, DARK); f.blk(0, 0, 0.7, 2.8, 1.2, 0.06, SHELL, 0.25); f.top_glow(0, 0, 0.76, 1.6, 0.3)
        for x in (-0.8, 0.8):
            f.chair(x, -1.0, face=1); f.chair(x, 1.0, face=-1)
    elif kind == "sofa":
        f.blk(0, 0, 0, w, d, 0.14, DARK, 0.1); f.blk(0, -0.05, 0.14, w - 0.3, d - 0.2, 0.26, CUSH, 0.08)
        f.blk(0, D2 - 0.12, 0.14, w, 0.24, h - 0.14, CUSH, 0.08)
        for sx in (-1, 1): f.blk(sx * (W2 - 0.12), -0.02, 0.14, 0.24, d - 0.04, 0.42, CUSH, 0.08)
        for k in (-1, 1): f.blk(k * 0.47, -0.08, 0.4, 0.86, 0.6, 0.1, CUSH, 0.08)
    elif kind == "bed-pod":
        f.blk(0, 0, 0, w, d, 0.3, SHELL2, 0.12); f.blk(0.15, 0, 0.3, w - 0.5, d - 0.12, 0.2, CUSH, 0.1)
        f.blk(-W2 + 0.22, 0, 0.3, 0.44, d, h - 0.3, SHELL, 0.1)          # headboard pod at -X
        f.blk(-W2 + 0.55, 0, 0.5, 0.35, d - 0.3, 0.12, SHELL, 0.05)      # pillow
        f.glow(-W2 + 0.22, -D2 - 0.001, 0.55, 0.2, 0.3)
    elif kind in ("wardrobe", "stash"):
        f.blk(0, 0, 0, w, d, h, [SHELL, CUSH2][kind == "stash"], 0.06)
        if kind == "wardrobe":
            f.blk(0, -D2 + 0.005, 0.05, 0.02, 0.02, h - 0.1, DARK, 0.005); f.glow(-0.3, -D2, h - 0.5, 0.25, 0.12)
        else:
            f.blk(0, 0, h * 0.62, w + 0.02, d + 0.02, 0.06, DARK, 0.06); f.glow(0, -D2 - 0.01, h * 0.4, 0.3, 0.08)
    elif kind in ("terminal", "mail-terminal", "comms-console", "lectern"):
        f.blk(0, 0.05, 0, w * 0.75, d * 0.7, h * 0.62, SHELL2, 0.06)
        f.blk(0, 0.0, h * 0.62, w, d, 0.08, SHELL, 0.06)
        if kind == "lectern":
            f.blk(0, 0.05, h * 0.62 + 0.08, w * 0.9, d * 0.6, h * 0.3, SHELL2, 0.04); f.top_glow(0, 0.05, h * 0.92 + 0.08, w * 0.6, d * 0.3)
        else:
            f.screen(0, 0.12, h * 0.68, w * 0.7, h * 0.28); f.glow(0, -D2 + 0.08, h * 0.45, w * 0.5, 0.05)
    elif kind == "server-rack":
        f.blk(0, 0, 0, w, d, h, DARK, 0.04)
        for k in range(8): f.glow(0, -D2, 0.2 + k * 0.24, w * 0.7, 0.03)
    elif kind in ("workbench", "anvil-station"):
        f.blk(0, 0.05, 0, w * 0.95, d * 0.8, h * 0.9, SHELL2, 0.06); f.blk(0, 0.05, h * 0.9, w, d * 0.86, h * 0.1, WOOD, 0.04)
        if kind == "anvil-station":
            f.blk(-0.3, 0.05, h, 0.55, 0.35, 0.28, DARK, 0.06); f.blk(0.55, 0.15, h, 0.5, 0.5, 0.35, DARK, 0.08); f.top_glow(0.55, 0.15, h + 0.35, 0.3, 0.3)
        else:
            f.blk(0, D2 - 0.05, h, w, 0.08, 0.8, DARK, 0.02); f.glow(0, D2 - 0.091, h + 0.65, w * 0.8, 0.04)
    elif kind == "class-desk-row":
        f.blk(0, 0.35, 0.7, w, 0.6, 0.05, SHELL, 0.1)
        for x in (-W2 + 0.15, 0, W2 - 0.15): f.blk(x, 0.35, 0, 0.1, 0.5, 0.7, DARK)
        for k in range(3): f.stool(-W2 + 0.75 + k * (w - 1.5) / 2, -0.35); f.top_glow(-W2 + 0.75 + k * (w - 1.5) / 2, 0.35, 0.75, 0.5, 0.25)
    elif kind == "gallery-frame":
        f.blk(0, 0, 0.2, w, d, h - 0.2, DARK, 0.02); f.glow(0, -D2, 0.3, w - 0.2, h - 0.4)
    elif kind == "arcade-cabinet":
        f.blk(0, 0.1, 0, w * 0.9, d * 0.8, h, DARK, 0.05); f.blk(0, -0.3, 0.85, w * 0.9, 0.3, 0.12, SHELL2, 0.04)
        f.screen(0, -0.05, 1.05, w * 0.7, 0.55); f.glow(0, -D2 + 0.1, h - 0.18, w * 0.8, 0.12)
    elif kind in ("casino-table", "bar-counter"):
        if kind == "casino-table":
            f.blk(0, 0.1, 0, 0.8, 0.5, 0.72, DARK); f.blk(0, 0.1, 0.72, w, d * 0.75, 0.08, FELT, 0.4); f.blk(0, 0.1, 0.8, w * 0.9, 0.06, 0.04, GOLD)
        else:
            f.blk(0, 0.35, 0, w, 0.6, h - 0.06, SHELL2); f.blk(0, 0.3, h - 0.06, w + 0.06, 0.7, 0.06, GOLD)
            f.glow(0, 0.05, 0.25, w * 0.9, 0.05)
            for k in range(4): f.stool(-W2 + 0.4 + k * (w - 0.8) / 3, -0.4)
    elif kind == "planter":
        f.blk(0, 0, 0, w, d, 0.45, SHELL, 0.12); f.glow(0, -D2, 0.36, w * 0.7, 0.03)
        for k in range(5):
            a = k * 2 * math.pi / 5; f.blk(0.16 * math.cos(a), 0.16 * math.sin(a), 0.45, 0.22, 0.22, 0.3 + 0.12 * (k % 3), LEAF, 0.08)
    elif kind == "stall":
        f.blk(0, 0.3, 0, w, 0.7, 1.0, WOOD, 0.06); f.blk(0, 0.3, 1.0, w + 0.06, 0.8, 0.05, SHELL)
        for sx in (-1, 1): f.blk(sx * (W2 - 0.06), 0.6, 0, 0.1, 0.1, h, DARK, 0.02)
        f.blk(0, 0.15, h - 0.12, w + 0.3, d * 0.9, 0.12, CUSH2, 0.05); f.glow(0, -D2 + 0.1, h - 0.11, w + 0.2, 0.06)
    elif kind == "broadcast-desk":
        f.blk(0, 0.2, 0, w, 0.7, 0.85, SHELL2, 0.2); f.blk(0, 0.2, 0.85, w + 0.06, 0.8, 0.05, DARK, 0.2)
        f.glow(0, -0.15, 0.3, w * 0.85, 0.12); f.screen(-0.6, 0.45, 0.95, 0.5, 0.3); f.screen(0.6, 0.45, 0.95, 0.5, 0.3)
    elif kind == "lift":
        for sx in (-1, 1): f.blk(sx * (W2 - 0.08), 0, 0, 0.16, d, h, SHELL2, 0.04)
        f.blk(0, D2 - 0.08, 0, w, 0.16, h, SHELL2, 0.04); f.blk(0, 0, h - 0.15, w, d, 0.15, SHELL, 0.04)
        f.blk(0, 0, 0, w - 0.3, d - 0.3, 0.05, DARK, 0.1); f.top_glow(0, 0, 0.05, w * 0.6, d * 0.6)
        f.glow(0, -D2, h - 0.35, w * 0.6, 0.08)
    elif kind in ("hydro-station", "grow-rack"):
        f.blk(0, 0, 0, w, d, 0.6 if kind == "hydro-station" else 0.12, SHELL2, 0.06)
        if kind == "hydro-station":
            f.blk(0, 0, 0.6, w, d, 0.06, SHELL, 0.06)
            for x in (-0.45, 0.0, 0.45): f.blk(x, 0.1, 0.66, 0.3, 0.3, 0.44, _hx(0x3fa9c9), 0.12)
            f.glow(0, -D2, 0.3, w * 0.6, 0.06)
        else:
            for sx in (-1, 1): f.blk(sx * (W2 - 0.05), 0, 0, 0.1, d, h, DARK, 0.02)
            for k in range(4):
                z = 0.4 + k * 0.5; f.blk(0, 0, z, w - 0.2, d - 0.1, 0.05, SHELL, 0.02)
                for j in range(6): f.blk(-W2 + 0.3 + j * (w - 0.6) / 5, 0, z + 0.05, 0.18, 0.18, 0.16, LEAF, 0.05)
                f.m.box(-W2 + 0.15, -D2 + 0.08, z - 0.015, W2 - 0.15, D2 - 0.08, z, mat=1)          # grow light under each shelf
    elif kind == "rug":
        f.m.box(-W2, -D2, 0, W2, D2, 0.015, col=CUSH, bottom=False)
        for a, b, c, e in ((-W2 + 0.1, -D2 + 0.1, W2 - 0.1, -D2 + 0.16), (-W2 + 0.1, D2 - 0.16, W2 - 0.1, D2 - 0.1)):
            f.m.box(a, b, 0.015, c, e, 0.02, col=GOLD, bottom=False)
    elif kind == "ceiling-light":
        f.blk(0, 0, 0, w, d, h, SHELL, 0.25); f.m.box(-W2 + 0.12, -D2 + 0.12, -0.005, W2 - 0.12, D2 - 0.12, 0.0, mat=1)   # downward glow face
    return f.m


def build_furniture(seed=0):
    coll = bpy.data.collections.get("K12_shaddai_furniture") or bpy.data.collections.new("K12_shaddai_furniture")
    if coll.name not in bpy.context.scene.collection.children: bpy.context.scene.collection.children.link(coll)
    for o in list(coll.objects): bpy.data.objects.remove(o, do_unlink=True)
    root = bpy.data.objects.new("shaddai_furniture_kit", None); coll.objects.link(root)
    body = mat_body(); em = mat_emit("screen", (0.35, 0.85, 1.0), 2.5)
    parts = {}
    for kind in FP:
        o = build_kind(kind).finish("furn_" + kind, [body, em], coll); o.parent = root; parts[kind] = o
    return root, coll, parts
