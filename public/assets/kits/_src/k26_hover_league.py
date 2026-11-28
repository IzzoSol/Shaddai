# SHADDAI Kit 26 - HOVER LEAGUE props for the Colosseum hover field (owner 2026-10-15: Rocket-League-style hover arena IN the
# Colosseum as a field mode, like the naval battle). Run inside Blender 5.x; exec kit_ship.py first (shot/render/export helpers).
# Blender frame: X east, Y north, Z up, metres. Each prop sits at its own origin (base on Z=0) so the game can place it.
#   hl_goal_hoop      4.2 m ring raised to 5.5 m centre, faceted frame, hex holo net, pylon + braces, GOAL bar (faces -X: the field)
#   hl_boost_big      hex plinth + floating boost orb (child hl_boost_big_orb spins in game)
#   hl_boost_small    flat chevron disc
#   hl_powerup        ring pedestal + holo cube (child hl_powerup_cube spins)
#   hl_ball           1.3 m REGULAR ball: chrome armour + glow bands (no soccer panels)
#   hl_dais           centre spawn dais r 5 m, 0.25 m tall, emblem rings
# Materials hl_<slot>: team (re-tinted per side in game) | metal | dark | gold | glow | net (alpha) | white.
# The rim quarter-pipe + energy barrier follow the arena ellipse and are code-built (world-colosseum-hoverleague.js);
# preview_field() rebuilds them here with the same numbers for the review render.
import bpy, bmesh, math
from mathutils import Matrix, Vector

A, B = 62.0, 44.0                     # colosseum field ellipse semi-axes (colosseum-dims.json)
QP_W, QP_H, BAR_H = 8.0, 8.0, 6.0     # quarter-pipe width/height, energy barrier above it
GOAL_X, GOAL_Y, GOAL_R = 52.0, 5.5, 4.2


def _lin(h):
    c = [((h >> s) & 255) / 255 for s in (16, 8, 0)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]


def _mat(name, hexv, metal=0.0, rough=0.5, emit=0.0, alpha=1.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True; b = m.node_tree.nodes["Principled BSDF"]; col = _lin(hexv)
    b.inputs["Base Color"].default_value = (*col, 1); b.inputs["Metallic"].default_value = metal; b.inputs["Roughness"].default_value = rough
    b.inputs["Emission Color"].default_value = (*col, 1); b.inputs["Emission Strength"].default_value = emit
    b.inputs["Alpha"].default_value = alpha
    if alpha < 1:
        try: m.surface_render_method = "BLENDED"
        except Exception: pass
    return m


def mats():
    return {"team": _mat("hl_team", 0x27E0FF, 0.3, 0.3, 4.0), "metal": _mat("hl_metal", 0x2A3038, 0.9, 0.3),
            "dark": _mat("hl_dark", 0x0B0E13, 0.6, 0.45), "gold": _mat("hl_gold", 0xE8C45C, 0.95, 0.25, 0.6),
            "glow": _mat("hl_glow", 0x00FF9C, 0, 0.3, 6.0), "net": _mat("hl_net", 0x27E0FF, 0, 0.4, 1.6, 0.35),
            "white": _mat("hl_white", 0xEEF3F7, 0.2, 0.35, 0.3), "magma": _mat("hl_magma", 0xFF3FA4, 0.3, 0.3, 4.0),
            "barrier": _mat("hl_barrier", 0x27E0FF, 0, 0.3, 0.8, 0.1),
            "floor_c": _mat("hl_floor_cyon", 0x06222B, 0.5, 0.35, 0.0), "floor_m": _mat("hl_floor_magma", 0x2A0819, 0.5, 0.35, 0.0)}


def _bevel(bm, w, seg=1, ang=30):
    bm.normal_update()
    es = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(ang)]
    if es and w > 0: bmesh.ops.bevel(bm, geom=es, offset=w, segments=seg, profile=0.5, affect="EDGES", clamp_overlap=True)


def _smooth(bm):
    for f in bm.faces: f.smooth = True


class Mesh:                                       # accumulate parts by material slot into one object
    def __init__(self, name, M):
        self.name, self.M, self.bm, self.slots = name, M, bmesh.new(), []

    def add(self, src, slot, M=None):
        if M is not None: bmesh.ops.transform(src, matrix=M, verts=src.verts)
        if slot not in self.slots: self.slots.append(slot)
        mi = self.slots.index(slot); vm = {v: self.bm.verts.new(v.co) for v in src.verts}
        for f in src.faces:
            try: nf = self.bm.faces.new([vm[v] for v in f.verts]); nf.material_index = mi; nf.smooth = f.smooth
            except ValueError: pass
        src.free()

    def done(self, coll, parent=None):
        old = bpy.data.objects.get(self.name)
        if old: bpy.data.objects.remove(old, do_unlink=True)
        me = bpy.data.meshes.new(self.name); self.bm.to_mesh(me); self.bm.free()
        for s in self.slots: me.materials.append(self.M[s])
        try: me.set_sharp_from_angle(angle=math.radians(40))
        except Exception: pass
        ob = bpy.data.objects.new(self.name, me); coll.objects.link(ob)
        if parent: ob.parent = parent
        return ob


def box(w, d, h, x=0, y=0, z=0, bev=0.0):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0); bmesh.ops.scale(bm, vec=(w, d, h), verts=bm.verts)
    if bev: _bevel(bm, bev)
    bmesh.ops.translate(bm, vec=(x, y, z), verts=bm.verts); return bm


def cyl(r1, r2, h, seg, x=0, y=0, z=0, bev=0.0):
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r1, radius2=r2, depth=h)
    if bev: _bevel(bm, bev)
    bmesh.ops.translate(bm, vec=(x, y, z + h / 2), verts=bm.verts); return bm


def torus(R, r, U=48, V=10):                      # around local Z
    bm = bmesh.new(); rings = []
    for i in range(U):
        a = 2 * math.pi * i / U
        rings.append([bm.verts.new(((R + r * math.cos(2 * math.pi * j / V)) * math.cos(a), (R + r * math.cos(2 * math.pi * j / V)) * math.sin(a), r * math.sin(2 * math.pi * j / V))) for j in range(V)])
    for i in range(U):
        p, q = rings[i], rings[(i + 1) % U]
        for j in range(V): bm.faces.new([p[j], q[j], q[(j + 1) % V], p[(j + 1) % V]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); _smooth(bm); return bm


def sphere(r, u=32, v=18):
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=u, v_segments=v, radius=r); _smooth(bm); return bm


def hexgrid_disc(R, cell, t):                     # hex holo net: hex rings (edges as thin boxes) clipped to R, in XY plane
    bm = bmesh.new(); s = cell
    for i in range(-12, 13):
        for j in range(-12, 13):
            cx = s * 1.5 * i; cy = s * math.sqrt(3) * (j + 0.5 * (i & 1))
            if math.hypot(cx, cy) > R - s: continue
            for k in range(6):
                a0, a1 = math.pi / 3 * k, math.pi / 3 * (k + 1)
                p0 = Vector((cx + s * math.cos(a0), cy + s * math.sin(a0), 0)); p1 = Vector((cx + s * math.cos(a1), cy + s * math.sin(a1), 0))
                d = p1 - p0; m = (p0 + p1) / 2; e = box(d.length, t, t)
                bmesh.ops.transform(e, matrix=Matrix.Translation(m) @ Matrix.Rotation(math.atan2(d.y, d.x), 4, "Z"), verts=e.verts)
                vm = {v: bm.verts.new(v.co) for v in e.verts}
                for f in e.faces: bm.faces.new([vm[v] for v in f.verts])
                e.free()
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4); return bm


# ---------------- props ----------------
def goal_hoop(coll, M):
    g = Mesh("hl_goal_hoop", M); up = Matrix.Rotation(math.radians(90), 4, "Y")          # ring plane = YZ (normal along X)
    C = Matrix.Translation((0, 0, GOAL_Y))
    g.add(torus(GOAL_R, 0.32, 64, 12), "team", C @ up)
    g.add(torus(GOAL_R + 0.62, 0.16, 64, 8), "gold", C @ up)
    for k in range(12):                                                                    # faceted armour frame blocks
        a = 2 * math.pi * k / 12
        b = box(0.9, 0.7 if k % 2 else 0.5, 1.6, bev=0.12)
        g.add(b, "metal" if k % 2 else "dark", C @ Matrix.Rotation(a, 4, "X") @ Matrix.Translation((0.15, 0, GOAL_R + 0.55)))
    net = hexgrid_disc(GOAL_R - 0.1, 0.42, 0.05); g.add(net, "net", C @ Matrix.Translation((0.55, 0, 0)) @ up)
    back = cyl(GOAL_R - 0.05, GOAL_R - 0.05, 0.05, 48, bev=0.0)
    g.add(back, "net", C @ Matrix.Translation((0.62, 0, 0)) @ up)
    g.add(box(1.4, 1.6, GOAL_Y - GOAL_R + 0.3, 0.3, 0, (GOAL_Y - GOAL_R + 0.3) / 2, bev=0.15), "dark")      # pylon
    g.add(cyl(2.2, 1.7, 0.5, 6, 0.3, 0, 0, bev=0.08), "metal")                                         # foot
    g.add(torus(2.0, 0.07, 6, 4), "team", Matrix.Translation((0.3, 0, 0.52)) @ Matrix.Rotation(math.pi / 6, 4, "Z"))
    for s in (-1, 1):                                                                      # rear braces
        br = box(0.35, 0.35, 5.2, bev=0.06); g.add(br, "metal", Matrix.Translation((1.6, s * 2.6, 2.4)) @ Matrix.Rotation(s * 0.5, 4, "X") @ Matrix.Rotation(-0.35, 4, "Y"))
    g.add(box(0.5, 6.4, 1.1, 0.2, 0, GOAL_Y + GOAL_R + 1.6, bev=0.12), "dark")                      # GOAL bar
    g.add(box(0.12, 5.8, 0.5, -0.08, 0, GOAL_Y + GOAL_R + 1.6), "team")
    return g.done(coll)


def boost_big(coll, M):
    g = Mesh("hl_boost_big", M)
    g.add(cyl(2.0, 1.75, 0.35, 6, bev=0.06), "dark"); g.add(cyl(1.6, 1.6, 0.06, 6, 0, 0, 0.35), "gold")
    g.add(torus(1.25, 0.06, 6, 4), "glow", Matrix.Translation((0, 0, 0.42)) @ Matrix.Rotation(math.pi / 6, 4, "Z"))
    for k in range(3): g.add(box(0.22, 1.0, 0.04, 0, 0, 0.0), "glow", Matrix.Translation((0, 0, 0.43)) @ Matrix.Rotation(math.pi / 3 * k, 4, "Z") @ Matrix.Translation((0.75, 0, 0)))
    pad = g.done(coll)
    o = Mesh("hl_boost_big_orb", M); o.add(sphere(0.55, 20, 12), "glow"); o.add(torus(0.8, 0.05, 32, 6), "gold", Matrix.Rotation(0.5, 4, "X"))
    orb = o.done(coll, pad); orb.location = (0, 0, 1.6); return pad


def boost_small(coll, M):
    g = Mesh("hl_boost_small", M)
    g.add(cyl(0.9, 0.8, 0.12, 24, bev=0.03), "dark"); g.add(torus(0.7, 0.04, 24, 4), "glow", Matrix.Translation((0, 0, 0.13)))
    for k in (-1, 1):
        for side in (-1, 1): g.add(box(0.12, 0.42, 0.03), "glow", Matrix.Translation((k * 0.18, side * 0.13, 0.14)) @ Matrix.Rotation(side * 0.8, 4, "Z"))
    return g.done(coll)


def powerup(coll, M):
    g = Mesh("hl_powerup", M)
    g.add(cyl(1.3, 1.1, 0.5, 8, bev=0.06), "dark"); g.add(torus(1.0, 0.09, 32, 6), "gold", Matrix.Translation((0, 0, 0.55)))
    for k in range(4): g.add(box(0.25, 0.25, 1.4, bev=0.04), "metal", Matrix.Rotation(math.pi / 2 * k + math.pi / 4, 4, "Z") @ Matrix.Translation((1.05, 0, 0.9)))
    for k in range(4): g.add(box(0.12, 0.12, 0.5), "glow", Matrix.Rotation(math.pi / 2 * k + math.pi / 4, 4, "Z") @ Matrix.Translation((1.05, 0, 1.75)))
    pad = g.done(coll)
    c = Mesh("hl_powerup_cube", M); c.add(box(0.8, 0.8, 0.8, bev=0.1), "white"); c.add(box(0.86, 0.86, 0.2), "glow")
    cube = c.done(coll, pad); cube.location = (0, 0, 2.1); cube.rotation_euler = (0.6, 0.6, 0); return pad


def ring(coll, M):
    g = Mesh("hl_ring", M)
    g.add(torus(3.0, 0.22, 56, 10), "gold"); g.add(torus(2.7, 0.07, 56, 6), "glow")
    for k in range(6): g.add(box(0.55, 0.55, 0.8, bev=0.08), "dark", Matrix.Rotation(math.pi / 3 * k, 4, "Z") @ Matrix.Translation((3.05, 0, 0)))
    return g.done(coll)                                                                    # ring plane XY: game stands it up


def ball(coll, M):                                # REGULAR ball (owner 2026-10-15: "not soccer"): chrome armour, 3 glow bands, no panels
    g = Mesh("hl_ball", M); g.add(sphere(1.3, 40, 24), "metal")
    for k in range(3):
        R = [Matrix.Identity(4), Matrix.Rotation(math.pi / 2, 4, "X"), Matrix.Rotation(math.pi / 2, 4, "Y")][k]
        g.add(torus(1.305, 0.06, 64, 6), "glow", R)
    for s_ in (-1, 1): g.add(torus(0.72, 0.09, 40, 6), "white", Matrix.Translation((0, 0, s_ * 1.09)))   # polar caps
    return g.done(coll)


def dais(coll, M):
    g = Mesh("hl_dais", M)
    g.add(cyl(5.0, 4.7, 0.25, 64, bev=0.05), "dark"); g.add(torus(4.4, 0.06, 64, 4), "gold", Matrix.Translation((0, 0, 0.26)))
    g.add(torus(2.6, 0.1, 48, 4), "glow", Matrix.Translation((0, 0, 0.26)))
    for k in range(6): g.add(box(0.12, 1.3, 0.03), "gold", Matrix.Translation((0, 0, 0.27)) @ Matrix.Rotation(math.pi / 3 * k, 4, "Z") @ Matrix.Translation((0, 3.4, 0)))
    return g.done(coll)


def build_hover_league():
    M = mats()
    coll = bpy.data.collections.get("K26_hover_league") or bpy.data.collections.new("K26_hover_league")
    if coll.name not in bpy.context.scene.collection.children: bpy.context.scene.collection.children.link(coll)
    for o in list(coll.objects): bpy.data.objects.remove(o, do_unlink=True)
    root = bpy.data.objects.new("shaddai_hover_league", None); coll.objects.link(root)
    parts = [goal_hoop(coll, M), boost_big(coll, M), boost_small(coll, M), powerup(coll, M), ball(coll, M), dais(coll, M)]   # no floating rings (owner: only 2 goals)
    for i, p in enumerate(parts): p.parent = root; p.location = (i * 9.0 - 27, 0, 0)
    return root, coll, parts


# ---------------- review preview (field + rim, same numbers as the game) ----------------
def inner_offset(x, y):                          # metres from (x,y) inward to the ellipse edge (0 at the edge, >0 inside)
    if (x * x) / (A * A) + (y * y) / (B * B) >= 1: return 0.0
    lo, hi = 0.0, min(A, B)
    for _ in range(30):
        m = (lo + hi) / 2; q = (x * x) / ((A - m) ** 2) + (y * y) / ((B - m) ** 2)
        if q < 1: lo = m
        else: hi = m
    return (lo + hi) / 2


def rim_height(d):                               # quarter-pipe: 0 at d >= QP_W, QP_H at the edge (circle arc)
    if d >= QP_W: return 0.0
    u = (QP_W - d) / QP_W; return QP_H * (1 - math.sqrt(max(0.0, 1 - u * u)))


def ellipse_tube(z, r, S=160, V=6, d=0.0):     # thin tube following the field ellipse (offset d inward) at height z
    bm = bmesh.new(); rings = []
    for i in range(S):
        a = 2 * math.pi * i / S; c, s_ = math.cos(a), math.sin(a)
        n = Vector((c / (A - d), s_ / (B - d), 0)).normalized(); p = Vector(((A - d) * c, (B - d) * s_, z))
        rings.append([bm.verts.new(p + n * (r * math.cos(2 * math.pi * j / V)) + Vector((0, 0, r * math.sin(2 * math.pi * j / V)))) for j in range(V)])
    for i in range(S):
        p_, q = rings[i], rings[(i + 1) % S]
        for j in range(V): bm.faces.new([p_[j], q[j], q[(j + 1) % V], p_[(j + 1) % V]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); _smooth(bm); return bm


def preview_field(M):
    D = bpy.data.collections.get("K26_preview") or bpy.data.collections.new("K26_preview")
    if D.name not in bpy.context.scene.collection.children: bpy.context.scene.collection.children.link(D)
    for o in list(D.objects): bpy.data.objects.remove(o, do_unlink=True)
    S, NP = 160, 12
    fl = Mesh("hlp_field", M)
    bm = bmesh.new(); vs = []                                                              # quarter-pipe rim
    for i in range(S):
        a = 2 * math.pi * i / S
        vs.append([bm.verts.new(((A - QP_W * (1 - t / NP)) * math.cos(a), (B - QP_W * (1 - t / NP)) * math.sin(a), rim_height(QP_W * (1 - t / NP)))) for t in range(NP + 1)])
    for i in range(S):
        p_, q = vs[i], vs[(i + 1) % S]
        for j in range(NP): bm.faces.new([p_[j], q[j], q[j + 1], p_[j + 1]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); _smooth(bm); fl.add(bm, "dark")
    for side, slot in ((1, "floor_c"), (-1, "floor_m")):                                    # team halves (east cyon / west magma)
        hb = bmesh.new(); c0 = hb.verts.new((0, 0, 0)); ring_v = []
        for i in range(S // 2 + 1):
            a = -math.pi / 2 + math.pi * i / (S // 2); ring_v.append(hb.verts.new((side * (A - QP_W + 0.05) * math.cos(a), (B - QP_W + 0.05) * math.sin(a), 0)))
        for i in range(len(ring_v) - 1): hb.faces.new([c0, ring_v[i], ring_v[i + 1]] if side > 0 else [c0, ring_v[i + 1], ring_v[i]])
        bmesh.ops.recalc_face_normals(hb, faces=hb.faces); fl.add(hb, slot)
    fl.add(box(0.3, 2 * (B - QP_W), 0.04, 0, 0, 0.02), "gold")                              # midline + team stripes
    for side, slot in ((1, "team"), (-1, "magma")):
        for i in range(S // 2):                                                            # wall-ride lanes on the curve
            a = -math.pi / 2 + math.pi * (i + 0.5) / (S // 2); x0 = math.cos(a) * side
            for d in (QP_W * 0.55, QP_W * 0.22):
                h = rim_height(d) + 0.06; L0 = 2 * math.pi * math.hypot(A, B) / math.sqrt(2) / S * 0.8
                st = box(0.18, L0, 0.08)
                fl.add(st, slot, Matrix.Translation(((A - d) * x0, (B - d) * math.sin(a), h)) @ Matrix.Rotation(math.atan2((B - d) * math.cos(a), -(A - d) * math.sin(a) * side) - math.pi / 2, 4, "Z") @ Matrix.Rotation(0.0, 4, "X"))
    fl.add(ellipse_tube(QP_H, 0.22), "gold"); fl.add(ellipse_tube(QP_H + BAR_H, 0.16), "team"); fl.add(ellipse_tube(0.03, 0.08, d=QP_W), "glow")
    for i in range(0, S, 4):                                                               # barrier posts
        a = 2 * math.pi * i / S; fl.add(box(0.35, 0.35, BAR_H, A * math.cos(a), B * math.sin(a), QP_H + BAR_H / 2), "metal")
    bar = bmesh.new(); bot, top = [], []
    for i in range(S):
        a = 2 * math.pi * i / S; bot.append(bar.verts.new((A * math.cos(a), B * math.sin(a), QP_H))); top.append(bar.verts.new((A * math.cos(a), B * math.sin(a), QP_H + BAR_H)))
    for i in range(S):
        j = (i + 1) % S; bar.faces.new([bot[i], bot[j], top[j], top[i]])
    fl.add(bar, "barrier")
    return D, fl.done(D)
