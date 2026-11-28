# SHADDAI Kit 19b - more realm props (exec AFTER k19_realm_props.py into the same namespace; registers into PROPS).
#   ocean:      coral_cluster, reef_ruin, tube_wide_18m (+ glass skin node, owner ref: undersea transit tunnel)
#   meadow:     rune_arch (owner ref: broken floating rune arch + crystal pyramid; landmark / gate POI)
#   void:       rift_gate (portal ring + orbiting shards; travel / event POI)
#   arctic:     ice_spire
#   darkforest: rune_stone (glyph monolith pair framing a path; owner ref: rune cave)
import bpy, math, random
from mathutils import Vector

CORAL_A, CORAL_B, CORAL_C, RUIN, ICE, ICE2, VOIDS, MEADOW_ST = (_hx(0xff7aa0), _hx(0xffc060), _hx(0xc49bff), _hx(0x8fa3a0),
                                                                _hx(0xcfe9ff), _hx(0x9fd0f0), _hx(0x2a1f48), _hx(0x9a9686))


@prop("ocean", "coral_cluster", (0.35, 0.95, 1.0))
def _coral(m):
    rng = random.Random(21)
    def br(p, d, L, r, depth, col):
        q = p + d * L; shard_seg(m, p, q, r, r * 0.8, col, n=6)
        if depth == 0:
            disc(m, q, r * 0.9, q.z - 0.04, q.z + 0.08, None, mat=1, n=6); return
        for k in range(3 if depth > 1 else 2):
            nd = (d + Vector((rng.uniform(-0.9, 0.9), rng.uniform(-0.9, 0.9), 0.5))).normalized(); br(q, nd, L * 0.72, r * 0.78, depth - 1, col)
    def brain(c, r, col):                                                                   # domed brain coral with ridges
        rows, n = 5, 14
        rings = [[(c.x + r * math.cos(t) * math.cos(2 * math.pi * k / n), c.y + r * math.cos(t) * math.sin(2 * math.pi * k / n), c.z + r * 0.75 * math.sin(t)) for k in range(n)]
                 for t in [math.pi / 2 * i / rows for i in range(rows + 1)]]
        for i in range(rows):
            for k in range(n):
                j = (k + 1) % n; f = m.quad([rings[i][k], rings[i][j], rings[i + 1][j], rings[i + 1][k]], 0, col); f.smooth = True
    for i in range(12):
        c = Vector((rng.uniform(-3.0, 3.0), rng.uniform(-3.0, 3.0), 0)); col = [CORAL_A, CORAL_B, CORAL_C][i % 3]
        if i % 3 == 2: brain(c, rng.uniform(0.8, 1.3), col)
        else: br(c, Vector((0, 0, 1)), rng.uniform(0.9, 1.4), 0.22, 3, col)


@prop("ocean", "reef_ruin", None)
def _ruin(m):
    for x, h in ((-6, 7.0), (-2, 4.5), (2, 7.5), (6, 3.0)):
        disc(m, Vector((x, 0, 0)), 0.9, 0, 0.5, RUIN, n=10); disc(m, Vector((x, 0, 0)), 0.6, 0.5, h, RUIN, n=10)
        if h > 6: disc(m, Vector((x, 0, 0)), 0.95, h, h + 0.5, RUIN, n=10)
    m.box(-6.8, -0.8, 7.5, 2.8, 0.8, 8.4, col=RUIN)
    m.box(3.0, -0.8, 0, 9.0, 0.8, 0.9, col=RUIN)                                           # fallen lintel


@prop("ocean", "tube_wide_18m", (0.6, 0.95, 1.0))
def _tubew(m):
    R, L2 = 9.0, 9.0
    m.box(-R * 0.95, -L2, -0.6, R * 0.95, L2, 0, col=_hx(0x2a3038))
    for tx in (-4.0, 4.0):
        m.box(tx - 0.35, -L2, 0, tx + 0.35, L2, 0.32, col=_hx(0x111317), bottom=False)
        for rx in (-0.72, 0.72): m.box(tx + rx - 0.13, -L2, 0, tx + rx + 0.13, L2, 0.24, mat=1, bottom=False)
    m.box(-1.6, -L2, 0, 1.6, L2, 0.6, col=_hx(0x3a3d42))                                    # garden median planter
    rng = random.Random(4)
    for k in range(10):
        c = Vector((rng.uniform(-1.0, 1.0), -L2 + 0.9 + k * 1.8, 0.6)); r = rng.uniform(0.35, 0.6)
        disc(m, c, r, 0.6, 0.6 + r * 1.4, [_hx(0x2f8a4a), _hx(0x4fae5a), _hx(0x7a4fae)][k % 3], n=8)
    for y in (-L2 + 0.3, 0, L2 - 0.3):                                                       # arch ribs + light strip
        arc = [(R * math.cos(math.pi * k / 14), R * 0.85 * math.sin(math.pi * k / 14)) for k in range(15)]
        band(m, arc, 0.5, y - 0.25, y + 0.25, 0, _hx(0xd9dde2))
        band(m, [(x * 0.95, z * 0.95) for x, z in arc[4:11]], 0.1, y - 0.3, y - 0.24, 1)


@prop("meadow", "rune_arch", (0.35, 1.0, 0.85))
def _runearch(m):
    n, R, cz = 16, 9.0, 10.0
    for k in range(n):
        if k in (5, 6): continue                                                             # the break in the ring
        a0, a1 = math.pi * 2 * k / n + 0.2, math.pi * 2 * (k + 1) / n + 0.2
        q = [(R * math.cos(a0), cz + R * math.sin(a0)), (R * math.cos(a1), cz + R * math.sin(a1)),
             (R * 0.8 * math.cos(a1), cz + R * 0.8 * math.sin(a1)), (R * 0.8 * math.cos(a0), cz + R * 0.8 * math.sin(a0))]
        m.profile_y(ccw(q), -1.4, 1.4, 0, MEADOW_ST)
        if k % 3 == 0:
            c = ((q[0][0] + q[2][0]) / 2, (q[0][1] + q[2][1]) / 2)
            m.box(c[0] - 0.35, -1.46, c[1] - 0.35, c[0] + 0.35, -1.4, c[1] + 0.35, mat=1)
    shard(m, Vector((0, 0, -0.3)), 3.0, 3.4, Vector((0, 0, 0)), MEADOW_ST, 7, seed=50)        # rocky base under the ring
    b0 = cz - 1.6                                                                            # crystal pyramid, point down
    base = [Vector((1.6 * math.cos(2 * math.pi * k / 3), 1.6 * math.sin(2 * math.pi * k / 3), b0 + 2.4)) for k in range(3)]
    top = Vector((0, 0, b0 + 3.2)); bot = Vector((0, 0, b0))
    for k in range(3):
        j = (k + 1) % 3
        m.quad([tuple(bot), tuple(base[j]), tuple(base[k])], 0, _hx(0x6a6658))
        m.quad([tuple(top), tuple(base[k]), tuple(base[j])], 1, None)


@prop("void", "rift_gate", (0.65, 0.35, 1.0))
def _rift(m):
    ring(m, Vector((0, 0, 0)), 5.2, 6.0, 0, 0.6, VOIDS, 0, n=40)
    for k in range(10):
        a = 2 * math.pi * k / 10; c = Vector((7.5 * math.cos(a), 7.5 * math.sin(a), 2 + 2.5 * math.sin(3 * a)))
        shard(m, c, 2.2, 0.5, Vector((0.3, 0, 0)), VOIDS, 4, seed=60 + k)
    for z in (0.6, 3.0, 6.0):
        ring(m, Vector((0, 0, 0)), 4.6 - z * 0.3, 4.75 - z * 0.3, z, z + 0.12, None, 1, n=40)
    disc(m, Vector((0, 0, 0)), 4.4, 0.0, 0.08, None, mat=1, n=40)


@prop("arctic", "ice_spire", (0.7, 0.95, 1.0))
def _ice(m):
    for i, (x, y, h, r) in enumerate(((0, 0, 16, 2.4), (2.8, 1.2, 10, 1.6), (-2.4, 1.8, 8, 1.3), (1.0, -2.6, 6, 1.1))):
        shard(m, Vector((x, y, -0.3)), h, r, Vector((x * 0.15, y * 0.15, 0)), [ICE, ICE2][i % 2], 6, seed=70 + i, twist=i * 0.4)
    m.box(-0.06, -2.3, 0.5, 0.06, -2.25, 9.0, mat=1)


@prop("darkforest", "rune_stone", (0.25, 1.0, 0.7))
def _runestone(m):
    for sx in (-1, 1):
        shard(m, Vector((sx * 3.2, 0, -0.3)), 7.5, 1.2, Vector((sx * -0.4, 0, 0)), _hx(0x3a4a48), 4, seed=80 + sx)
        for k in range(5):
            z = 1.2 + k * 1.1
            m.box(sx * 3.2 - 0.2, -1.12, z, sx * 3.2 + 0.2, -1.05, z + 0.55, mat=1)


_build_props_base = build_props
def build_props():
    root, coll, out = _build_props_base()
    o = out.get("prop_ocean_tube_wide_18m")
    if o:                                                                                   # transparent arch skin (own glass material)
        gm = MB(); R, L2, n = 9.0, 9.0, 20
        arc = [(R * math.cos(math.pi * k / n), R * 0.85 * math.sin(math.pi * k / n)) for k in range(n + 1)]
        for k in range(n):
            (x0, z0), (x1, z1) = arc[k], arc[k + 1]
            gm.quad([(x0, -L2, z0), (x0, L2, z0), (x1, L2, z1), (x1, -L2, z1)], 0, (0.5, 0.8, 0.9))
        gmat = bpy.data.materials.get("glass_tube")
        if gmat is None:
            gmat = bpy.data.materials.new("glass_tube"); gmat.use_nodes = True
            b = gmat.node_tree.nodes["Principled BSDF"]; b.inputs["Base Color"].default_value = (0.55, 0.85, 0.95, 1)
            b.inputs["Roughness"].default_value = 0.05; b.inputs["Alpha"].default_value = 0.22
            try: gmat.surface_render_method = "BLENDED"
            except Exception: pass
            gmat.use_backface_culling = False
        sk = gm.finish("prop_ocean_tube_wide_18m_skin", [gmat], coll); sk.parent = o
    return root, coll, out
