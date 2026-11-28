# SHADDAI Kit 22 - hoverboards. Run inside Blender 5.x (standalone: only bpy/bmesh/mathutils).
# Contract = Shaddai-3d public/world-hoverboards.js: the 10 code designs are replayed from k22_boards_data.json
# (dumped by k22_boards_dump.cjs - same layout, same nozzles, so riding/tricks/flames line up) and upgraded:
# bevelled + smooth-shaded solids, 24+ segment rounds, a grip-tape top, a metal keel, a neon edge strip and a
# metal shroud on every nozzle. Metres; three frame x right, y up, +z nose  ->  Blender (x, -z, y).
# Materials per board: hb_<id>_<slot>, slot in deck|trim|accent|metal|glow|grip; the game re-skins by slot so
# palettes / dyes keep working. Nozzles: empties nozzle_<i>_<back|down>_r<mm> (extras dir, r) on each board.
import bpy, bmesh, json, math, os
from mathutils import Matrix, Vector

DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)) if "__file__" in dir() else r"C:\Users\Brittany\Shaddai\public\assets\kits\_src", "k22_boards_data.json")
SLOTS = ["deck", "trim", "accent", "metal", "glow", "grip"]
TO_B = Matrix.Rotation(math.radians(90), 4, "X")          # three (x, y, z) -> blender (x, -z, y)


def _lin(h):
    c = [((h >> s) & 255) / 255 for s in (16, 8, 0)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]


def board_mats(bid, pal):
    spec = {"deck": (pal["deck"], 0.35, 0.42, 0), "trim": (pal["trim"], 0.45, 0.35, 0.25), "accent": (pal["accent"], 0.2, 0.5, 0),
            "metal": (pal["metal"], 0.9, 0.28, 0), "glow": (pal["glow"], 0, 0.3, 7.0), "grip": (0x14161a, 0.0, 0.92, 0)}
    out = []
    for slot in SLOTS:
        hexv, met, rough, em = spec[slot]; name = f"hb_{bid}_{slot}"
        m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
        m.use_nodes = True; b = m.node_tree.nodes["Principled BSDF"]; col = _lin(hexv)
        b.inputs["Base Color"].default_value = (*col, 1); b.inputs["Metallic"].default_value = met; b.inputs["Roughness"].default_value = rough
        b.inputs["Emission Color"].default_value = (*col, 1); b.inputs["Emission Strength"].default_value = em
        out.append(m)
    return out


# ---------- primitives (built in the THREE frame into a temp bmesh, then merged) ----------
def _bevel(bm, w, seg=2, ang=30, rims_only=False):
    if w <= 0: return
    bm.normal_update()
    edges = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(ang)
             and not (rims_only and abs(e.verts[0].co.y - e.verts[1].co.y) > 1e-6)]          # slabs: round the top/bottom rims only (concave outlines spike otherwise)
    if edges: bmesh.ops.bevel(bm, geom=edges, offset=w, segments=seg, profile=0.5, affect="EDGES", clamp_overlap=True)


def _poly_solid(pts2, y_top, t):                          # outline in (x, z) -> prism from y_top - t to y_top
    bm = bmesh.new(); lo = [bm.verts.new((x, y_top - t, z)) for x, z in pts2]; hi = [bm.verts.new((x, y_top, z)) for x, z in pts2]
    n = len(pts2)
    area = sum(pts2[i][0] * pts2[(i + 1) % n][1] - pts2[(i + 1) % n][0] * pts2[i][1] for i in range(n))
    order = list(range(n)) if area < 0 else list(range(n))[::-1]          # top face normal +y
    bm.faces.new([hi[i] for i in order]); bm.faces.new([lo[i] for i in order[::-1]])
    for i in range(n):
        j = (i + 1) % n; a, b = (i, j) if area < 0 else (j, i)
        bm.faces.new([lo[a], lo[b], hi[b], hi[a]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def _outline(pts, mirror):
    P = [(pts[i], pts[i + 1]) for i in range(0, len(pts), 2)]
    if mirror: P = P + [(-x, z) for x, z in reversed(P) if x > 1e-6]
    # drop repeats
    Q = []
    for p in P:
        if not Q or (abs(Q[-1][0] - p[0]) > 1e-6 or abs(Q[-1][1] - p[1]) > 1e-6): Q.append(p)
    if len(Q) > 2 and abs(Q[0][0] - Q[-1][0]) < 1e-6 and abs(Q[0][1] - Q[-1][1]) < 1e-6: Q.pop()
    return Q


def p_slab(pts, t, top, mirror=False):
    bm = _poly_solid(_outline(pts, mirror), top, t); _bevel(bm, min(0.006, t * 0.25), 2 if t > 0.02 else 1, rims_only=True); return bm


def p_box(w, h, d, x=0, y=0, z=0, rx=0, ry=0, rz=0):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(w, h, d), verts=bm.verts)
    if globals().get("V2_DETAILS") and min(w, h, d) >= 0.04: _bevel(bm, min(0.04, min(w, h, d) * 0.26), 1)   # v02: big parts get a faceted chamfer
    else: _bevel(bm, min(0.007, min(w, h, d) * 0.28), 2 if min(w, h, d) > 0.02 else 1)
    M = Matrix.Translation((x, y, z)) @ (Matrix.Rotation(rz or 0, 4, "Z") @ Matrix.Rotation(ry or 0, 4, "Y") @ Matrix.Rotation(rx or 0, 4, "X"))
    bmesh.ops.transform(bm, matrix=M, verts=bm.verts); return bm


def _axis_rot(axis):                                      # blender cone/cyl primitives run along +Z (top = +Z)
    if axis == "z": return Matrix.Identity(4)
    if axis == "x": return Matrix.Rotation(math.radians(-90), 4, "Y")    # top -> -x (matches three rotateZ(90))
    return Matrix.Rotation(math.radians(-90), 4, "X")                     # default three axis y: top -> +y


def p_cyl(rt, rb, h, seg, x, y, z, axis=None):
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=max(24, (seg or 10) * 2), radius1=rb, radius2=rt, depth=h)
    _bevel(bm, min(0.006, h * 0.2, min(rt, rb) * 0.3 if min(rt, rb) > 0 else 0.004), 2)
    bmesh.ops.transform(bm, matrix=Matrix.Translation((x, y, z)) @ _axis_rot(axis), verts=bm.verts); _smooth(bm); return bm


def p_cone(r, h, seg, x, y, z, d=None):
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=max(20, (seg or 8) * 2), radius1=r, radius2=0, depth=h)
    R = {None: Matrix.Identity(4), "-z": Matrix.Rotation(math.pi, 4, "X"), "y": Matrix.Rotation(math.radians(-90), 4, "X"), "-y": Matrix.Rotation(math.radians(90), 4, "X")}.get(d, Matrix.Identity(4))
    bmesh.ops.transform(bm, matrix=Matrix.Translation((x, y, z)) @ R, verts=bm.verts); _smooth(bm); return bm


def p_torus(R, r, x, y, z, axis=None, rs=6, ts=18):
    bm = bmesh.new(); U, V = max(40, (ts or 18) * 2), max(12, (rs or 6) * 2); rings = []
    for i in range(U):
        a = 2 * math.pi * i / U; ring = []
        for j in range(V):
            b = 2 * math.pi * j / V; rr = R + r * math.cos(b)
            ring.append(bm.verts.new((rr * math.cos(a), rr * math.sin(a), r * math.sin(b))))     # axis = Z (three default)
        rings.append(ring)
    for i in range(U):
        for j in range(V):
            a, b = rings[i], rings[(i + 1) % U]; bm.faces.new([a[j], b[j], b[(j + 1) % V], a[(j + 1) % V]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    Rm = {"y": Matrix.Rotation(math.radians(-90), 4, "X"), "x": Matrix.Rotation(math.radians(90), 4, "Y")}.get(axis, Matrix.Identity(4))
    bmesh.ops.transform(bm, matrix=Matrix.Translation((x, y, z)) @ Rm, verts=bm.verts); _smooth(bm); return bm


def p_sphere(r, x, y, z, sx=1, sy=1, sz=1):
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=14, radius=r)
    bmesh.ops.transform(bm, matrix=Matrix.Translation((x, y, z)) @ Matrix.Diagonal((sx or 1, sy or 1, sz or 1, 1)), verts=bm.verts); _smooth(bm); return bm


def p_fin(pts, t, x, splay=0):                            # outline (z, y) extruded across x, then rotated about z by splay
    P = [(pts[i], pts[i + 1]) for i in range(0, len(pts), 2)]
    bm = bmesh.new(); a = [bm.verts.new((-t / 2, y, z)) for z, y in P]; b = [bm.verts.new((t / 2, y, z)) for z, y in P]
    bm.faces.new(a); bm.faces.new(b[::-1])
    for i in range(len(P)):
        j = (i + 1) % len(P); bm.faces.new([a[i], a[j], b[j], b[i]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); _bevel(bm, min(0.004, t * 0.3), 1)
    bmesh.ops.transform(bm, matrix=Matrix.Translation((x, 0, 0)) @ Matrix.Rotation(splay or 0, 4, "Z"), verts=bm.verts); return bm


def _smooth(bm):
    for f in bm.faces: f.smooth = True


def merge(dst, src, mi):
    vm = {v: dst.verts.new(v.co) for v in src.verts}
    for f in src.faces:
        try: nf = dst.faces.new([vm[v] for v in f.verts]); nf.material_index = mi; nf.smooth = f.smooth
        except ValueError: pass
    src.free()


def _area(P):
    n = len(P); return abs(sum(P[i][0] * P[(i + 1) % n][1] - P[(i + 1) % n][0] * P[i][1] for i in range(n))) / 2


# ---------- one board ----------
def build_board(bid, spec, coll, root, at=(0, 0, 0)):
    for o in [o for o in coll.objects if o.name.startswith(f"board_{bid}") or o.name.startswith(f"nozzle_{bid}_")]: bpy.data.objects.remove(o, do_unlink=True)
    mats = board_mats(bid, spec["palette"]); MI = {s: i for i, s in enumerate(SLOTS)}
    bm = bmesh.new(); main = None; has_glow_slab = False
    for c in spec["calls"]:
        k, a = c[0], c[1:]
        if k == "slab":
            pts, t, top, mat = a[0], a[1], a[2], a[3]; mirror = a[4] if len(a) > 4 else False
            P = _outline(pts, mirror)
            if mat == "glow": has_glow_slab = True
            if mat in ("deck", "metal") and abs(top - 0.12) < 1e-3 and t >= 0.05 and (main is None or _area(P) > _area(main[0])): main = (P, t, top)
            merge(bm, p_slab(pts, t, top, mirror), MI[mat])
        elif k == "box": w, h, d, x, y, z, mat = a[:7]; r = (a[7:] + [0, 0, 0])[:3]; merge(bm, p_box(w, h, d, x, y, z, *[v or 0 for v in r]), MI[mat])
        elif k == "cyl": rt, rb, h, seg, x, y, z, mat = a[:8]; merge(bm, p_cyl(rt, rb, h, seg, x, y, z, a[8] if len(a) > 8 else None), MI[mat])
        elif k == "cone": r, h, seg, x, y, z, mat = a[:7]; merge(bm, p_cone(r, h, seg, x, y, z, a[7] if len(a) > 7 else None), MI[mat])
        elif k == "torus": R, r, x, y, z, mat = a[:6]; rest = (a[6:] + [None, 6, 18])[:3]; merge(bm, p_torus(R, r, x, y, z, rest[0], rest[1], rest[2]), MI[mat])
        elif k == "sphere": r, x, y, z, mat = a[:5]; sc = (a[5:] + [1, 1, 1])[:3]; merge(bm, p_sphere(r, x, y, z, *sc), MI[mat])
        elif k == "fin": pts, t, x, mat = a[:4]; merge(bm, p_fin(pts, t, x, a[4] if len(a) > 4 else 0), MI[mat])
    # upgrades on the main deck: grip tape, keel, neon edge strip
    if main:
        P, t, top = main; cx = sum(p[0] for p in P) / len(P); cz = sum(p[1] for p in P) / len(P)
        sc = lambda sx, sz: [(cx + (x - cx) * sx, cz + (z - cz) * sz) for x, z in P]
        zs = [z for x, z in P]; L = max(zs) - min(zs); W = max(x for x, z in P) - min(x for x, z in P)
        for fz in (cz + L * 0.2, cz - L * 0.2):                       # two grip foot pads where the rider stands (deck colour stays visible)
            merge(bm, p_box(min(0.24, W * 0.55), 0.004, min(0.2, L * 0.13), cx, top + 0.002, fz), MI["grip"])
        kz = _poly_solid(sc(0.5, 0.78), top - t + 0.002, 0.03); _bevel(kz, 0.006, 2, rims_only=True); merge(bm, kz, MI["metal"])
        if not has_glow_slab:
            e = _poly_solid(sc(1.02, 1.012), top - t * 0.35, 0.012); merge(bm, e, MI["glow"])
    # v02 detail pass (k22b_board_details.py exec'd into this namespace): turbine pods replace the solid shrouds
    v2 = globals().get("V2_DETAILS")
    if v2: v2(bm, bid, spec, main, MI)
    # nozzle shrouds (the game adds the glow ring + flame at each nozzle)
    for (x, y, z, r, d) in ([] if v2 else spec["nozzles"]):
        if d == "back": merge(bm, p_cyl(r * 1.3, r * 1.15, 0.07, 12, x, y, z + 0.035, "z"), MI["metal"])
        else: merge(bm, p_cyl(r * 1.15, r * 1.3, 0.05, 12, x, y + 0.025, z), MI["metal"])
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.transform(bm, matrix=TO_B, verts=bm.verts)
    me = bpy.data.meshes.new(f"board_{bid}"); bm.to_mesh(me); bm.free()
    for m in mats: me.materials.append(m)
    try: me.set_sharp_from_angle(angle=math.radians(40))
    except Exception: pass
    ob = bpy.data.objects.new(f"board_{bid}", me); coll.objects.link(ob); ob.parent = root; ob.location = at
    ob["style"] = bid; ob["name"] = spec["name"]
    for i, (x, y, z, r, d) in enumerate(spec["nozzles"]):
        e = bpy.data.objects.new(f"nozzle_{bid}_{i}_{d}_r{int(round(r * 1000))}", None); e.empty_display_type = "SPHERE"; e.empty_display_size = r
        coll.objects.link(e); e.parent = ob; e.location = TO_B @ Vector((x, y, z)); e["dir"] = d; e["r"] = r
    return ob


def build_hoverboards():
    spec = json.load(open(DATA, encoding="utf-8"))
    coll = bpy.data.collections.get("K22_hoverboards") or bpy.data.collections.new("K22_hoverboards")
    if coll.name not in bpy.context.scene.collection.children: bpy.context.scene.collection.children.link(coll)
    root = bpy.data.objects.get("shaddai_hoverboards")
    if not root: root = bpy.data.objects.new("shaddai_hoverboards", None); coll.objects.link(root)
    boards = {}
    for i, bid in enumerate(spec):
        boards[bid] = build_board(bid, spec[bid], coll, root, ((i % 5) * 1.3 - 2.6, (i // 5) * 2.4, 0))
    return root, coll, boards


def tri_count(coll):
    n = 0
    for o in coll.objects:
        if o.type == "MESH": n += sum(len(p.vertices) - 2 for p in o.data.polygons)
    return n
