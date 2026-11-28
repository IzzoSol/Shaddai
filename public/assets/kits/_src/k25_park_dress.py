# SHADDAI Kit 25 - hoverskate park v2 DRESSING (owner skate-park ref: torii/pagoda gold-lantern gate, cyan-edged lanes, crystal
# spires; theme obsidian #06080B / emerald #00FF9C / gold #E8C45C). Run inside Blender 5.x after k5b_ship_details.py (D, _mat).
# Pure set dressing - the ride surfaces stay the code-built park (world-hoverpark-v2.js). Pieces are authored in the three frame
# (x right, y up, +z = the side that faces the park centre / the rider), metres, origin = ground centre; turned to Blender at the end.
#   park_gate     30 m wide futurist torii: twin hex pillars, double lintel with upturned ends, hanging gold lanterns, glow slit
#   park_lamp     7 m light pole, angled arm, emerald glow head + ring
#   park_post     2.6 m edge barrier post with an emerald band (the park rim, every ~14 m)
#   park_stand    curved 4-tier stand segment (20 m chord, faces +z), gold rail, seat glow strips
#   park_sign     zone sign: two legs + 9 x 2.6 m emissive panel frame (text is drawn by the game)
#   park_crown    drop-tower crown: stacked glow rings + 6 spines (sits on a r=5 m, 26 m tower)
#   park_planter  hex planter with 5 emissive crystal shards
import bpy, bmesh, math
from mathutils import Matrix, Vector

TO_B = Matrix.Rotation(math.radians(90), 4, "X")


def _pmats():
    return [_mat("park_obsidian", (0.012, 0.014, 0.02), 0.6, 0.35), _mat("park_gold", (0.8, 0.56, 0.18), 1.0, 0.28),
            _mat("park_emerald", (0.0, 1.0, 0.45), 0, 0.3, 8.0), _mat("park_lantern", (1.0, 0.7, 0.3), 0, 0.3, 7.0),
            _mat("park_stone", (0.09, 0.1, 0.12), 0.1, 0.7), _mat("park_panel", (0.02, 0.35, 0.25), 0, 0.3, 2.5),
            _mat("park_crystal", (0.2, 1.0, 0.75), 0.1, 0.1, 5.0)]
OB, GD, EM, LT, ST, PN, CR = range(7)


def _rod(d, a, b, r, mi, seg=12):
    A, B = Vector(a), Vector(b); bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r, depth=(B - A).length)
    q = Vector((0, 0, 1)).rotation_difference((B - A).normalized()).to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=Matrix.Translation((A + B) / 2) @ q, verts=bm.verts)
    for f in bm.faces: f.smooth = True
    d._merge(bm, mi)


def _hexcol(d, x, z, r, h, mi):
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=r, radius2=r * 0.9, depth=h)
    _bevel(bm, 0.06, 2); bmesh.ops.transform(bm, matrix=Matrix.Translation((x, h / 2, z)) @ Matrix.Rotation(math.radians(-90), 4, "X"), verts=bm.verts)
    d._merge(bm, mi, False)


def gate(d):
    W, H = 30.0, 18.0
    for sx in (-1, 1):
        x = sx * W * 0.38
        _hexcol(d, x, 0, 1.5, 1.2, ST); _hexcol(d, x, 0, 1.05, H, OB)
        d.box((x, H * 0.55, 1.08), (0.18, H * 0.8, 0.06), EM, None, 0.01)                         # glow slit on the park face
        d.ring((x, 1.4, 0), 1.25, 0.1, GD, "Z", 32, 8); d.ring((x, H - 0.4, 0), 1.2, 0.12, GD, "Z", 32, 8)
        for k in range(3):                                                                           # hanging lanterns
            lx = x + sx * (-2.5 - k * 3.2)
            _rod(d, (lx, H - 3.0, 1.6), (lx, H - 1.6, 1.6), 0.03, GD, 6)
            d.ellipsoid((lx, H - 3.6, 1.6), 0.45, 0.65, 0.45, LT); d.ring((lx, H - 3.0, 1.6), 0.42, 0.06, GD, "Z", 20, 6)
    d.box((0, H + 0.6, 0), (W * 0.96, 1.2, 2.6), OB, None, 0.12)                                     # upper lintel
    for sx in (-1, 1):                                                                               # upturned ends
        d.box((sx * (W * 0.48 + 1.2), H + 1.3, 0), (3.0, 0.9, 2.4), OB, Matrix.Rotation(sx * 0.32, 4, "Z"), 0.1)
    d.box((0, H + 1.28, 1.32), (W * 0.9, 0.12, 0.05), GD, None, 0.01); d.box((0, H + 1.28, -1.32), (W * 0.9, 0.12, 0.05), GD, None, 0.01)
    d.box((0, H - 3.4, 0), (W * 0.74, 0.9, 1.6), OB, None, 0.08)                                     # lower tie beam
    d.box((0, H - 1.6, 0.85), (4.6, 2.6, 0.3), PN, None, 0.05); d.box((0, H - 1.6, 0.75), (5.2, 3.2, 0.2), GD, None, 0.05)  # name plate
    d.box((0, H - 3.4, 0.82), (W * 0.7, 0.1, 0.04), EM, None, 0.01)


def lamp(d):
    _hexcol(d, 0, 0, 0.35, 0.5, ST); _rod(d, (0, 0.4, 0), (0, 6.6, 0), 0.12, OB, 12)
    _rod(d, (0, 6.5, 0), (0, 7.0, 1.4), 0.08, OB, 10)
    d.box((0, 6.95, 1.55), (0.7, 0.16, 0.9), OB, None, 0.04); d.box((0, 6.85, 1.55), (0.6, 0.04, 0.8), EM, None, 0.01)
    d.ring((0, 3.0, 0), 0.16, 0.035, EM, "Y", 20, 6); d.ring((0, 3.5, 0), 0.16, 0.035, GD, "Y", 20, 6)


def post(d):
    _hexcol(d, 0, 0, 0.3, 2.6, OB); d.ring((0, 2.0, 0), 0.31, 0.05, EM, "Y", 18, 6); d.ellipsoid((0, 2.65, 0), 0.22, 0.12, 0.22, GD)


def stand(d, chord=20.0, R=46.0, tiers=4):
    a = 2 * math.asin(chord / 2 / R); n = 14
    for t in range(tiers):
        r0 = R + t * 1.4; y = 0.6 + t * 0.75; bm = bmesh.new(); V = []
        for k in range(n + 1):
            ang = -a / 2 + a * k / n; c, s = math.cos(ang), math.sin(ang)
            for (rr, yy) in ((r0, y), (r0 + 1.4, y), (r0 + 1.4, 0), (r0, 0)):
                V.append(bm.verts.new((s * rr, yy, -(c * rr - R))))                                 # faces +z (the bowl centre at z = +R)
        for k in range(n):
            for j in range(4):
                i0 = k * 4 + j; i1 = k * 4 + (j + 1) % 4
                bm.faces.new([V[i0], V[i1], V[i1 + 4], V[i0 + 4]])
        bm.faces.new([V[0], V[1], V[2], V[3]]); bm.faces.new([V[n * 4 + 3], V[n * 4 + 2], V[n * 4 + 1], V[n * 4]])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces); d._merge(bm, ST if t % 2 else OB, False)
        for k in range(n):                                                                           # seat glow strip on each tier lip
            ang = -a / 2 + a * (k + 0.5) / n; c, s = math.cos(ang), math.sin(ang)
            d.box((s * (r0 + 0.05), y + 0.02, -(c * (r0 + 0.05) - R)), (chord / n * 0.9, 0.05, 0.08), EM, Matrix.Rotation(-ang, 4, "Y"), 0.005)
    rr = R + tiers * 1.4 + 0.2; yt = 0.6 + tiers * 0.75 + 0.9
    for k in range(n):
        a0 = -a / 2 + a * k / n; a1 = a0 + a / n
        _rod(d, (math.sin(a0) * rr, yt, -(math.cos(a0) * rr - R)), (math.sin(a1) * rr, yt, -(math.cos(a1) * rr - R)), 0.06, GD, 8)
    for k in range(0, n + 1, 2):
        ang = -a / 2 + a * k / n; _rod(d, (math.sin(ang) * rr, yt - 1.0, -(math.cos(ang) * rr - R)), (math.sin(ang) * rr, yt, -(math.cos(ang) * rr - R)), 0.04, GD, 6)


def sign(d):
    for sx in (-1, 1): _rod(d, (sx * 3.6, 0, 0), (sx * 3.6, 3.2, 0), 0.14, OB, 10)
    d.box((0, 4.4, 0), (9.4, 3.0, 0.3), OB, None, 0.08); d.box((0, 4.4, 0.16), (9.0, 2.6, 0.04), PN, None, 0.01)
    d.box((0, 5.95, 0.16), (9.4, 0.1, 0.06), GD, None, 0.01); d.box((0, 2.85, 0.16), (9.4, 0.08, 0.06), EM, None, 0.01)


def crown(d):
    for k, (r, y) in enumerate(((5.6, 0.3), (6.4, 1.6), (5.2, 3.0))): d.ring((0, y, 0), r, 0.18 if k != 1 else 0.24, EM if k == 1 else GD, "Y", 48, 10)
    for k in range(6):
        a = k * math.pi / 3; _rod(d, (math.cos(a) * 5.4, 0, math.sin(a) * 5.4), (math.cos(a) * 3.0, 6.5, math.sin(a) * 3.0), 0.16, OB, 8)
    d.ellipsoid((0, 6.6, 0), 0.9, 0.9, 0.9, EM)


def planter(d):
    _hexcol(d, 0, 0, 1.6, 0.8, ST); d.ring((0, 0.8, 0), 1.45, 0.07, GD, "Y", 6, 6)
    for k, (x, z, h, tilt) in enumerate(((0, 0, 2.6, 0), (0.6, 0.3, 1.7, 0.25), (-0.5, 0.4, 1.9, -0.2), (0.2, -0.6, 1.4, 0.3), (-0.6, -0.3, 1.2, -0.3))):
        bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=0.28, radius2=0.0, depth=h)
        bmesh.ops.transform(bm, matrix=Matrix.Translation((x, 0.8 + h / 2, z)) @ Matrix.Rotation(tilt, 4, "Z") @ Matrix.Rotation(math.radians(-90), 4, "X"), verts=bm.verts)
        d._merge(bm, CR, False)


PIECES = [("park_gate", gate), ("park_lamp", lamp), ("park_post", post), ("park_stand", stand), ("park_sign", sign), ("park_crown", crown), ("park_planter", planter)]


def build_park_dress():
    coll = bpy.data.collections.get("K25_park_dress") or bpy.data.collections.new("K25_park_dress")
    if coll.name not in bpy.context.scene.collection.children: bpy.context.scene.collection.children.link(coll)
    root = bpy.data.objects.get("shaddai_park_dress")
    if not root: root = bpy.data.objects.new("shaddai_park_dress", None); coll.objects.link(root)
    out = {}
    for i, (name, fn) in enumerate(PIECES):
        d = D(); fn(d); bmesh.ops.transform(d.bm, matrix=TO_B, verts=d.bm.verts)
        o = d.finish(name, _pmats(), coll, root); o.location = (i * 34 - 100, 0, 0); out[name] = o
    return root, coll, out
