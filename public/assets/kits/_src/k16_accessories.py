# SHADDAI Kit 16 - agent accessories (owner refs: streetwear sheets - stained-glass cargo, red/orange layered cloak).
# Rigid items that ride one bone of the shared Meshy agent rig (24 joints: Hips Spine Spine01 Spine02 neck Head
# head_end LeftForeArm LeftHand ...). Authored against NEXUS.glb in bind pose (head top 1.78 m, Head joint 1.583 m,
# face toward Blender -Y = three +z). Each item: node acc_<slot>_<name>, origin at its bone joint, glTF extras
# {bone, slot, ref_head_m}; code attaches with bone.attach() at bind pose and scales by agent head size / ref_head_m.
# Run inside Blender 5.x after k1_tower.py AND k6_race.py are exec'd (reuses MB, mat_body, mat_emit, band, ccw).
import bpy, math
from mathutils import Vector, Matrix

def _hx(h): return srgb_to_lin((((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255))
BLACK, GOLD, WHITE, EMB1, EMB2, PRI1, PRI2, TECH = (_hx(0x16171a), _hx(0xd4af37), _hx(0xe9e6df), _hx(0xd62a1e),
                                                    _hx(0xff8a1f), _hx(0xc2187a), _hx(0xffb347), _hx(0x2a3038))
# bind-pose joints of the reference rig (metres, Blender world)
J = {"Head": Vector((-0.005, -0.07, 1.583)), "neck": Vector((-0.003, -0.059, 1.498)), "Spine02": Vector((0.001, -0.011, 1.184)),
     "Hips": Vector((0.0, -0.002, 1.063)), "LeftForeArm": Vector((0.27, 0.019, 1.172)), "LeftHand": Vector((0.411, 0.073, 0.95)),
     "RightForeArm": Vector((-0.255, 0.0, 1.15)), "RightHand": Vector((-0.394, -0.01, 0.91))}
REF_HEAD = 0.196                      # Head -> head_end on the reference rig
SKULL = Vector((0.0, -0.085, 1.64)); SKULL_R = 0.118      # tuned from the NEXUS fit render (visor on the eyes, cap on the skull)


def ring_pts(c, axis, r, n=20, rx=None):
    """Points of a circle centred c, perpendicular to axis."""
    axis = axis.normalized(); up = Vector((0, 0, 1)) if abs(axis.z) < 0.9 else Vector((1, 0, 0))
    u = axis.cross(up).normalized(); v = axis.cross(u).normalized(); rx = rx or r
    return [c + u * (rx * math.cos(2 * math.pi * k / n)) + v * (r * math.sin(2 * math.pi * k / n)) for k in range(n)]


def tube(m, ringA, ringB, mat, col, smooth=True):
    n = len(ringA)
    for k in range(n):
        j = (k + 1) % n; f = m.quad([tuple(ringA[k]), tuple(ringA[j]), tuple(ringB[j]), tuple(ringB[k])], mat, col); f.smooth = smooth


def torus(m, c, axis, R, r, mat, col, n=24, nr=8):
    axis = axis.normalized(); up = Vector((0, 0, 1)) if abs(axis.z) < 0.9 else Vector((1, 0, 0))
    u = axis.cross(up).normalized(); v = axis.cross(u).normalized()
    rings = []
    for i in range(n):
        a = 2 * math.pi * i / n; d = u * math.cos(a) + v * math.sin(a); cc = c + d * R
        rings.append([cc + d * (r * math.cos(2 * math.pi * k / nr)) + axis * (r * math.sin(2 * math.pi * k / nr)) for k in range(nr)])
    for i in range(n):
        tube(m, rings[i], rings[(i + 1) % n], mat, col)


def dome(m, c, rx, ry, rz, col, mat=0, rows=6, n=20, flat_below=0.0):
    rings = []
    for i in range(rows + 1):
        t = math.pi / 2 * i / rows
        rings.append([Vector((c.x + rx * math.cos(t) * math.cos(2 * math.pi * k / n), c.y + ry * math.cos(t) * math.sin(2 * math.pi * k / n), c.z + rz * math.sin(t))) for k in range(n)])
    for i in range(rows):
        tube(m, rings[i], rings[i + 1], mat, col)
    if flat_below >= 0:
        for k in range(n):
            m.quad([tuple(c), tuple(rings[0][(k + 1) % n]), tuple(rings[0][k])], mat, col)


ITEMS = {}
def item(slot, name, bone):
    def deco(fn): ITEMS[f"acc_{slot}_{name}"] = (slot, bone, fn); return fn
    return deco


@item("head", "snapback", "Head")
def _cap(m, palette=(BLACK, GOLD)):
    a, b = palette
    dome(m, SKULL + Vector((0, 0, 0.02)), SKULL_R + 0.012, SKULL_R + 0.018, 0.105, a)
    brim = [Vector((x, SKULL.y - SKULL_R * 0.55 - 0.11 * math.cos(math.asin(max(-1, min(1, x / 0.115)))), SKULL.z + 0.02)) for x in [-0.115 + 0.23 * k / 10 for k in range(11)]]
    base = [Vector((x, SKULL.y - SKULL_R * 0.55, SKULL.z + 0.02)) for x in [-0.115 + 0.23 * k / 10 for k in range(11)]]
    for i in range(10):
        q = [brim[i], brim[i + 1], base[i + 1], base[i]]
        m.quad([tuple(p + Vector((0, 0, 0.012))) for p in q][::-1], 0, a); m.quad([tuple(p) for p in q], 0, a)
        m.quad([tuple(brim[i]), tuple(brim[i] + Vector((0, 0, 0.012))), tuple(brim[i + 1] + Vector((0, 0, 0.012))), tuple(brim[i + 1])], 1, b)
    torus(m, SKULL + Vector((0, 0, 0.12)), Vector((0, 0, 1)), 0.012, 0.008, 0, b, n=10, nr=6)       # button


@item("head", "visor", "Head")
def _visor(m, palette=(BLACK, GOLD)):
    c = SKULL + Vector((0, 0, -0.025)); n = 16
    pts_o = [Vector((c.x + (SKULL_R + 0.022) * math.cos(a), c.y - (SKULL_R + 0.03) * math.sin(a), 0)) for a in [math.radians(20 + 140 * k / n) for k in range(n + 1)]]
    for i in range(n):
        p0, p1 = pts_o[i], pts_o[i + 1]
        q = [(p0.x, p0.y, c.z - 0.022), (p1.x, p1.y, c.z - 0.022), (p1.x, p1.y, c.z + 0.025), (p0.x, p0.y, c.z + 0.025)]
        m.quad(q[::-1], 1, palette[0]); m.quad([(x * 0.97, y * 0.97 + c.y * 0.03, z) for x, y, z in q], 0, palette[0])
    for sx in (-1, 1):                                                                     # temple arms
        m.box(sx * (SKULL_R + 0.02) - 0.006, c.y - 0.02, c.z - 0.006, sx * (SKULL_R + 0.02) + 0.006, c.y + 0.1, c.z + 0.006, col=palette[1])


@item("head", "halo", "Head")
def _halo(m, palette=(BLACK, GOLD)):
    torus(m, SKULL + Vector((0, 0.02, 0.2)), Vector((0, 0.25, 1)), 0.13, 0.009, 1, palette[1], n=32, nr=6)


@item("head", "headphones", "Head")
def _phones(m, palette=(TECH, GOLD)):
    for sx in (-1, 1):
        c = Vector((sx * (SKULL_R + 0.015), SKULL.y + 0.01, SKULL.z - 0.01))
        cup_o = ring_pts(c, Vector((1, 0, 0)), 0.055, 16); cup_i = ring_pts(c + Vector((sx * 0.035, 0, 0)), Vector((1, 0, 0)), 0.045, 16)
        tube(m, cup_o, cup_i, 0, palette[0])
        cap = ring_pts(c + Vector((sx * 0.036, 0, 0)), Vector((1, 0, 0)), 0.03, 16)
        for k in range(16): m.quad([tuple(c + Vector((sx * 0.037, 0, 0))), tuple(cap[(k + 1) % 16]), tuple(cap[k])][:: (1 if sx > 0 else -1)], 1, palette[1])
    arc = [Vector((math.cos(math.pi * k / 14) * (SKULL_R + 0.02), SKULL.y + 0.01, SKULL.z + math.sin(math.pi * k / 14) * (SKULL_R + 0.03))) for k in range(15)]
    for i in range(14):
        a, b = arc[i], arc[i + 1]
        m.quad([(a.x, a.y - 0.018, a.z), (b.x, b.y - 0.018, b.z), (b.x, b.y + 0.018, b.z), (a.x, a.y + 0.018, a.z)][::-1], 0, palette[0])


@item("neck", "chain", "neck")
def _chain(m, palette=(BLACK, GOLD)):
    pts = []
    for k in range(28):                                                                   # drooping loop: back high, front low
        a = 2 * math.pi * k / 28; drop = 0.12 * max(0, -math.sin(a)) ** 1.6
        pts.append(Vector((0.085 * math.cos(a), -0.062 + 0.075 * math.sin(a) - drop * 0.35, 1.47 - drop)))
    for k in range(28):                                                                   # alternating links (flat / upright)
        tang = pts[(k + 1) % 28] - pts[k - 1]
        axis = tang.cross(Vector((0, 0, 1))) if k % 2 == 0 else tang
        torus(m, pts[k], axis, 0.007, 0.0028, 0, palette[1], n=6, nr=4)
    low = min(pts, key=lambda p: p.z)
    gem = [low + Vector((0, -0.008, -0.03)) + Vector((0.022 * math.cos(2 * math.pi * k / 6), 0, 0.03 * math.sin(2 * math.pi * k / 6))) for k in range(6)]
    for k in range(6):
        m.quad([tuple(low + Vector((0, -0.02, -0.03))), tuple(gem[k]), tuple(gem[(k + 1) % 6])], 1, palette[1])
        m.quad([tuple(low + Vector((0, 0.002, -0.03))), tuple(gem[(k + 1) % 6]), tuple(gem[k])], 0, palette[1])


@item("neck", "cowl", "neck")
def _cowl(m, palette=(EMB1, EMB2)):
    rings = []
    for i, (z, r, ry) in enumerate(((1.44, 0.13, 0.11), (1.47, 0.118, 0.1), (1.51, 0.1, 0.088), (1.55, 0.088, 0.078))):
        rings.append([Vector((r * math.cos(2 * math.pi * k / 20), -0.06 + ry * math.sin(2 * math.pi * k / 20), z - 0.03 * max(0, -math.sin(2 * math.pi * k / 20)))) for k in range(20)])
    for i in range(3): tube(m, rings[i], rings[i + 1], 0, [palette[0], palette[1], palette[0]][i])
    inner = [[p + (Vector((0, -0.06, p.z)) - p) * 0.12 for p in R] for R in rings]
    for i in range(3): tube(m, inner[i + 1], inner[i], 0, palette[0])


@item("back", "backpack", "Spine02")
def _pack(m, palette=(TECH, GOLD)):
    m.box(-0.13, 0.1, 1.17, 0.13, 0.25, 1.45, col=palette[0])
    m.box(-0.12, 0.25, 1.2, 0.12, 0.27, 1.42, col=_hx(0x3a424c))
    m.box(-0.1, 0.27, 1.38, 0.1, 0.275, 1.4, mat=1)
    for sx in (-1, 1):
        m.box(sx * 0.09 - 0.02, -0.02, 1.2, sx * 0.09 + 0.02, 0.1, 1.46, col=BLACK)          # straps over the shoulders
        m.box(sx * 0.15 - 0.02, 0.12, 1.2, sx * 0.15 + 0.02, 0.22, 1.32, col=palette[1])   # side canisters


def _cape(m, a, b):
    top = [Vector((0.2 * math.cos(math.pi * k / 12), 0.08 + 0.06 * math.sin(math.pi * k / 12), 1.47)) for k in range(13)]
    bot = [Vector((0.34 * math.cos(math.pi * k / 12), 0.22 + 0.12 * math.sin(math.pi * k / 12), 0.86 + 0.06 * math.sin(3 * math.pi * k / 12))) for k in range(13)]
    mid = [(t + bb) * 0.5 + Vector((0, 0.03, 0)) for t, bb in zip(top, bot)]
    for row, (R0, R1, c) in enumerate(((top, mid, a), (mid, bot, b))):
        for k in range(12):
            q = [R0[k], R0[k + 1], R1[k + 1], R1[k]]
            m.quad([tuple(p) for p in q], 0, c); m.quad([tuple(p + Vector((0, -0.006, 0))) for p in q][::-1], 0, c)
    for k in range(12):
        m.quad([tuple(bot[k]), tuple(bot[k + 1]), tuple(bot[k + 1] + Vector((0, 0, 0.02))), tuple(bot[k] + Vector((0, 0, 0.02)))], 1, b)


@item("back", "cape_ember", "Spine02")
def _cape_e(m, palette=None): _cape(m, EMB1, EMB2)


@item("back", "cape_prism", "Spine02")
def _cape_p(m, palette=None): _cape(m, PRI1, PRI2)


def _bangles(m, side, palette):
    fa, hd = J[side + "ForeArm"], J[side + "Hand"]; ax = hd - fa
    for k, t in enumerate((0.74, 0.8, 0.86)):
        torus(m, fa + ax * t, ax, 0.042 - 0.003 * k, 0.006, 0, palette[1], n=16, nr=5)


@item("wrist", "bangles_L", "LeftForeArm")
def _bl(m, palette=(BLACK, GOLD)): _bangles(m, "Left", palette)


@item("wrist", "bangles_R", "RightForeArm")
def _br(m, palette=(BLACK, GOLD)): _bangles(m, "Right", palette)


@item("wrist", "holo_band", "LeftForeArm")
def _holo(m, palette=(TECH, GOLD)):
    fa, hd = J["LeftForeArm"], J["LeftHand"]; ax = (hd - fa); c = fa + ax * 0.55
    tube(m, ring_pts(c - ax * 0.12, ax, 0.05, 14), ring_pts(c + ax * 0.12, ax, 0.046, 14), 0, palette[0])
    out = Vector((1, 0, 0)).cross(ax).normalized() * -1
    pts = [c + out * 0.052 + ax.normalized() * dz + Vector((dx, 0, 0)) for dz, dx in ((-0.04, -0.025), (-0.04, 0.025), (0.04, 0.025), (0.04, -0.025))]
    m.quad([tuple(p) for p in pts], 1, palette[1])


@item("waist", "utility_belt", "Hips")
def _belt(m, palette=(BLACK, GOLD)):
    c = Vector((0, -0.005, 1.06))
    tube(m, ring_pts(c - Vector((0, 0, 0.03)), Vector((0, 0, 1)), 0.13, 24, rx=0.175), ring_pts(c + Vector((0, 0, 0.03)), Vector((0, 0, 1)), 0.13, 24, rx=0.175), 0, palette[0])
    m.box(-0.035, -0.142, 1.035, 0.035, -0.128, 1.085, col=palette[1])                    # buckle
    m.box(-0.02, -0.146, 1.05, 0.02, -0.142, 1.07, mat=1)
    for sx in (-1, 1):
        m.box(sx * 0.16 - 0.035, -0.06, 0.98, sx * 0.16 + 0.035, 0.02, 1.07, col=_hx(0x3a3d42))   # pouches
    m.box(0.09, -0.12, 0.8, 0.11, -0.105, 1.03, col=WHITE)                                  # hanging strap (ref)


def build_accessories():
    coll = bpy.data.collections.get("K16_accessories") or bpy.data.collections.new("K16_accessories")
    if coll.name not in bpy.context.scene.collection.children: bpy.context.scene.collection.children.link(coll)
    for o in list(coll.objects): bpy.data.objects.remove(o, do_unlink=True)
    root = bpy.data.objects.new("shaddai_accessories_kit", None); coll.objects.link(root)
    body = mat_body(); em = mat_emit("acc_glow", PAL["gold"], 4)
    out = {}
    for name, (slot, bone, fn) in ITEMS.items():
        m = MB(); fn(m)
        o = m.finish(name, [body, em], coll)
        piv = J[bone]                                                     # origin at the bone joint
        o.data.transform(Matrix.Translation(-piv)); o.location = piv
        o["bone"] = bone; o["slot"] = slot; o["ref_head_m"] = REF_HEAD
        o.parent = root; out[name] = o
    return root, coll, out
