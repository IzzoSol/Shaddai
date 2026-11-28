# SHADDAI Kit 25b - hoverskate park RIDEABLE WALLS (owner 2026-10-15: "taller walls on the side like cylinder or abstract and intricate
# wall placements and protruding wall placements" + "glide on walls with spark effects"). Run inside Blender 5.x after k5b_ship_details.py.
# Three frame, metres, origin = ground at the middle of the ride face, +z = toward the park centre (the side you ride).
#   wall_curve    40 m arc of the park rim (R 150, concave toward the centre), 10 m tall, gold coping, two glow seams, spark strip
#   wall_fin      protruding buttress: 2.4 m thick, 10 m out from its wall, 8 m tall wedge top; both flanks rideable
#   wall_facet    28 m freestanding abstract wall: 7 leaning panels (6-11 m) with glow seams; both faces rideable
# FACES (exported to the placement JSON by the game generator): rideable face polylines [[x, z], ...] + [y0, y1] in piece-local metres.
import bpy, bmesh, math
from mathutils import Matrix, Vector

TO_B = Matrix.Rotation(math.radians(90), 4, "X")
RW = 150.0; ARC = 40.0 / RW; H = 10.0; T = 1.6


def _wmats():
    return [_mat("park_obsidian", (0.012, 0.014, 0.02), 0.6, 0.35), _mat("park_gold", (0.8, 0.56, 0.18), 1.0, 0.28),
            _mat("park_emerald", (0.0, 1.0, 0.45), 0, 0.3, 8.0), _mat("wall_panel", (0.035, 0.045, 0.06), 0.75, 0.22),
            _mat("wall_spark", (1.0, 0.55, 0.15), 0, 0.3, 4.0)]
OB, GD, EM, PL, SP = range(5)


def _strip(d, pts_in, pts_out, y0, y1, mi):
    """closed solid between an inner and outer polyline (same length), from y0 to y1"""
    bm = bmesh.new(); n = len(pts_in)
    A = [bm.verts.new((x, y0, z)) for x, z in pts_in]; B = [bm.verts.new((x, y1, z)) for x, z in pts_in]
    C = [bm.verts.new((x, y0, z)) for x, z in pts_out]; E = [bm.verts.new((x, y1, z)) for x, z in pts_out]
    for i in range(n - 1):
        bm.faces.new([A[i], A[i + 1], B[i + 1], B[i]]); bm.faces.new([C[i + 1], C[i], E[i], E[i + 1]])
        bm.faces.new([B[i], B[i + 1], E[i + 1], E[i]]); bm.faces.new([A[i + 1], A[i], C[i], C[i + 1]])
    bm.faces.new([A[0], B[0], E[0], C[0]]); bm.faces.new([A[-1], C[-1], E[-1], B[-1]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); _bevel(bm, 0.05, 1); d._merge(bm, mi, False)


def _arc(r_off, n=17):
    out = []
    for k in range(n):
        f = -ARC / 2 + ARC * k / (n - 1); R = RW + r_off
        out.append((R * math.sin(f), RW - R * math.cos(f)))       # centre of curvature at (0, RW): concave toward +z
    return out


def wall_curve(d):
    inner, outer = _arc(0.0), _arc(T)
    _strip(d, inner, outer, 0.0, H, PL)
    _strip(d, _arc(-0.12), _arc(T + 0.12), H, H + 0.35, GD)                                    # coping cap
    for y in (3.2, 7.0): _strip(d, _arc(-0.05), _arc(0.0), y, y + 0.14, EM)                  # glow seams
    _strip(d, _arc(-0.06), _arc(0.0), 1.2, 1.32, SP)                                         # spark rail (where boards grind the face)
    for k in range(0, 17, 4):                                                                # pilasters on the back
        x, z = _arc(T)[k]; d.box((x, H / 2, z - 0.4), (1.0, H, 0.8), OB, Matrix.Rotation(-(-ARC / 2 + ARC * k / 16), 4, "Y"), 0.06)
    for k in (2, 6, 10, 14):                                                                 # gold emblem studs
        x, z = _arc(-0.04)[k]; d.ring((x, 5.1, z + 0.02), 0.45, 0.07, GD, "Z", 24, 6)


def wall_fin(d):
    L, W2 = 10.0, 1.2
    prof = [(0.0, 0.0), (0.0, 8.0), (L * 0.55, 8.0), (L, 3.2), (L, 0.0)]                      # side profile (z out, y up)
    bm = bmesh.new(); a = [bm.verts.new((-W2, y, z)) for z, y in prof]; b = [bm.verts.new((W2, y, z)) for z, y in prof]
    bm.faces.new(a[::-1]); bm.faces.new(b)
    for i in range(len(prof)):
        j = (i + 1) % len(prof); bm.faces.new([a[i], a[j], b[j], b[i]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); _bevel(bm, 0.08, 2); d._merge(bm, PL, False)
    for sx in (-1, 1):
        d.box((sx * (W2 + 0.02), 4.0, L * 0.5), (0.05, 0.12, L * 0.9), EM, None, 0.01)
        d.box((sx * (W2 + 0.02), 1.25, L * 0.5), (0.05, 0.1, L * 0.95), SP, None, 0.01)
    d.box((0, 8.12, L * 0.27), (W2 * 2 + 0.2, 0.24, L * 0.56), GD, None, 0.04)


def wall_facet(d):
    L = 28.0; n = 7; seg = L / n; th = 1.0
    hs = [6.5, 9.0, 7.2, 11.0, 8.0, 9.6, 6.8]
    for i in range(n):
        x0, x1 = -L / 2 + i * seg, -L / 2 + (i + 1) * seg; lean = (0.35 if i % 2 else -0.35)
        bm = bmesh.new()
        v = [bm.verts.new(p) for p in ((x0, 0, -th / 2), (x1, 0, -th / 2), (x1, 0, th / 2), (x0, 0, th / 2),
                                        (x0, hs[i], -th / 2 + lean), (x1, hs[i] * 0.92, -th / 2 + lean), (x1, hs[i] * 0.92, th / 2 + lean), (x0, hs[i], th / 2 + lean))]
        for f in ((0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)): bm.faces.new([v[k] for k in f])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces); _bevel(bm, 0.06, 1); d._merge(bm, PL if i % 2 else OB, False)
        for sz in (-1, 1): d.box((x1, hs[i] * 0.45, sz * (th / 2 + 0.03) + lean * 0.45), (0.12, hs[i] * 0.8, 0.05), EM, None, 0.01)   # glow seams
        d.box(((x0 + x1) / 2, hs[i] * 0.96 + 0.1, lean), (seg * 0.96, 0.18, th + 0.2), GD, None, 0.03)
    for sz in (-1, 1): d.box((0, 1.25, sz * (th / 2 + 0.04)), (L * 0.98, 0.1, 0.05), SP, None, 0.01)


PIECES = [("wall_curve", wall_curve), ("wall_fin", wall_fin), ("wall_facet", wall_facet)]
FACES = {   # rideable faces in piece-local metres: [polyline [[x,z],...], [y0, y1]]
    "wall_curve": [[[round(x, 3), round(z, 3)] for x, z in _arc(0.0, 9)], [0.0, H]],
    "wall_fin": [[[-1.2, 0.0], [-1.2, 10.0]], [0.0, 8.0], [[1.2, 0.0], [1.2, 10.0]], [0.0, 8.0]],
    "wall_facet": [[[-14.0, -0.5], [14.0, -0.5]], [0.0, 6.5], [[-14.0, 0.5], [14.0, 0.5]], [0.0, 6.5]],
}


def build_park_walls():
    coll = bpy.data.collections.get("K25_park_dress") or bpy.data.collections.new("K25_park_dress")
    root = bpy.data.objects.get("shaddai_park_dress")
    out = {}
    for i, (name, fn) in enumerate(PIECES):
        d = D(); fn(d); bmesh.ops.transform(d.bm, matrix=TO_B, verts=d.bm.verts)
        o = d.finish(name, _wmats(), coll, root); o.location = (i * 50 - 50, -40, 0); out[name] = o
    return out
