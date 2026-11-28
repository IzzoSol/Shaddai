# SHADDAI Kit 19 - purposeful realm props (owner: "valuable, not randomly placed, protect fps"). Each prop is ONE mesh
# with <= 2 materials so the game can instance it (one draw call per prop type per realm). Placement is authored as
# POI layouts around each realm station (see k19 layouts in the diorama runner), not random scatter:
#   Emberfall: obsidian_spire (frames paths), rune_pad (interaction / teleport point, emissive rune ring), ember_vent
#              (heat hazard / boost spot, glowing mouth), lava_rock (river banks)
#   Swamp:     dead_tree (silhouettes at puddle fields), reed_clump (puddle edges), lily_pads (on puddles)
#   Desert:    sand_arch (gateway over a path), mesa (horizon landmark), hoodoo (path markers)
# Metres, origin on the ground, front = three +z (Blender -Y). Run after k1_tower.py is exec'd.
import bpy, math, random
from mathutils import Vector

def _hx(h): return srgb_to_lin((((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255))
OBS, OBS2, BASALT, EMBER, BARK, REED, LILY, SANDR, SANDR2 = (_hx(0x14121a), _hx(0x2a2533), _hx(0x3a3330), _hx(0xff5a14), _hx(0x3b2f26),
                                                             _hx(0x6a7a3a), _hx(0x2f6a3a), _hx(0xc9844f), _hx(0xe0a56a))
PROPS = {}
def prop(realm, name, glow):
    def deco(fn): PROPS[f"prop_{realm}_{name}"] = (realm, glow, fn); return fn
    return deco


def shard(m, base, h, r, lean, col, sides=5, seed=0, twist=0.0):
    """Faceted tapering crystal/spire from base (Vector) with a lean vector."""
    rng = random.Random(seed)
    ring0 = [Vector((math.cos(2 * math.pi * k / sides + twist) * r * rng.uniform(0.8, 1.15), math.sin(2 * math.pi * k / sides + twist) * r * rng.uniform(0.8, 1.15), 0)) for k in range(sides)]
    tip = base + Vector((lean.x, lean.y, h))
    mid = [base + p * 0.55 + Vector((lean.x * 0.55, lean.y * 0.55, h * 0.55)) for p in ring0]
    low = [base + p for p in ring0]
    for k in range(sides):
        j = (k + 1) % sides
        m.quad([tuple(low[k]), tuple(low[j]), tuple(mid[j]), tuple(mid[k])], 0, col)
        m.quad([tuple(mid[k]), tuple(mid[j]), tuple(tip)], 0, col)


def disc(m, c, r, z0, z1, col, mat=0, n=20):
    m.prism([(c.x + r * math.cos(2 * math.pi * k / n), c.y + r * math.sin(2 * math.pi * k / n)) for k in range(n)], z0, z1, mat, col, bottom=True)


def ring(m, c, r0, r1, z0, z1, col, mat, n=32, gaps=0):
    for k in range(n):
        if gaps and (k % (n // gaps)) == 0: continue
        a0, a1 = 2 * math.pi * k / n, 2 * math.pi * (k + 1) / n
        q = [(c.x + r1 * math.cos(a0), c.y + r1 * math.sin(a0)), (c.x + r1 * math.cos(a1), c.y + r1 * math.sin(a1)),
             (c.x + r0 * math.cos(a1), c.y + r0 * math.sin(a1)), (c.x + r0 * math.cos(a0), c.y + r0 * math.sin(a0))]
        m.prism(ccw(q), z0, z1, mat, col, bottom=False)


@prop("emberfall", "obsidian_spire", (1.0, 0.32, 0.05))
def _spire(m):
    o = Vector((0, 0, 0))
    shard(m, o, 14.0, 2.2, Vector((0.8, 0.3, 0)), OBS, 6, seed=1)
    shard(m, o + Vector((2.0, 1.0, 0)), 8.0, 1.3, Vector((1.4, 0.6, 0)), OBS2, 5, seed=2)
    shard(m, o + Vector((-1.6, 0.8, 0)), 6.0, 1.1, Vector((-1.2, 0.2, 0)), OBS, 5, seed=3)
    disc(m, o, 3.2, -0.2, 0.3, BASALT, n=10)
    m.box(-0.08, -2.0, 0.3, 0.08, -1.95, 6.0, mat=1)                                      # molten seam on the face


@prop("emberfall", "rune_pad", (1.0, 0.42, 0.08))
def _pad(m):
    o = Vector((0, 0, 0))
    disc(m, o, 4.2, -0.2, 0.25, BASALT, n=28)
    ring(m, o, 3.4, 3.75, 0.25, 0.3, None, 1, gaps=0)                                    # outer rune ring (glow)
    ring(m, o, 1.9, 2.1, 0.25, 0.3, None, 1, gaps=6)                                     # broken inner ring
    for k in range(8):                                                                   # rune ticks between the rings
        a = 2 * math.pi * k / 8; c = o + Vector((2.75 * math.cos(a), 2.75 * math.sin(a), 0))
        t = Vector((-math.sin(a), math.cos(a), 0)) * 0.35; n_ = Vector((math.cos(a), math.sin(a), 0)) * 0.08
        m.prism(ccw([tuple(c - t - n_)[:2], tuple(c + t - n_)[:2], tuple(c + t + n_)[:2], tuple(c - t + n_)[:2]]), 0.25, 0.3, 1)
    disc(m, o, 0.6, 0.25, 0.32, None, mat=1, n=12)                                        # centre sigil


@prop("emberfall", "ember_vent", (1.0, 0.35, 0.04))
def _vent(m):
    rings = [(0.0, 3.0), (1.2, 2.2), (2.4, 1.4), (2.9, 1.15)]
    pts = [[(r * math.cos(2 * math.pi * k / 14), r * math.sin(2 * math.pi * k / 14), z) for k in range(14)] for z, r in rings]
    for i in range(3):
        for k in range(14):
            j = (k + 1) % 14; f = m.quad([pts[i][k], pts[i][j], pts[i + 1][j], pts[i + 1][k]], 0, BASALT); f.smooth = True
    disc(m, Vector((0, 0, 0)), 0.95, 2.4, 2.75, None, mat=1, n=14)                         # glowing mouth
    ring(m, Vector((0, 0, 0)), 0.95, 1.15, 2.75, 2.9, OBS, 0, n=14)


@prop("emberfall", "lava_rock", (1.0, 0.3, 0.05))
def _lrock(m):
    for i, (x, y, s) in enumerate(((0, 0, 1.6), (1.8, 0.6, 1.0), (-1.4, 0.9, 0.8))):
        shard(m, Vector((x, y, -0.3)), s * 1.4, s, Vector((0.1, 0.0, 0)), BASALT, 6, seed=10 + i)
    m.box(-0.6, -1.65, 0.1, 0.9, -1.6, 0.18, mat=1)                                        # cooling seam


@prop("swamp", "dead_tree", None)
def _tree(m):
    rng = random.Random(7)
    def branch(p, d, L, r, depth):
        q = p + d * L
        shard_seg(m, p, q, r, r * 0.65, BARK)
        if depth == 0: return
        for k in range(2 if depth > 1 else 3):
            nd = (d + Vector((rng.uniform(-0.9, 0.9), rng.uniform(-0.9, 0.9), rng.uniform(-0.1, 0.4)))).normalized()
            branch(q, nd, L * 0.62, r * 0.6, depth - 1)
    branch(Vector((0, 0, -0.2)), Vector((0.1, 0.05, 1)).normalized(), 4.5, 0.38, 3)
    for k in range(5):                                                                     # root flare
        a = 2 * math.pi * k / 5; shard_seg(m, Vector((0, 0, 0.5)), Vector((1.4 * math.cos(a), 1.4 * math.sin(a), -0.2)), 0.22, 0.08, BARK)


def shard_seg(m, a, b, r0, r1, col, n=6):
    ax = (b - a); L = ax.length; ax.normalize()
    up = Vector((0, 0, 1)) if abs(ax.z) < 0.9 else Vector((1, 0, 0)); u = ax.cross(up).normalized(); v = ax.cross(u)
    A = [a + (u * math.cos(2 * math.pi * k / n) + v * math.sin(2 * math.pi * k / n)) * r0 for k in range(n)]
    B = [b + (u * math.cos(2 * math.pi * k / n) + v * math.sin(2 * math.pi * k / n)) * r1 for k in range(n)]
    for k in range(n):
        j = (k + 1) % n; m.quad([tuple(A[k]), tuple(A[j]), tuple(B[j]), tuple(B[k])], 0, col)
    for k in range(n): m.quad([tuple(b), tuple(B[k]), tuple(B[(k + 1) % n])], 0, col)


@prop("swamp", "reed_clump", None)
def _reeds(m):
    rng = random.Random(11)
    for i in range(14):
        a = rng.uniform(0, 2 * math.pi); r = rng.uniform(0, 0.9); h = rng.uniform(1.2, 2.2)
        base = Vector((r * math.cos(a), r * math.sin(a), 0)); tip = base + Vector((rng.uniform(-0.3, 0.3), rng.uniform(-0.3, 0.3), h))
        side = Vector((0.04, 0, 0))
        m.quad([tuple(base - side), tuple(base + side), tuple(tip)], 0, REED); m.quad([tuple(base + side), tuple(base - side), tuple(tip)], 0, REED)
        if i % 3 == 0: shard_seg(m, tip - Vector((0, 0, 0.25)), tip, 0.05, 0.04, BARK, n=5)  # cattail heads


@prop("swamp", "lily_pads", (0.95, 0.8, 1.0))
def _lily(m):
    rng = random.Random(5)
    for i in range(9):
        c = Vector((rng.uniform(-2.2, 2.2), rng.uniform(-2.2, 2.2), 0.02)); r = rng.uniform(0.25, 0.5)
        pts = [(c.x + r * math.cos(a), c.y + r * math.sin(a)) for a in [0.4 + 2 * math.pi * k / 10 * 0.92 for k in range(10)]] + [(c.x, c.y)]
        m.prism(ccw(pts), 0.0, 0.03, 0, LILY, bottom=False)
        if i % 3 == 0: disc(m, c + Vector((0.05, 0.05, 0)), 0.09, 0.03, 0.12, None, mat=1, n=8)   # glowing blossom


@prop("desert", "sand_arch", None)
def _arch(m):
    n = 12; R, w = 6.0, 1.6
    path = [(R * math.cos(math.pi * k / n), 0.4 + R * 0.9 * math.sin(math.pi * k / n)) for k in range(n + 1)]
    for i in range(n):
        (x0, z0), (x1, z1) = path[i], path[i + 1]
        th = w * (1.25 - 0.35 * math.sin(math.pi * (i + 0.5) / n))
        q = [(x0 - th * 0.5 * math.cos(math.pi * i / n), z0 - th * 0.5 * math.sin(math.pi * i / n)), (x1 - th * 0.5 * math.cos(math.pi * (i + 1) / n), z1 - th * 0.5 * math.sin(math.pi * (i + 1) / n)),
             (x1 + th * 0.5 * math.cos(math.pi * (i + 1) / n), z1 + th * 0.5 * math.sin(math.pi * (i + 1) / n)), (x0 + th * 0.5 * math.cos(math.pi * i / n), z0 + th * 0.5 * math.sin(math.pi * i / n))]
        m.profile_y(ccw(q), -1.2, 1.2, 0, SANDR if i % 2 else SANDR2)
    for sx in (-1, 1): shard(m, Vector((sx * R, 0, -0.3)), 1.8, 1.9, Vector((0, 0, 0)), SANDR, 7, seed=20 + sx)


@prop("desert", "mesa", None)
def _mesa(m):
    for i, (z0, z1, r) in enumerate(((0, 6, 14), (6, 11, 11.5), (11, 15, 9.5))):
        rng = random.Random(30 + i)
        pts = [(r * rng.uniform(0.85, 1.1) * math.cos(2 * math.pi * k / 11), r * rng.uniform(0.85, 1.1) * math.sin(2 * math.pi * k / 11)) for k in range(11)]
        m.prism(pts, z0, z1, 0, [SANDR, SANDR2, SANDR][i], bottom=(i == 0))


@prop("desert", "hoodoo", None)
def _hoodoo(m):
    for i, (z, r) in enumerate(((0, 1.2), (1.6, 0.8), (3.0, 1.0), (4.2, 0.6))):
        disc(m, Vector((0.1 * i, 0.05 * i, 0)), r, z, z + 1.6, [SANDR, SANDR2][i % 2], n=9)
    disc(m, Vector((0.35, 0.15, 0)), 1.3, 5.8, 6.3, SANDR2, n=9)                             # cap stone



MOSS, MOSS2, STONE_G = _hx(0x6fb04a), _hx(0x8fc85a), _hx(0xa8b394)


@prop("swamp", "moss_pillar", None)
def _mpillar(m):
    """Stacked weathered stone drums, flared base + capital, moss caps on every ledge (ref: mossy pillar swamp)."""
    rng = random.Random(41)
    prof = [(0.0, 4.2), (0.8, 3.6), (1.6, 3.0), (3.0, 2.4), (5.0, 2.1), (7.0, 2.2), (8.6, 2.7), (9.6, 3.4), (10.4, 4.0)]
    for i in range(len(prof) - 1):
        (z0, r0), (z1, r1) = prof[i], prof[i + 1]
        n = 10
        A = [(r0 * rng.uniform(0.92, 1.05) * math.cos(2 * math.pi * k / n), r0 * rng.uniform(0.92, 1.05) * math.sin(2 * math.pi * k / n)) for k in range(n)]
        m.prism([(x * min(r0, r1) / r0, y * min(r0, r1) / r0) for x, y in A], z0, z1, 0, STONE_G if i % 2 else _hx(0xbac4a6), bottom=(i == 0))
        m.prism([(x * 1.04, y * 1.04) for x, y in A], z1 - 0.05, z1 + 0.18, 0, MOSS if i % 2 else MOSS2, bottom=True)   # moss ledge
    for k in range(7):                                                                     # hanging vines from the capital
        a = 2 * math.pi * k / 7 + 0.3; r = 3.8; L = rng.uniform(1.5, 3.2)
        x, y = r * math.cos(a), r * math.sin(a)
        m.box(x - 0.05, y - 0.05, 10.4 - L, x + 0.05, y + 0.05, 10.4, col=MOSS)


@prop("swamp", "glow_mushrooms", (0.75, 1.0, 0.95))
def _gmush(m):
    rng = random.Random(9)
    for i in range(7):
        a = rng.uniform(0, 2 * math.pi); r = rng.uniform(0, 0.8); h = rng.uniform(0.25, 0.7)
        c = Vector((r * math.cos(a), r * math.sin(a), 0))
        shard_seg(m, c, c + Vector((0, 0, h)), 0.035, 0.03, _hx(0xdfe8dc), n=6)
        cr = h * 0.45; rings = []
        for t in range(4):
            ph = math.pi / 2 * t / 3
            rings.append([(c.x + cr * math.cos(ph) * math.cos(2 * math.pi * k / 10), c.y + cr * math.cos(ph) * math.sin(2 * math.pi * k / 10), c.z + h + cr * 0.6 * math.sin(ph)) for k in range(10)])
        for t in range(3):
            for k in range(10):
                j = (k + 1) % 10; m.quad([rings[t][k], rings[t][j], rings[t + 1][j], rings[t + 1][k]], 1, None)
        for k in range(10): m.quad([(c.x, c.y, c.z + h), rings[0][(k + 1) % 10], rings[0][k]], 1, None)


def build_props():
    coll = bpy.data.collections.get("K19_realm_props") or bpy.data.collections.new("K19_realm_props")
    if coll.name not in bpy.context.scene.collection.children: bpy.context.scene.collection.children.link(coll)
    for o in list(coll.objects): bpy.data.objects.remove(o, do_unlink=True)
    root = bpy.data.objects.new("shaddai_realm_props", None); coll.objects.link(root)
    body = mat_body(); out = {}
    for name, (realm, glow, fn) in PROPS.items():
        m = MB(); fn(m)
        em = mat_emit(name, glow or (1, 1, 1), 4 if glow else 0.0)                    # one glow material per prop
        o = m.finish(name, [body, em], coll); o.parent = root; out[name] = o
    return root, coll, out
