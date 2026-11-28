# SHADDAI Kit 5b - race-ship DETAIL pass (v02). Run inside Blender 5.x after k1_tower.py + k5_ships.py are exec'd into the
# same namespace (uses SHIPS, BASE, _lin, PAL). Adds ONE child mesh "<ship>_detail" under each existing K5 hull, so the
# silhouette, hooks (hook_exhaust_*, saddle_*) and the game contract stay identical. Owner refs 2026-10-15: desert pod flyer
# (huge glowing twin exhaust) + VECTOR racer (twin turbine pods, canopy glass, splitter, livery). Blender frame: nose -Y,
# tail +Y, Z up, metres; hull floor at BASE.
#   turbine housings on every thruster (tapered shroud, intake lip, 8 stator blades, recessed glowing core, glow lip ring)
#   glass canopy + frame  |  front splitter blade + glowing end plates  |  flank intakes with slats + glow slit
#   rear-deck vent greebles  |  sensor nubs + antenna  |  belly hover strips (emissive)
import bpy, bmesh, math
from mathutils import Matrix, Vector


def _mat(name, rgb, metal=0.0, rough=0.5, emit=0.0, alpha=1.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True; b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*rgb, 1); b.inputs["Metallic"].default_value = metal; b.inputs["Roughness"].default_value = rough
    b.inputs["Emission Color"].default_value = (*rgb, 1); b.inputs["Emission Strength"].default_value = emit
    b.inputs["Alpha"].default_value = alpha
    if alpha < 1:
        try: m.surface_render_method = "BLENDED"
        except Exception: pass
        try: m.blend_method = "BLEND"
        except Exception: pass
    return m


def _bevel(bm, w, seg=2, ang=30):
    bm.normal_update()
    es = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(ang)]
    if es and w > 0: bmesh.ops.bevel(bm, geom=es, offset=w, segments=seg, profile=0.5, affect="EDGES", clamp_overlap=True)


class D:
    """detail mesh accumulator: every part is a bevelled solid merged in with a material index"""
    def __init__(s): s.bm = bmesh.new()
    def _merge(s, src, mi, smooth=True):
        vm = {v: s.bm.verts.new(v.co) for v in src.verts}
        for f in src.faces:
            try: nf = s.bm.faces.new([vm[v] for v in f.verts]); nf.material_index = mi; nf.smooth = smooth
            except ValueError: pass
        src.free()
    def box(s, c, size, mi, rot=None, bev=0.01):
        bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0); bmesh.ops.scale(bm, vec=size, verts=bm.verts)
        _bevel(bm, min(bev, min(size) * 0.3), 2)
        M = Matrix.Translation(c) @ (rot or Matrix.Identity(4)); bmesh.ops.transform(bm, matrix=M, verts=bm.verts); s._merge(bm, mi, False)
    def tube(s, c, r0, r1, length, mi, seg=32, axis="Y", cap=True, bev=0.012):
        bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=cap, segments=seg, radius1=r0, radius2=r1, depth=length)
        _bevel(bm, min(bev, length * 0.2), 2)
        R = {"Y": Matrix.Rotation(math.radians(-90), 4, "X"), "X": Matrix.Rotation(math.radians(90), 4, "Y"), "Z": Matrix.Identity(4)}[axis]
        bmesh.ops.transform(bm, matrix=Matrix.Translation(c) @ R, verts=bm.verts); s._merge(bm, mi)
    def ring(s, c, R, r, mi, axis="Y", U=40, V=10, sx=1.0, sy=1.0):
        bm = bmesh.new(); rings = []
        for i in range(U):
            a = 2 * math.pi * i / U; rr = []
            for j in range(V):
                b = 2 * math.pi * j / V; q = R + r * math.cos(b); rr.append(bm.verts.new((q * math.cos(a), q * math.sin(a), r * math.sin(b))))
            rings.append(rr)
        for i in range(U):
            for j in range(V):
                A, B = rings[i], rings[(i + 1) % U]; bm.faces.new([A[j], B[j], B[(j + 1) % V], A[(j + 1) % V]])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        Rm = {"Y": Matrix.Rotation(math.radians(90), 4, "X"), "X": Matrix.Rotation(math.radians(90), 4, "Y"), "Z": Matrix.Identity(4)}[axis]
        bmesh.ops.transform(bm, matrix=Matrix.Translation(c) @ Matrix.Diagonal((sx, sy, 1, 1)) @ Rm, verts=bm.verts); s._merge(bm, mi)
    def ellipsoid(s, c, rx, ry, rz, mi, cut_below=None):
        bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=32, v_segments=16, radius=1.0)
        if cut_below is not None:
            bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < cut_below - 1e-4], context="VERTS")
        bmesh.ops.transform(bm, matrix=Matrix.Translation(c) @ Matrix.Diagonal((rx, ry, rz, 1)), verts=bm.verts); s._merge(bm, mi)
    def finish(s, name, mats, coll, parent):
        old = bpy.data.objects.get(name)
        if old: bpy.data.objects.remove(old, do_unlink=True)
        bmesh.ops.recalc_face_normals(s.bm, faces=s.bm.faces)
        me = bpy.data.meshes.new(name); s.bm.to_mesh(me); s.bm.free()
        for m in mats: me.materials.append(m)
        try: me.set_sharp_from_angle(angle=math.radians(35))
        except Exception: pass
        o = bpy.data.objects.new(name, me); coll.objects.link(o); o.parent = parent; return o


def _hull_at(S, f, hw):
    """(half width m, z bottom, z top) of the hull at length fraction f (+0.5 nose .. -0.5 tail)"""
    hs = S["hull"]
    for a, b in zip(hs, hs[1:]):
        if b[0] <= f <= a[0]:
            u = (a[0] - f) / (a[0] - b[0]); L = lambda i: a[i] + (b[i] - a[i]) * u
            return hw * L(1), BASE + L(2), BASE + L(3)
    e = hs[0] if f > hs[0][0] else hs[-1]; return hw * e[1], BASE + e[2], BASE + e[3]


def detail_ship(sid):
    S = SHIPS[sid]; L, W = S["L"], S["W"]; hw = W / 2; name = f"shaddai_ship_{sid}"
    hull = bpy.data.objects[name]; coll = hull.users_collection[0]
    acc = _lin(S["stripe"]); body = _lin(S["body"])
    mats = [_mat("shipd_gunmetal", (0.035, 0.04, 0.05), 0.9, 0.32), _mat("shipd_dark", (0.008, 0.009, 0.012), 0.3, 0.7),
            _mat(f"shipd_glow_{sid}", acc, 0, 0.3, 9.0), _mat("shipd_core", (0.35, 0.95, 1.0), 0, 0.2, 14.0),
            _mat("shipd_glass", (0.02, 0.05, 0.07), 0.1, 0.03, 0, 0.42), _mat(f"shipd_body_{sid}", body, 0.55, 0.35),
            _mat("shipd_chrome", (0.8, 0.82, 0.85), 1.0, 0.12)]
    GM, DK, GL, CO, GS, BD, CH = range(7)
    d = D(); ztop_max = BASE + max(r[3] for r in S["hull"])

    # 1. turbine housings (mouth exactly at the exhaust hook: y = L/2 + 0.1)
    for (x, z, r) in S["thr"]:
        cx, cz = x * hw, BASE + z; ym = L / 2 + 0.1; ln = 0.62
        gap = min([math.hypot(cx - x2 * hw, cz - BASE - z2) for (x2, z2, r2) in S["thr"] if (x2, z2) != (x, z)] or [9])
        R = min(r * 1.32, gap * 0.49)                                                      # stacked thrusters never intersect
        d.tube((cx, ym - ln / 2, cz), R * 0.92, R, ln, BD, 40, cap=False)               # open shroud (body colour), flares to the mouth
        d.ring((cx, ym, cz), R * 0.97, R * 0.09, CH, "Y", 48, 10)                        # chrome lip
        d.ring((cx, ym + 0.005, cz), R * 0.8, R * 0.05, GL, "Y", 40, 8)                  # accent glow lip
        d.tube((cx, ym - 0.12, cz), R * 0.78, R * 0.78, 0.24, DK, 32, cap=False)          # dark throat
        d.tube((cx, ym - 0.2, cz), R * 0.62, R * 0.62, 0.03, CO, 32)                      # glowing core disc (recessed)
        d.tube((cx, ym - 0.17, cz), R * 0.16, R * 0.22, 0.12, GM, 20)                     # centre spike
        for k in range(8):                                                                 # stator blades
            a = k * math.pi / 4
            d.box((cx + math.cos(a) * R * 0.45, ym - 0.1, cz + math.sin(a) * R * 0.45), (R * 0.62, 0.05, 0.022), GM,
                  Matrix.Rotation(a, 4, "Y"), 0.004)
        for k in range(3):                                                                 # shroud bands
            d.ring((cx, ym - 0.5 + k * 0.14, cz), R * (0.93 + 0.025 * k), 0.012, GM, "Y", 40, 6)
    # 2. canopy glass + frame
    f0, f1, ch, ck = S["cab"]; zt = ztop_max - 0.06; cw = hw * ck; cyc = -((f0 + f1) / 2) * L; cl = (f0 - f1) * L / 2
    d.ellipsoid((0, cyc, zt - 0.02), cw * 1.06, cl * 1.04, ch * 1.08, GS, cut_below=0.0)
    d.ring((0, cyc, zt - 0.01), 1.0, 0.025, GM, "Z", 48, 8, cw * 1.08, cl * 1.06)          # oval frame round the glass
    # 3. front splitter + end plates
    fs = min(0.42, S["hull"][1][0] + 0.02); w_, zb, _ = _hull_at(S, fs, hw); sw = max(w_ * 1.5, hw * 0.55)
    d.box((0, -fs * L - 0.05, zb + 0.02), (sw * 2, 0.34, 0.035), BD, None, 0.012)
    for sx in (-1, 1):
        d.box((sx * sw, -fs * L - 0.05, zb + 0.07), (0.04, 0.38, 0.13), GM, None, 0.01)
        d.box((sx * (sw + 0.022), -fs * L - 0.05, zb + 0.07), (0.008, 0.3, 0.05), GL, None, 0.002)
    # 4. flank intakes
    fi = 0.04; w2, zb2, zt2 = _hull_at(S, fi, hw); zc = (zb2 + zt2) / 2
    for sx in (-1, 1):
        d.box((sx * (w2 * 0.96), -fi * L, zc), (0.12, 0.62, 0.2), DK, None, 0.02)
        for k in range(4): d.box((sx * (w2 * 0.96 + 0.05), -fi * L - 0.22 + k * 0.15, zc), (0.025, 0.035, 0.17), GM, None, 0.004)
        d.box((sx * (w2 * 0.96 + 0.065), -fi * L, zc - 0.11), (0.012, 0.56, 0.018), GL, None, 0.002)
    # 5. rear-deck vents (behind the canopy)
    fv = f1 - 0.1; w3, _, zt3 = _hull_at(S, fv, hw)
    for sx in (-1, 1):
        for k in range(4): d.box((sx * w3 * 0.38, -fv * L + k * 0.11, zt3 - 0.01), (w3 * 0.3, 0.06, 0.03), DK if k % 2 else GM, None, 0.006)
    # 6. sensor nubs + antenna
    d.tube((0, -0.38 * L, _hull_at(S, 0.38, hw)[2] + 0.01), 0.05, 0.035, 0.05, CH, 16, "Z")
    d.tube((hw * 0.12, -(f1 - 0.05) * L, zt + 0.2), 0.008, 0.012, 0.42, GM, 8, "Z")
    d.ellipsoid((hw * 0.12, -(f1 - 0.05) * L, zt + 0.42), 0.025, 0.025, 0.025, GL)
    # 7. belly hover strips
    w4, zb4, _ = _hull_at(S, 0.0, hw)
    for sx in (-1, 1): d.box((sx * w4 * 0.5, 0.0, zb4 - 0.012), (0.06, L * 0.55, 0.02), CO, None, 0.006)

    return d.finish(name + "_detail", mats, coll, hull)


def detail_all():
    return {sid: detail_ship(sid) for sid in SHIPS}
