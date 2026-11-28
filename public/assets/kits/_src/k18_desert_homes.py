# SHADDAI Kit 18 - walkable desert homes (owner ref sheet 01-04: twin domes + awning, round tower + wing roof,
# battered block + roof stair, arch-gate compound + dome tower). Hollow shells like K10: real door openings
# (2.4 x 3.0 m), interior floor at 0.15, walls 0.5 m; interiors-v3 'sand' style furnishes them in code.
# SHADDAI touch: gold trim + soft emerald door glow. Front door faces three +z (Blender -Y); origin = footprint centre.
# Run after k1_tower.py is exec'd (MB, mat_body, mat_emit, srgb_to_lin).
import bpy, math
from mathutils import Vector

def _hx(h): return srgb_to_lin((((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255))
SAND, SAND2, SHADE, RUST, CLOTH, GOLD, DARK = (_hx(0xeedcb4), _hx(0xe0c799), _hx(0xc4a777), _hx(0x8a4a2a),
                                               _hx(0x7a4a2a), _hx(0xd4af37), _hx(0x3a2a1c))
DW, DH, T = 2.4, 3.0, 0.5


def walls(m, cx, cy, w, d, h, door=("front", 0.0), col=SAND):
    """Rectangular hollow room with one door opening; door = (side, offset along that side)."""
    x0, x1, y0, y1 = cx - w / 2, cx + w / 2, cy - d / 2, cy + d / 2
    side, off = door
    m.box(x0, y0, -0.2, x1, y1, 0.15, col=SHADE)                                  # floor slab
    m.box(x0, y1 - T, 0.15, x1, y1, h, col=col)                                  # back
    m.box(x0, y0, 0.15, x0 + T, y1, h, col=col)                                  # left
    m.box(x1 - T, y0, 0.15, x1, y1, h, col=col)                                  # right
    dx = cx + off
    m.box(x0, y0, 0.15, dx - DW / 2, y0 + T, h, col=col)                          # front, split at the door
    m.box(dx + DW / 2, y0, 0.15, x1, y0 + T, h, col=col)
    m.box(dx - DW / 2, y0, DH, dx + DW / 2, y0 + T, h, col=col)
    m.box(dx - DW / 2 - 0.12, y0 - 0.04, 0.15, dx - DW / 2, y0, DH + 0.12, mat=1)   # emerald door glow (subtle)
    m.box(dx + DW / 2, y0 - 0.04, 0.15, dx + DW / 2 + 0.12, y0, DH + 0.12, mat=1)
    m.box(dx - DW / 2 - 0.3, y0 - 0.1, DH + 0.12, dx + DW / 2 + 0.3, y0 + 0.05, DH + 0.3, col=GOLD)
    m.box(x0 - 0.08, y0 - 0.08, h - 0.25, x1 + 0.08, y1 + 0.08, h, col=SAND2)     # parapet cap
    return (dx, y0)


def dome(m, cx, cy, z0, r, col, rows=7, n=24, band=None):
    rings = []
    for i in range(rows + 1):
        t = math.pi / 2 * i / rows
        rings.append([(cx + r * math.cos(t) * math.cos(2 * math.pi * k / n), cy + r * math.cos(t) * math.sin(2 * math.pi * k / n), z0 + r * math.sin(t)) for k in range(n)])
    for i in range(rows):
        for k in range(n):
            j = (k + 1) % n; f = m.quad([rings[i][k], rings[i][j], rings[i + 1][j], rings[i + 1][k]], 0, col); f.smooth = True
    for k in range(n):
        m.quad([(cx, cy, z0), rings[0][(k + 1) % n], rings[0][k]], 0, col)
    if band:
        m.prism([(cx + (r + 0.06) * math.cos(2 * math.pi * k / n), cy + (r + 0.06) * math.sin(2 * math.pi * k / n)) for k in range(n)], z0, z0 + 0.3, 0, band, bottom=True)


def drum(m, cx, cy, z0, z1, r, col, n=24, windows=0):
    m.prism([(cx + r * math.cos(2 * math.pi * k / n), cy + r * math.sin(2 * math.pi * k / n)) for k in range(n)], z0, z1, 0, col, bottom=True)
    for k in range(windows):                                                       # arched dark windows
        a = -math.pi / 2 + (k - (windows - 1) / 2) * 0.45
        px, py = cx + (r + 0.01) * math.cos(a), cy + (r + 0.01) * math.sin(a)
        tx, ty = -math.sin(a), math.cos(a)
        zc = (z0 + z1) * 0.5 + 0.4
        q = [(px - tx * 0.25, py - ty * 0.25, zc - 0.45), (px + tx * 0.25, py + ty * 0.25, zc - 0.45), (px + tx * 0.25, py + ty * 0.25, zc + 0.35), (px - tx * 0.25, py - ty * 0.25, zc + 0.35)]
        m.quad(q, 0, DARK)


def buttress(m, x, y, h, out=(0, -1), w=0.6, base=1.4, col=SAND2):
    """Battered fin against a wall: thick at the ground, thin at the top."""
    ox, oy = out
    if ox == 0:
        prof = [(y, 0), (y + oy * base, 0), (y + oy * 0.25, h), (y, h)]
        prof = prof if sum(prof[i][0] * prof[(i + 1) % 4][1] - prof[(i + 1) % 4][0] * prof[i][1] for i in range(4)) > 0 else prof[::-1]
        xa, xb = x - w / 2, x + w / 2
        m.quad([(xb, a, b) for a, b in prof], 0, col); m.quad([(xa, a, b) for a, b in reversed(prof)], 0, col)
        for i in range(4):
            (a1, b1), (a2, b2) = prof[i], prof[(i + 1) % 4]
            m.quad([(xa, a1, b1), (xa, a2, b2), (xb, a2, b2), (xb, a1, b1)], 0, col)


def awning(m, x0, x1, y0, depth, z, col=CLOTH):
    m.quad([(x0, y0, z), (x1, y0, z), (x1, y0 - depth, z - 0.6), (x0, y0 - depth, z - 0.6)][::-1], 0, col)
    m.quad([(x0, y0, z), (x1, y0, z), (x1, y0 - depth, z - 0.6), (x0, y0 - depth, z - 0.6)], 0, col)
    for x in (x0, x1):
        m.box(x - 0.05, y0 - depth - 0.05, 0.15, x + 0.05, y0 - depth + 0.05, z - 0.6, col=DARK)


HOMES = {}
def home(name):
    def deco(fn): HOMES[name] = fn; return fn
    return deco


@home("twin_dome")                    # 01: long block + two domed rooms, cloth awning, antenna
def _h1(m):
    door = walls(m, -1.5, 0, 9.0, 6.0, 3.6, ("front", -1.5))
    walls(m, 4.6, 0.6, 4.6, 4.6, 4.0, ("front", 0.0), col=SAND2)
    drum(m, -2.5, 0.4, 3.6, 4.4, 2.0, SAND); dome(m, -2.5, 0.4, 4.4, 2.0, SAND, band=SAND2)
    dome(m, 4.6, 0.6, 4.0, 2.2, SAND, band=RUST)
    awning(m, 3.2, 6.0, -1.7, 1.6, 3.2)
    m.box(-5.8, 2.2, 3.6, -5.65, 2.35, 6.4, col=DARK); m.box(-5.9, 2.15, 6.2, -5.55, 2.4, 6.3, mat=1)
    return door


@home("tower_wing")                   # 02: round tower + domes, angled wing roof, battered base
def _h2(m):
    door = walls(m, 1.2, 0, 7.0, 6.0, 3.8, ("front", 1.0))
    drum(m, -3.6, 0.0, 0.15, 6.2, 2.6, SAND, windows=3); dome(m, -3.6, 0.0, 6.2, 2.6, SAND, band=RUST)
    dome(m, 2.6, 1.0, 3.8, 1.6, SAND2)
    for x in (-1.6, 3.8, 4.6):
        buttress(m, x, -3.0, 3.6)
    m.quad([(-1.5, -4.5, 4.6), (6.5, -4.5, 5.6), (6.5, 1.5, 6.2), (-1.5, 1.5, 5.0)], 0, RUST)          # wing roof (top)
    m.quad([(-1.5, 1.5, 5.0), (6.5, 1.5, 6.2), (6.5, -4.5, 5.6), (-1.5, -4.5, 4.6)], 0, RUST)          # underside
    for x, y in ((-1.2, -4.2), (6.2, -4.2)):
        m.box(x - 0.08, y - 0.08, 3.8, x + 0.08, y + 0.08, 5.0 if x < 0 else 5.6, col=DARK)
    return door


@home("battered_block")               # 03: sloped-wall block, two arched doors, stair up to the roof
def _h3(m):
    door = walls(m, -0.8, 0, 10.0, 7.0, 4.6, ("front", -2.2))
    for x in (-5.6, -0.2, 4.0):
        buttress(m, x, -3.5, 4.4)
    m.box(1.2, -3.55, 0.15, 3.0, -3.5, 2.8, col=RUST)                              # second (decor) door
    steps, rise, tread = 22, 0.2, 0.32                                              # walkable roof stair (0.2 / 0.32)
    for i in range(steps):
        if -3.4 + i * tread >= 3.5: break
        m.box(4.3, -3.4 + i * tread, 0.15 + i * rise, 5.6, 3.5, 0.15 + (i + 1) * rise, col=SAND2)
    m.box(4.2, -3.5, 0.15, 4.3, 3.5, 4.6, col=SAND)                                 # stair cheek wall
    m.box(-4.6, 3.2, 4.6, -4.45, 3.35, 7.0, col=DARK); m.box(-4.7, 3.15, 6.6, -4.35, 3.4, 6.75, mat=1)
    return door


@home("arch_compound")                # 04: walled court entered through a big arch, dome tower, cloth shade
def _h4(m):
    door = walls(m, 0.0, 0.0, 12.0, 9.0, 3.2, ("front", 0.0), col=SAND2)            # courtyard wall (open-roof court)
    walls(m, 3.6, 1.8, 4.4, 4.8, 5.0, ("front", 0.0))                               # tower room inside the court
    drum(m, 3.6, 1.8, 5.0, 5.6, 1.9, SAND); dome(m, 3.6, 1.8, 5.6, 1.9, SAND, band=RUST)
    for i in range(9):                                                               # arch over the gate
        a0, a1 = math.pi * i / 9, math.pi * (i + 1) / 9
        m.box(1.5 * math.cos(a1) - 0.01, -4.75, 3.0 + 1.0 * math.sin(a0), 1.5 * math.cos(a0) + 0.01, -4.3, 3.3 + 1.0 * math.sin(a0), col=SAND)
    m.quad([(-5.2, 3.6, 3.4), (-0.5, 3.6, 3.6), (-0.5, -2.4, 3.0), (-5.2, -2.4, 3.2)], 0, CLOTH)
    m.quad([(-5.2, -2.4, 3.2), (-0.5, -2.4, 3.0), (-0.5, 3.6, 3.6), (-5.2, 3.6, 3.4)], 0, CLOTH)
    return door


def build_desert_homes():
    coll = bpy.data.collections.get("K18_desert_homes") or bpy.data.collections.new("K18_desert_homes")
    if coll.name not in bpy.context.scene.collection.children: bpy.context.scene.collection.children.link(coll)
    for o in list(coll.objects): bpy.data.objects.remove(o, do_unlink=True)
    root = bpy.data.objects.new("shaddai_desert_homes", None); coll.objects.link(root)
    body = mat_body(); em = mat_emit("desert_door", (0.0, 1.0, 0.61), 2.0)
    out = {}
    for name, fn in HOMES.items():
        m = MB(); dx, dy = fn(m); o = m.finish("home_desert_" + name, [body, em], coll); o.parent = root; out[name] = o
        e = bpy.data.objects.new(f"door_desert_{name}", None); coll.objects.link(e); e.parent = o; e.location = (dx, dy - 0.6, 0.15)
    return root, coll, out
