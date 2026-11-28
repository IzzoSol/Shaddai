# SHADDAI Kit 24 - naval battle boats (owner ref 2026-10-15: tall-ship broadside video). Run inside Blender 5.x after
# k5b_ship_details.py is exec'd into the same namespace (reuses D, _mat, _bevel).
# Contract = Shaddai-3d public/world-naval-view.js boatMesh(): metres, three frame (x right, y up, +z bow), built here in
# three coordinates and turned to Blender (x, -z, y) at the end. Water line ~y 0.7 is applied by the game (arena root).
#   naval_galleon  : lofted carvel hull with sheer + tumblehome, stern castle with lit windows, 3 masts, 6 billowed square
#                    sails + jib, bowsprit, rudder, gold rails, 4 gunports + cannons per side at the broadside muzzles
#                    (world-broadside.js MUZ: x +-2.5, y 1.4, z -3.3..+3.3)
#   naval_skimmer  : energy hydrofoil - wedge hull, glass canopy, outrigger pontoons on struts, glow fins, nose cannon
#   naval_nautilus : submarine - lofted pressure hull, conning tower + windows, shrouded propeller, dive planes, portholes
# Materials: naval_trim = TEAM colour (the game re-tints it per team); everything else fixed.
import bpy, bmesh, math
from mathutils import Matrix, Vector

TO_B = Matrix.Rotation(math.radians(90), 4, "X")


def _smooth_stations(st, sub):
    """Catmull-Rom resample of the station list (every column) so sheer, keel and beam run as smooth curves"""
    out = []
    for i in range(len(st) - 1):
        p0, p1, p2, p3 = st[max(i - 1, 0)], st[i], st[i + 1], st[min(i + 2, len(st) - 1)]
        for k in range(sub):
            t = k / sub; t2, t3 = t * t, t * t * t
            out.append(tuple(0.5 * (2 * p1[c] + (-p0[c] + p2[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3) for c in range(4)))
    out.append(st[-1]); return out


def loft_hull(d, stations, mi, ring=18, power=0.55, deck_mi=None, deck_drop=0.55):
    """stations: (z, half_w, keel_y, top_y). U-section: top-left -> keel -> top-right; deck plane deck_drop below the top."""
    secs = []; stations = _smooth_stations(stations, 4)
    for (z, w, ky, ty) in stations:
        pts = []
        for k in range(ring + 1):
            a = -math.pi / 2 + math.pi * k / ring; c = abs(math.cos(a))
            x = w * math.sin(a) * (1.0 - 0.06 * (1 - c));                                   # slight tumblehome near the rail
            pts.append((x, ty - (ty - ky) * (c ** power), z))
        secs.append(pts)
    bm = bmesh.new(); V = [[bm.verts.new(p) for p in s] for s in secs]
    for i in range(len(V) - 1):
        for k in range(ring):
            bm.faces.new([V[i][k], V[i][k + 1], V[i + 1][k + 1], V[i + 1][k]])
    bm.faces.new(V[0][::-1])                                                                   # transom (stern)
    bm.faces.new(V[-1])                                                                        # stem cap
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces: f.smooth = True
    d._merge(bm, mi)
    if deck_mi is not None:                                                                    # deck planks inside the bulwark
        db = bmesh.new(); L = []; R = []
        for (z, w, ky, ty) in stations: L.append(db.verts.new((-w * 0.9, ty - deck_drop, z))); R.append(db.verts.new((w * 0.9, ty - deck_drop, z)))
        for i in range(len(L) - 1): db.faces.new([L[i], R[i], R[i + 1], L[i + 1]])
        d._merge(db, deck_mi, False)


def sail(d, cx, cy, cz, w, h, bulge, mi, nu=10, nv=8, taper=0.12):
    """square sail hanging from a yard at (cx, cy+h/2, cz): billows toward +z (bow), slight taper at the foot"""
    bm = bmesh.new(); G = []
    for j in range(nv + 1):
        v = j / nv; row = []; ww = w * (1 - taper * v)
        for i in range(nu + 1):
            u = i / nu; x = cx + (u - 0.5) * ww
            row.append(bm.verts.new((x, cy + h / 2 - v * h, cz + bulge * math.sin(math.pi * u) * math.sin(math.pi * (0.15 + 0.85 * v)))))
        G.append(row)
    for j in range(nv):
        for i in range(nu): bm.faces.new([G[j][i], G[j][i + 1], G[j + 1][i + 1], G[j + 1][i]])
    for f in bm.faces: f.smooth = True
    d._merge(bm, mi)


def tri_sail(d, a, b, c, mi, n=6, bulge=0.25):
    bm = bmesh.new(); A, B, C = Vector(a), Vector(b), Vector(c); rows = []
    nrm = (B - A).cross(C - A).normalized()
    for j in range(n + 1):
        row = []
        for i in range(n + 1 - j):
            u, v = i / n, j / n; p = A + (B - A) * u + (C - A) * v; w = 1 - u - v
            row.append(bm.verts.new(p + nrm * bulge * 4 * u * v * w * 2.2))
        rows.append(row)
    for j in range(n):
        for i in range(n - j):
            bm.faces.new([rows[j][i], rows[j][i + 1], rows[j + 1][i]])
            if i < n - j - 1: bm.faces.new([rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]])
    for f in bm.faces: f.smooth = True
    d._merge(bm, mi)


def rod(d, a, b, r, mi, seg=10):
    """cylinder from point a to b (three coords)"""
    A, B = Vector(a), Vector(b); L = (B - A).length; bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r * 0.85, depth=L)
    q = Vector((0, 0, 1)).rotation_difference((B - A).normalized()).to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=Matrix.Translation((A + B) / 2) @ q, verts=bm.verts)
    for f in bm.faces: f.smooth = True
    d._merge(bm, mi)


def _mats(prefix):
    return [_mat(prefix + "wood", (0.13, 0.06, 0.025), 0.0, 0.62), _mat(prefix + "deck", (0.32, 0.2, 0.1), 0.0, 0.7),
            _mat(prefix + "sail", (0.86, 0.8, 0.66), 0.0, 0.85), _mat("naval_iron", (0.03, 0.03, 0.035), 0.85, 0.35),
            _mat("naval_gold", (0.75, 0.52, 0.16), 1.0, 0.3), _mat("naval_trim", (0.7, 0.12, 0.1), 0.2, 0.45),
            _mat("naval_lamp", (1.0, 0.62, 0.25), 0, 0.3, 6.0), _mat("naval_dark", (0.01, 0.01, 0.012), 0.2, 0.8),
            _mat("naval_glass", (0.03, 0.08, 0.1), 0.1, 0.05, 0, 0.45), _mat("naval_glow", (0.35, 0.95, 1.0), 0, 0.2, 9.0),
            _mat("naval_hullmetal", (0.12, 0.15, 0.18), 0.8, 0.35)]
WD, DK, SL, IR, GD, TR, LP, DA, GS, GW, HM = range(11)


def build_galleon(d):
    st = [(-5.0, 2.0, 0.25, 3.7), (-4.2, 2.3, -0.2, 3.55), (-3.0, 2.42, -0.42, 2.55), (-1.0, 2.48, -0.5, 2.4), (1.5, 2.45, -0.5, 2.42),
          (3.5, 2.25, -0.42, 2.6), (5.2, 1.7, -0.25, 2.9), (6.4, 0.95, 0.05, 3.15), (7.25, 0.12, 0.55, 3.3)]
    loft_hull(d, st, WD, 20, 0.55, DK, 0.6)
    d.box((0, 3.55 - 0.6, -4.4), (4.2, 0.12, 1.4), DK, None, 0.02)                                   # stern-castle deck
    sm = [p for p in _smooth_stations(st, 6) if -4.85 <= p[0] <= 6.7]
    for sx in (-1, 1):                                                                                  # gold rail + team band + wale, following the smooth sheer
        for a, b in zip(sm, sm[1:]):
            rod(d, (sx * a[1] * 0.97, a[3] + 0.02, a[0]), (sx * b[1] * 0.97, b[3] + 0.02, b[0]), 0.07, GD, 8)
            rod(d, (sx * a[1] * 1.0, a[3] - 0.55, a[0]), (sx * b[1] * 1.0, b[3] - 0.55, b[0]), 0.13, TR, 8)
            if a[0] < 5.6: rod(d, (sx * a[1] * 1.02, 0.95, a[0]), (sx * b[1] * 1.02, 0.95, b[0]), 0.07, DA, 6)
        for z in (-3.3, -1.1, 1.1, 3.3):                                                                # gunports + cannons (broadside muzzles)
            d.box((sx * 2.42, 1.4, z), (0.14, 0.6, 0.7), DA, None, 0.02)
            d.box((sx * 2.47, 1.72, z), (0.08, 0.1, 0.82), TR, None, 0.01)
            rod(d, (sx * 2.0, 1.4, z), (sx * 2.78, 1.4, z), 0.13, IR, 12)
            d.ring((sx * 2.78, 1.4, z), 0.13, 0.04, IR, "X", 16, 6)
    for i in range(5): d.box((-1.6 + i * 0.8, 2.75, -5.03), (0.42, 0.55, 0.06), LP, None, 0.01)       # stern windows
    d.box((0, 3.95, -5.0), (4.2, 0.1, 0.1), GD, None, 0.02)
    d.ellipsoid((0, 4.25, -4.95), 0.16, 0.24, 0.16, LP)                                               # stern lantern
    rod(d, (0, 4.0, -4.95), (0, 4.1, -4.95), 0.04, GD)
    d.box((0, 0.6, -5.15), (0.16, 2.4, 0.9), WD, None, 0.03)                                          # rudder
    rod(d, (0, 2.9, 6.6), (0, 4.2, 10.0), 0.12, WD, 10)                                              # bowsprit
    d.ellipsoid((0, 2.6, 7.0), 0.22, 0.5, 0.35, GD)                                                   # figurehead
    for (z, H, s) in ((-2.6, 9.0, 0.85), (0.6, 11.2, 1.0), (3.6, 10.0, 0.92)):                        # masts, yards, sails, crow's nest
        rod(d, (0, 2.0, z), (0, 2.0 + H, z), 0.17 * s + 0.04, WD, 12)
        for (yy, ww, hh) in ((2.0 + H * 0.38, 5.4 * s, 3.0 * s), (2.0 + H * 0.72, 4.3 * s, 2.5 * s)):
            rod(d, (-ww / 2 - 0.3, yy + hh / 2, z + 0.25), (ww / 2 + 0.3, yy + hh / 2, z + 0.25), 0.09, WD, 8)
            sail(d, 0, yy, z + 0.32, ww, hh, 0.55 * s, SL)
        d.tube((0, 2.0 + H * 0.88, z), 0.55, 0.62, 0.35, WD, 16, "Y")
        d.box((0, 2.0 + H + 0.25, z), (0.04, 0.5, 0.75), TR, None, 0.005)                             # team pennant
    tri_sail(d, (0, 4.1, 9.7), (0, 11.0, 3.75), (0, 3.3, 4.3), SL)                                     # jib
    for sx in (-1, 1):                                                                                  # shrouds (lines down to the rails)
        for (z, H) in ((-2.6, 9.0), (0.6, 11.2), (3.6, 10.0)):
            for k in (-0.5, 0.5): rod(d, (0, 2.0 + H * 0.86, z), (sx * 2.35, 2.55, z + k), 0.018, DA, 4)


def build_skimmer(d):
    st = [(-3.1, 1.1, 0.35, 1.0), (-2.2, 1.35, 0.15, 1.1), (-0.5, 1.4, 0.05, 1.15), (1.2, 1.15, 0.12, 1.05), (2.4, 0.7, 0.3, 0.95), (3.1, 0.1, 0.55, 0.8)]
    loft_hull(d, st, HM, 16, 0.9)
    d.ellipsoid((0, 1.1, -0.2), 0.7, 0.55, 1.35, GS, cut_below=0.0)
    d.ring((0, 1.1, -0.2), 1.0, 0.04, DA, "Y", 40, 6, 0.72, 1.37)
    for sx in (-1, 1):
        d.tube((sx * 1.55, 0.3, -0.3), 0.26, 0.26, 4.2, HM, 18, "Z")                                  # pontoon
        d.ellipsoid((sx * 1.55, 0.3, 1.8), 0.26, 0.26, 0.5, HM)
        d.box((sx * 1.2, 0.65, 0.3), (0.75, 0.08, 0.5), DA, None, 0.02); d.box((sx * 1.2, 0.65, -1.4), (0.75, 0.08, 0.5), DA, None, 0.02)
        d.box((sx * 1.55, 0.3, -2.45), (0.1, 0.1, 0.06), GW, None, 0.01)
        d.box((sx * 1.82, 0.32, -0.3), (0.03, 0.05, 3.6), TR, None, 0.005)
        d.box((sx * 0.75, 1.25, -2.5), (0.08, 0.75, 1.1), TR, Matrix.Rotation(sx * 0.35, 4, "Z"), 0.01)  # tail fins
        d.box((sx * 0.85, 1.3, -2.5), (0.02, 0.5, 0.8), GW, Matrix.Rotation(sx * 0.35, 4, "Z"), 0.003)
    rod(d, (0, 0.85, 2.0), (0, 0.85, 3.4), 0.08, IR, 12); d.ring((0, 0.85, 3.4), 0.1, 0.03, GW, "Z", 16, 6)  # energy cannon
    d.box((0, 0.6, -3.05), (1.6, 0.25, 0.08), GW, None, 0.01)                                         # stern glow bar


def build_nautilus(d):
    st = [(-3.9, 0.15, -0.25, 0.55), (-3.4, 0.75, -0.95, 1.05), (-2.4, 1.25, -1.15, 1.4), (0, 1.35, -1.2, 1.5), (2.2, 1.3, -1.15, 1.45), (3.3, 0.95, -0.9, 1.15), (4.0, 0.3, -0.35, 0.6)]
    loft_hull(d, st, HM, 22, 1.6)
    d.box((0, 1.95, -0.4), (1.1, 1.3, 2.1), HM, None, 0.12)                                           # conning tower
    d.box((0, 2.62, -0.4), (1.15, 0.08, 2.15), TR, None, 0.02)
    d.box((0.0, 2.15, 0.66), (0.7, 0.25, 0.04), LP, None, 0.01)                                     # bridge window
    for sx in (-1, 1):
        for k in range(3): d.ellipsoid((sx * 0.56, 2.0, -0.9 + k * 0.45), 0.03, 0.12, 0.12, LP)       # tower windows
        for k in range(5): d.ring((sx * 1.33, 0.35, -2.2 + k * 1.1), 0.16, 0.04, GD, "X", 20, 6); d.ellipsoid((sx * 1.3, 0.35, -2.2 + k * 1.1), 0.05, 0.13, 0.13, GW)   # portholes
        d.box((sx * 1.6, 0.0, 2.4), (0.9, 0.08, 0.6), HM, None, 0.03)                                  # bow dive planes
        d.box((sx * 0.9, 0.2, -3.3), (0.9, 0.07, 0.5), HM, None, 0.03)                                 # stern planes
    rod(d, (0.35, 2.6, -0.1), (0.35, 3.9, -0.1), 0.05, IR, 8)                                        # periscope
    rod(d, (0.35, 3.9, -0.1), (0.35, 3.9, 0.25), 0.06, IR, 8)
    d.tube((0, 0.15, -4.25), 0.62, 0.7, 0.55, HM, 24, "Z", cap=False)                                 # propeller shroud
    d.ring((0, 0.15, -4.5), 0.7, 0.05, TR, "Z", 32, 6)
    for k in range(5):
        a = k * 2 * math.pi / 5; d.box((math.cos(a) * 0.3, 0.15 + math.sin(a) * 0.3, -4.25), (0.5, 0.06, 0.16), GD, Matrix.Rotation(a, 4, "Z") @ Matrix.Rotation(0.5, 4, "X"), 0.01)
    d.ellipsoid((0, 0.15, -4.25), 0.12, 0.12, 0.2, GD)
    d.ellipsoid((0, 0.35, 3.95), 0.2, 0.2, 0.1, LP)                                                   # bow searchlight
    d.box((0, 1.52, 1.4), (0.5, 0.05, 2.6), TR, None, 0.01)                                           # deck stripe


def build_naval():
    coll = bpy.data.collections.get("K24_naval") or bpy.data.collections.new("K24_naval")
    if coll.name not in bpy.context.scene.collection.children: bpy.context.scene.collection.children.link(coll)
    root = bpy.data.objects.get("shaddai_naval")
    if not root: root = bpy.data.objects.new("shaddai_naval", None); coll.objects.link(root)
    out = {}
    for i, (name, fn) in enumerate((("naval_galleon", build_galleon), ("naval_skimmer", build_skimmer), ("naval_nautilus", build_nautilus))):
        d = D(); fn(d)
        bmesh.ops.transform(d.bm, matrix=TO_B, verts=d.bm.verts)
        o = d.finish(name, _mats("naval_"), coll, root); o.location = (i * 9 - 9, 0, 0); out[name] = o
    for m in ("naval_sail",):
        mm = bpy.data.materials.get(m)
        if mm: mm.use_backface_culling = False
    return root, coll, out
