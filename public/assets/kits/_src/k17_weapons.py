# SHADDAI Kit 17 - agent signature weapons + energy orbs (owner refs: rune warhammer, quill feather blade, plasma
# katana, violet orb staff, cyan / gold / violet energy orbs). Same contract as K16 accessories: node acc_hand_<name>,
# origin at its bone joint on the reference rig (NEXUS bind pose), extras {bone, slot, ref_head_m}; equip with
# world-agent-gear.js. Weapons ride RightHand (grip at the joint, blade forward = -Y = three +z, tilted down a little);
# orbs float above the LeftHand palm. Run after k1_tower.py, k6_race.py AND k16_accessories.py are exec'd.
import bpy, math
from mathutils import Vector, Matrix

RH, LH = J["RightHand"], J["LeftHand"]
GRIP = RH + Vector((0.02, -0.03, -0.09))          # in the fingers of the A-pose hand (tuned on the NEXUS fit render)
FWD = Vector((0.0, -1.0, -0.25)).normalized()      # blade direction (forward, slightly down)
IRON, RUST, LEATH, BRASS = _hx(0x55575c), _hx(0x7a4a34), _hx(0x6b4a30), _hx(0xb08a3e)
WEAPONS = {}
def weapon(name, bone="RightHand"):
    def deco(fn): WEAPONS[f"acc_hand_{name}"] = ("hand", bone, fn); return fn
    return deco


def _frame(axis):
    a = axis.normalized(); up = Vector((0, 0, 1)) if abs(a.z) < 0.9 else Vector((1, 0, 0))
    u = a.cross(up).normalized(); v = a.cross(u).normalized(); return a, u, v


def shaft(m, p0, p1, r, col, n=10, mat=0):
    a, u, v = _frame(p1 - p0)
    R0 = [p0 + (u * math.cos(2 * math.pi * k / n) + v * math.sin(2 * math.pi * k / n)) * r for k in range(n)]
    R1 = [p1 + (u * math.cos(2 * math.pi * k / n) + v * math.sin(2 * math.pi * k / n)) * r for k in range(n)]
    tube(m, R0, R1, mat, col)
    for c, R, rev in ((p0, R0, True), (p1, R1, False)):
        for k in range(n):
            q = [tuple(c), tuple(R[(k + 1) % n]), tuple(R[k])]
            m.quad(q if rev else q[::-1], mat, col)


def blade(m, base, axis, length, w0, w1, t, col, mat, curve=0.0, steps=10):
    """Flat blade from base along axis; widths taper w0 -> w1 -> point; optional curve (katana) toward +up."""
    a, u, v = _frame(axis)                        # u = flat side, v = edge direction (up/down)
    pts_top, pts_bot = [], []
    for i in range(steps + 1):
        s = i / steps; c = base + a * (length * s) + v * (curve * length * s * s)
        w = (w0 + (w1 - w0) * s) * (1 - s ** 6)
        pts_top.append(c + v * w * 0.5); pts_bot.append(c - v * w * 0.5)
    for i in range(steps):
        for side in (-1, 1):
            off = u * (t * 0.5 * side)
            q = [pts_top[i] + off, pts_top[i + 1] + off, pts_bot[i + 1] + off, pts_bot[i] + off]
            m.quad([tuple(p) for p in (q if side > 0 else q[::-1])], mat, col)
        m.quad([tuple(pts_top[i] - u * t / 2), tuple(pts_top[i + 1] - u * t / 2), tuple(pts_top[i + 1] + u * t / 2), tuple(pts_top[i] + u * t / 2)], mat, col)
        m.quad([tuple(pts_bot[i] + u * t / 2), tuple(pts_bot[i + 1] + u * t / 2), tuple(pts_bot[i + 1] - u * t / 2), tuple(pts_bot[i] - u * t / 2)], mat, col)


@weapon("rune_hammer")                                   # PIKADON: rusted iron head, glowing crimson runes, spiked pommel
def _hammer(m):
    back = GRIP - FWD * 0.32; head_c = GRIP + FWD * 0.62
    shaft(m, back, head_c, 0.022, LEATH, 10)
    for t in (0.0, 0.32, 0.55):                          # iron bands
        p = back + (head_c - back) * t; shaft(m, p - FWD * 0.02, p + FWD * 0.02, 0.03, IRON, 10)
    torus(m, back - FWD * 0.04, FWD, 0.03, 0.022, 0, IRON, n=10, nr=6)
    a, u, v = _frame(FWD)
    hw, hh, hd = 0.14, 0.085, 0.085                      # head: long axis across (u)
    corners = [head_c + u * sx * hw + v * sy * hh + a * sz * hd for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)]
    def C(sx, sy, sz): return tuple(head_c + u * sx * hw + v * sy * hh + a * sz * hd)
    for f in (((-1, -1, -1), (1, -1, -1), (1, 1, -1), (-1, 1, -1)), ((-1, -1, 1), (-1, 1, 1), (1, 1, 1), (1, -1, 1)),
              ((-1, -1, -1), (-1, 1, -1), (-1, 1, 1), (-1, -1, 1)), ((1, -1, -1), (1, -1, 1), (1, 1, 1), (1, 1, -1)),
              ((-1, -1, -1), (-1, -1, 1), (1, -1, 1), (1, -1, -1)), ((-1, 1, -1), (1, 1, -1), (1, 1, 1), (-1, 1, 1))):
        m.quad([C(*p) for p in f], 0, RUST)
    for sx in (-1, 1):                                   # glowing rune plates on both striking faces
        c = head_c + u * sx * (hw + 0.002)
        q = [c + v * 0.055 + a * 0.055, c + v * 0.055 - a * 0.055, c - v * 0.055 - a * 0.055, c - v * 0.055 + a * 0.055]
        m.quad([tuple(p) for p in (q if sx > 0 else q[::-1])], 1, _hx(0xff3b2a))
    for k in range(6):                                   # pommel spikes
        d = (u * math.cos(k * math.pi / 3) + v * math.sin(k * math.pi / 3))
        shaft(m, back - FWD * 0.04, back - FWD * 0.04 + d * 0.06, 0.006, IRON, 6)


@weapon("quill_blade")                                   # QUILL: feather-shaped blade, gold glyph edge
def _quill(m):
    shaft(m, GRIP - FWD * 0.12, GRIP + FWD * 0.1, 0.016, BRASS, 10)
    torus(m, GRIP + FWD * 0.1, FWD, 0.03, 0.008, 0, BRASS, n=12, nr=5)
    blade(m, GRIP + FWD * 0.1, FWD, 0.82, 0.08, 0.13, 0.012, _hx(0x2a2622), 0, curve=0.06)
    a, u, v = _frame(FWD)
    for i in range(7):                                   # glowing glyph strip along the spine
        p = GRIP + FWD * (0.22 + i * 0.08) + v * (0.06 * 0.06 * (i / 7))
        for side in (-1, 1):
            q = [p + u * 0.0065 * side + v * 0.012, p + u * 0.0065 * side + a * 0.05 + v * 0.012, p + u * 0.0065 * side + a * 0.05 - v * 0.004, p + u * 0.0065 * side - v * 0.004]
            m.quad([tuple(x) for x in (q if side > 0 else q[::-1])], 1, BRASS)
    shaft(m, GRIP - FWD * 0.12, GRIP - FWD * 0.2, 0.006, BRASS, 6)        # nib tip pommel


@weapon("plasma_katana")                                 # TURTLE: teal energy blade, gold tsuba, diamond-wrap grip
def _katana(m):
    shaft(m, GRIP - FWD * 0.16, GRIP + FWD * 0.1, 0.017, _hx(0x0f1412), 10)
    for k in range(6):
        p = GRIP - FWD * 0.14 + FWD * (k * 0.045); shaft(m, p, p + FWD * 0.012, 0.019, _hx(0x14c8b0), 8)
    shaft(m, GRIP - FWD * 0.19, GRIP - FWD * 0.16, 0.024, BRASS, 10)
    torus(m, GRIP + FWD * 0.105, FWD, 0.045, 0.01, 0, BRASS, n=12, nr=5)
    blade(m, GRIP + FWD * 0.12, FWD, 0.85, 0.036, 0.03, 0.008, (0, 0, 0), 1, curve=0.07)


@weapon("orb_staff")                                     # ORACLE: tall staff, crescent cradle, violet orb
def _staff(m):
    up = Vector((0, -0.12, 1)).normalized()
    top = GRIP + up * 1.05; bot = GRIP - up * 0.55
    shaft(m, bot, top, 0.018, _hx(0x2a1f38), 10)
    for t in (0.25, 0.6):
        p = bot + (top - bot) * t; shaft(m, p, p + up * 0.03, 0.024, BRASS, 10)
    c = top + up * 0.11
    arc = [c + Vector((0.11 * math.cos(math.pi * (0.1 + 0.8 * k / 10)), 0, -0.11 * math.sin(math.pi * (0.1 + 0.8 * k / 10)) + 0.0)) for k in range(11)]
    for i in range(10): shaft(m, arc[i], arc[i + 1], 0.01, BRASS, 6)
    orb(m, c, 0.075, _hx(0x9b59f5))


def orb(m, c, r, col, shards=10):
    n, rows = 16, 8
    rings = [[c + Vector((r * math.cos(t) * math.cos(2 * math.pi * k / n), r * math.cos(t) * math.sin(2 * math.pi * k / n), r * math.sin(t))) for k in range(n)]
             for t in [-math.pi / 2 + math.pi * i / rows for i in range(rows + 1)]]
    for i in range(rows): tube(m, rings[i], rings[i + 1], 1, col)
    for k in range(shards):                              # crystal shards bursting outward
        a = 2 * math.pi * k / shards; e = 0.6 * math.sin(3 * a)
        d = Vector((math.cos(a) * math.cos(e), math.sin(a) * math.cos(e), math.sin(e))).normalized()
        b = c + d * r * 1.15; tip = c + d * r * 1.9
        side = d.cross(Vector((0, 0, 1))).normalized() * r * 0.12 if abs(d.z) < 0.95 else Vector((r * 0.12, 0, 0))
        m.quad([tuple(b - side), tuple(b + side), tuple(tip)], 1, col); m.quad([tuple(b + side), tuple(b - side), tuple(tip)], 1, col)


for _nm, _col in (("orb_cyan", 0x27e0ff), ("orb_gold", 0xe8c45c), ("orb_violet", 0x9b59f5), ("orb_crimson", 0xff3b5c)):
    def _mk(col):
        def fn(m): orb(m, LH + Vector((0.0, -0.08, 0.16)), 0.07, _hx(col), shards=12)
        return fn
    WEAPONS[f"acc_hand_{_nm}"] = ("orb", "LeftHand", _mk(_col))


def build_weapons():
    coll = bpy.data.collections.get("K17_weapons") or bpy.data.collections.new("K17_weapons")
    if coll.name not in bpy.context.scene.collection.children: bpy.context.scene.collection.children.link(coll)
    for o in list(coll.objects): bpy.data.objects.remove(o, do_unlink=True)
    root = bpy.data.objects.new("shaddai_weapons_kit", None); coll.objects.link(root)
    body = mat_body(); out = {}
    for name, (slot, bone, fn) in WEAPONS.items():
        glow = {"rune_hammer": (1.0, 0.25, 0.15), "quill_blade": PAL["gold"], "plasma_katana": (0.1, 0.95, 0.85), "orb_staff": (0.6, 0.35, 0.96),
                "orb_cyan": PAL["cyan"], "orb_gold": PAL["gold"], "orb_violet": (0.6, 0.35, 0.96), "orb_crimson": (1.0, 0.23, 0.36)}[name[9:]]
        m = MB(); fn(m)
        o = m.finish(name, [body, mat_emit("wpn_" + name[9:], glow, 5)], coll)
        piv = J[bone]; o.data.transform(Matrix.Translation(-piv)); o.location = piv
        o["bone"] = bone; o["slot"] = slot; o["ref_head_m"] = REF_HEAD; o.parent = root; out[name] = o
    return root, coll, out
