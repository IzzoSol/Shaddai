# SHADDAI Kit 22b - hoverboard DETAIL pass (v02). exec AFTER k22_hoverboards.py into the same namespace; it sets V2_DETAILS,
# which build_board() calls on each board's bmesh (THREE frame: x right, y up, +z nose; metres) before the Blender transform.
# Owner 2026-10-15: "I like our styles, just a lil more nice" + refs (faceted armour over a black core, swept fins, glowing
# turbine pods / ring engines). Contract kept: same slots (hb_<id>_<slot>), same nozzle points (the game draws flames there),
# rider deck top stays 0.12 m at the foot pads.
#   turbine pods on every nozzle (open tube, coloured lip ring, stator blades, hub, glowing core)  - replaces the solid shrouds
#   kicked nose + tail armour wedges in the deck colour (decals in those zones re-laid on top) + nose chevron
#   faceted rim band in the trim colour  |  glowing circuit seams  |  swept tail fins on the speed boards
import bmesh, math
from mathutils import Matrix

KICK_NOSE, KICK_TAIL = 0.065, 0.05          # wedge lift at the tips (m)
ZONE_NOSE, ZONE_TAIL = 0.2, 0.17            # fraction of deck length that kicks
FINS = {                                     # x (mirrored), base y, rear z, height, outward splay (rad)
    "bluejet": (0.34, 0.205, -0.74, 0.19, 0.22),
    "hauler": (0.15, 0.135, -0.80, 0.16, 0.30),
    "redline": (0.11, 0.12, -0.74, 0.16, 0.30),
}


def _clip(P, zlo, zhi):                      # Sutherland-Hodgman against zlo <= z <= zhi
    def cut(poly, keep, zc):
        out = []
        for i in range(len(poly)):
            a, b = poly[i], poly[(i + 1) % len(poly)]
            ia, ib = keep(a[1]), keep(b[1])
            if ia: out.append(a)
            if ia != ib:
                t = (zc - a[1]) / (b[1] - a[1]); out.append((a[0] + (b[0] - a[0]) * t, zc))
        return out
    Q = cut(P, lambda z: z >= zlo, zlo)
    return cut(Q, lambda z: z <= zhi, zhi) if len(Q) > 2 else []


def _prism_var(P, ybot, ytop_fn):            # prism with a per-vertex top height (top face triangulated)
    n = len(P)
    if n < 3: return None
    bm = bmesh.new()
    lo = [bm.verts.new((x, ybot, z)) for x, z in P]; hi = [bm.verts.new((x, ytop_fn(z), z)) for x, z in P]
    area = sum(P[i][0] * P[(i + 1) % n][1] - P[(i + 1) % n][0] * P[i][1] for i in range(n))
    order = list(range(n)) if area < 0 else list(range(n))[::-1]
    try:
        bm.faces.new([hi[i] for i in order]); bm.faces.new([lo[i] for i in order[::-1]])
        for i in range(n):
            j = (i + 1) % n; a, b = (i, j) if area < 0 else (j, i)
            bm.faces.new([lo[a], lo[b], hi[b], hi[a]])
    except ValueError:
        bm.free(); return None
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def _ring(P, inset_x, inset_z, ybot, ytop, lift):   # band between the outline and an inset copy
    n = len(P); cx = sum(p[0] for p in P) / n; cz = sum(p[1] for p in P) / n
    Q = [(cx + (x - cx) * inset_x, cz + (z - cz) * inset_z) for x, z in P]
    bm = bmesh.new()
    ot = [bm.verts.new((x, ytop + lift(z), z)) for x, z in P]; ob = [bm.verts.new((x, ybot + lift(z), z)) for x, z in P]
    it = [bm.verts.new((x, ytop + lift(z), z)) for x, z in Q]; ib = [bm.verts.new((x, ybot + lift(z), z)) for x, z in Q]
    for i in range(n):
        j = (i + 1) % n
        for quad in ((ot[i], ot[j], it[j], it[i]), (ob[i], ib[i], ib[j], ob[j]), (ot[i], ob[i], ob[j], ot[j]), (it[i], it[j], ib[j], ib[i])):
            try: bm.faces.new(quad)
            except ValueError: pass
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def _lifted(bm, lift, ymin):                 # raise every vertex at/above ymin by lift(z)
    for v in bm.verts:
        if v.co.y >= ymin - 1e-6: v.co.y += lift(v.co.z)
    return bm


def p_tube(r_in, r_out_mouth, r_out_back, h, seg=20):   # open thick tube along local +Z, mouth at z=0
    bm = bmesh.new(); rings = []
    for (r, z) in ((r_out_mouth, 0.0), (r_out_back, h), (r_in, h), (r_in, 0.0)):
        rings.append([bm.verts.new((r * math.cos(2 * math.pi * i / seg), r * math.sin(2 * math.pi * i / seg), z)) for i in range(seg)])
    for k in range(4):
        a, b = rings[k], rings[(k + 1) % 4]
        for i in range(seg):
            j = (i + 1) % seg; bm.faces.new([a[i], a[j], b[j], b[i]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); _smooth(bm)
    return bm


def _ltorus(R, r, U, V):                     # light torus around local Z
    bm = bmesh.new(); rings = []
    for i in range(U):
        a = 2 * math.pi * i / U
        rings.append([bm.verts.new(((R + r * math.cos(2 * math.pi * j / V)) * math.cos(a), (R + r * math.cos(2 * math.pi * j / V)) * math.sin(a), r * math.sin(2 * math.pi * j / V))) for j in range(V)])
    for i in range(U):
        a, b = rings[i], rings[(i + 1) % U]
        for j in range(V): bm.faces.new([a[j], b[j], b[(j + 1) % V], a[(j + 1) % V]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); _smooth(bm); return bm


def _rawbox(w, h, d, rx=0.0):                # un-bevelled box (blades)
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0); bmesh.ops.scale(bm, vec=(w, h, d), verts=bm.verts)
    bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(rx, 3, "X")); return bm


def _disc(r, seg):                           # glowing core facing the mouth (-Z) and the back (+Z): a thin capped cylinder
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r, depth=0.006); return bm


def _place(bm, M):
    bmesh.ops.transform(bm, matrix=M, verts=bm.verts); return bm


def turbine_pod(dst, MI, x, y, z, r, d):
    # local frame: +Z points INTO the board from the mouth (back nozzle: +z; down nozzle: +y)
    M = Matrix.Translation((x, y, z)) @ (Matrix.Identity(4) if d == "back" else Matrix.Rotation(math.radians(-90), 4, "X"))
    depth = 0.09 if d == "back" else 0.05
    merge(dst, _place(p_tube(r * 1.02, r * 1.34, r * 1.18, depth), M), MI["metal"])
    lip = _ltorus(r * 1.2, r * 0.11, 20, 6); merge(dst, _place(lip, M), MI["trim"])
    nb = 8 if d == "back" else 6
    for k in range(nb):                       # stator blades, pitched like a fan
        a = 2 * math.pi * k / nb
        blade = _rawbox(r * 0.84, 0.006, 0.018, 0.5)
        merge(dst, _place(blade, M @ Matrix.Translation((0, 0, depth * 0.42)) @ Matrix.Rotation(a, 4, "Z") @ Matrix.Translation((r * 0.6, 0, 0))), MI["metal"])
    hub = p_cone(r * 0.26, r * 0.5, 5, 0, 0, 0, "-z"); merge(dst, _place(hub, M @ Matrix.Translation((0, 0, depth * 0.42))), MI["metal"])
    core = _disc(r * 0.98, 20); merge(dst, _place(core, M @ Matrix.Translation((0, 0, depth * 0.82))), MI["glow"])
    ring2 = _ltorus(r * 0.62, r * 0.05, 16, 4); merge(dst, _place(ring2, M @ Matrix.Translation((0, 0, depth * 0.7))), MI["glow"])


def v2_details(bm, bid, spec, main, MI):
    for (x, y, z, r, d) in spec["nozzles"]: turbine_pod(bm, MI, x, y, z, r, d)
    if bid in FINS:
        fx, fy, fz, fh, sp = FINS[bid]
        for sgn in (-1, 1):
            pts = [fz + 0.34, fy, fz + 0.02, fy, fz - 0.1, fy + fh, fz + 0.0, fy + fh * 0.95]
            merge(bm, p_fin(pts, 0.022, sgn * fx, sgn * sp), MI["accent"])
            merge(bm, p_fin([fz - 0.035, fy + fh * 0.55, fz - 0.07, fy + fh, fz - 0.045, fy + fh, fz - 0.015, fy + fh * 0.55], 0.02, sgn * fx, sgn * sp), MI["glow"])
    if not main: return
    P, t, top = main; mat = None
    for c in spec["calls"]:
        if c[0] == "slab" and abs(c[3] - top) < 1e-3 and c[4] in ("deck", "metal") and c[2] == t: mat = c[4]; break
    mat = mat or "deck"
    zs = [p[1] for p in P]; zmin, zmax = min(zs), max(zs); L = zmax - zmin; W = max(p[0] for p in P) - min(p[0] for p in P)
    zn0, zt1 = zmax - ZONE_NOSE * L, zmin + ZONE_TAIL * L

    def lift(z):
        if z > zn0: return KICK_NOSE * ((z - zn0) / (zmax - zn0)) ** 1.7
        if z < zt1: return KICK_TAIL * ((zt1 - z) / (zt1 - zmin)) ** 1.7
        return 0.0
    # kicked wedges (sliced so the top follows the curve)
    for (a, b) in ((zn0, zmax), (zmin, zt1)):
        for k in range(5):
            za, zb = a + (b - a) * k / 5, a + (b - a) * (k + 1) / 5
            S = _clip(P, za, zb)
            S = [(sx * 0.985, sz) for sx, sz in S]
            w = _prism_var(S, top - 0.002, lambda z: top + 0.004 + lift(z))
            if w: merge(bm, w, MI[mat])
    # decals that touch a kick zone are re-laid on the wedge
    for c in spec["calls"]:
        if c[0] != "slab" or c[3] <= top + 0.004 or c[2] > 0.02: continue
        pts, dt, dtop, dmat = c[1], c[2], c[3], c[4]; mir = c[5] if len(c) > 5 else False
        Pd = _outline(pts, mir)
        if not any(pz > zn0 or pz < zt1 for _, pz in Pd): continue
        merge(bm, _lifted(p_slab(pts, dt, dtop + 0.004, mir), lift, top - 1), MI[dmat])
    # faceted rim band (trim) riding the kick
    merge(bm, _ring(P, 1 - 0.036 / max(W, 0.1), 1 - 0.036 / max(L, 0.1), top - 0.002, top + 0.0075, lift), MI["trim"])
    # glowing circuit seams + nose chevron
    S = _clip(P, zt1 + 0.03, zn0 - 0.03)
    if S:
        hw = min(abs(p[0]) for p in _clip(P, zt1 + 0.02, zt1 + 0.04) + _clip(P, zn0 - 0.04, zn0 - 0.02) or [(W / 2, 0)])
        sx = max(0.04, hw * 0.62); seg = (zn0 - zt1) - 0.08
        for sgn in (-1, 1):
            merge(bm, p_box(0.007, 0.003, seg, sgn * sx, top + 0.0015, (zn0 + zt1) / 2), MI["glow"])
            merge(bm, p_box(0.007, 0.003, 0.06, sgn * (sx + 0.02), top + 0.0015, zn0 - 0.07, 0, sgn * 0.6, 0), MI["glow"])
    cz = zmax - 0.07 * L
    for sgn in (-1, 1):
        ch = p_box(0.012, 0.004, 0.07, sgn * 0.022, top + 0.006, cz, 0, -sgn * 0.62, 0)
        merge(bm, _lifted(ch, lift, top), MI["glow"])


V2_DETAILS = v2_details
