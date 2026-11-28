# SHADDAI Kit 1 - Tower kit (procedural, seeded). Run inside Blender 5.x.
# Same seed + params => same tower. Fixes are param changes, never hand edits.
# Materials: body (vertex colour = albedo * baked key light * AO) + one emissive per mesh.
import bpy, bmesh, math, random
from mathutils import Vector

PAL = {
    "obsidian": (0.024, 0.031, 0.043), "stone": (0.42, 0.45, 0.50), "graphite": (0.20, 0.22, 0.26),
    "teal": (0.10, 0.36, 0.38), "emerald": (0.0, 1.0, 0.61),
    "gold": (0.91, 0.77, 0.36), "cyan": (0.37, 0.88, 1.0),
}
KEY = Vector((0.45, -0.55, 0.70)).normalized()   # assumed key light (bake + render agree)


def srgb_to_lin(c):
    return tuple(((x + 0.055) / 1.055) ** 2.4 if x > 0.04045 else x / 12.92 for x in c)


# ---------------------------------------------------------------- materials
def mat_body():
    m = bpy.data.materials.get("shaddai_body")
    if m: return m
    m = bpy.data.materials.new("shaddai_body"); m.use_nodes = True
    nt = m.node_tree; bsdf = nt.nodes["Principled BSDF"]
    ca = nt.nodes.new("ShaderNodeVertexColor"); ca.layer_name = "Col"
    nt.links.new(ca.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.42
    bsdf.inputs["Metallic"].default_value = 0.25
    return m


def mat_emit(name, rgb, strength=6.0):
    key = "em_" + name
    m = bpy.data.materials.get(key)
    if m: return m
    m = bpy.data.materials.new(key); m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*rgb, 1)
    bsdf.inputs["Emission Color"].default_value = (*rgb, 1)
    bsdf.inputs["Emission Strength"].default_value = strength
    return m


# ---------------------------------------------------------------- mesh builder
class MB:
    """bmesh accumulator: faces carry (material slot, albedo, ao mode)."""
    def __init__(s):
        s.bm = bmesh.new(); s.meta = {}

    def quad(s, vs, mat, col, ao=None):
        f = s.bm.faces.new([s.bm.verts.new(v) for v in vs])
        f.material_index = mat; s.meta[f] = (col, ao); return f

    def box(s, x0, y0, z0, x1, y1, z1, mat=0, col="stone", ao=None, top=True, bottom=True, sides="xXyY"):
        p = [(x0,y0,z0),(x1,y0,z0),(x1,y1,z0),(x0,y1,z0),(x0,y0,z1),(x1,y0,z1),(x1,y1,z1),(x0,y1,z1)]
        if bottom: s.quad([p[0],p[3],p[2],p[1]], mat, col)
        if top:    s.quad([p[4],p[5],p[6],p[7]], mat, col)
        if "y" in sides: s.quad([p[0],p[1],p[5],p[4]], mat, col, ao)
        if "X" in sides: s.quad([p[1],p[2],p[6],p[5]], mat, col, ao)
        if "Y" in sides: s.quad([p[2],p[3],p[7],p[6]], mat, col, ao)
        if "x" in sides: s.quad([p[3],p[0],p[4],p[7]], mat, col, ao)

    def prism(s, pts, z0, z1, mat=0, col="stone", ao=None, top=True, bottom=False):
        """Extrude a CCW 2D polygon (xy) from z0 to z1."""
        n = len(pts)
        for i in range(n):
            a, b = pts[i], pts[(i + 1) % n]
            s.quad([(a[0],a[1],z0),(b[0],b[1],z0),(b[0],b[1],z1),(a[0],a[1],z1)], mat, col, ao)
        if top:    s.quad([(x,y,z1) for x,y in pts], mat, col)
        if bottom: s.quad([(x,y,z0) for x,y in reversed(pts)], mat, col)

    def profile_y(s, prof, y0, y1, mat=0, col="stone"):
        """Extrude a CCW xz profile across y (for blade fins)."""
        n = len(prof)
        s.quad([(x,y0,z) for x,z in prof], mat, col)
        s.quad([(x,y1,z) for x,z in reversed(prof)], mat, col)
        for i in range(n):
            a, b = prof[i], prof[(i + 1) % n]
            s.quad([(a[0],y0,a[1]),(a[0],y1,a[1]),(b[0],y1,b[1]),(b[0],y0,b[1])], mat, col)

    def finish(s, name, mats, coll, recalc=False):
        bm = s.bm
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0005)   # weld first so smooth faces share vertex normals
        if recalc: bmesh.ops.recalc_face_normals(bm, faces=bm.faces)  # closed solids only
        bm.normal_update()
        lay = bm.loops.layers.color.new("Col")
        for f, (col, ao) in s.meta.items():
            if not f.is_valid: continue                       # welded away (degenerate)
            if f.material_index != 0:            # emissive faces: flat white vc (unused)
                for l in f.loops: l[lay] = (1, 1, 1, 1)
                continue
            base = srgb_to_lin(PAL[col]) if isinstance(col, str) else col
            zs = [l.vert.co.z for l in f.loops]; zmin, zmax = min(zs), max(zs)
            for l in f.loops:
                nv = l.vert.normal if f.smooth else f.normal
                k = 0.50 + 0.50 * max(0.0, nv.dot(KEY))           # baked key
                if nv.z < -0.5: k *= 0.55                          # soffits sit in shadow
                a = 1.0
                if ao and zmax > zmin:
                    t = (l.vert.co.z - zmin) / (zmax - zmin)
                    if ao == "top": a = 1.0 - 0.45 * t        # overhang darkens top
                    if ao == "bot": a = 0.55 + 0.45 * t       # ground contact
                c = [min(1.0, x * k * a) for x in base]
                l[lay] = (*c, 1.0)
        old = bpy.data.meshes.get(name)
        if old and old.users == 0: bpy.data.meshes.remove(old)    # rebuilds keep stable names
        me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
        for m in mats: me.materials.append(m)
        ob = bpy.data.objects.new(name, me); coll.objects.link(ob)
        return ob


# ---------------------------------------------------------------- slab variant
SLAB_DEFAULTS = dict(W=18.0, D=10.0, fh=3.6, floors=(28, 34), plinth_h=7.0, PW=26.0, PD=16.0,
                     fin_out=3.0, fin_y=2.2, fin_extra=(6.0, 12.0), mast_h=(14.0, 22.0),
                     mull=1.5, strip_every=4)


def chamfer_rect(w, d, c):
    x, y = w / 2, d / 2
    return [(-x+c,-y),(x-c,-y),(x,-y+c),(x,y-c),(x-c,y),(-x+c,y),(-x,y-c),(-x,-y+c)]


def kit_setup(name):
    coll = bpy.data.collections.get("K1_" + name) or bpy.data.collections.new("K1_" + name)
    if coll.name not in bpy.context.scene.collection.children: bpy.context.scene.collection.children.link(coll)
    for o in list(coll.objects): bpy.data.objects.remove(o, do_unlink=True)
    mats = (mat_body(), mat_emit("emerald", PAL["emerald"]), mat_emit("cyan", PAL["cyan"]), mat_emit("gold", PAL["gold"], 10))
    root = bpy.data.objects.new(name, None); coll.objects.link(root); root.empty_display_size = 4
    return coll, root, mats


def build_plinth(name, PW, PD, ph, body, em_g, coll, root):
    """Recessed glass lobby, chamfered mass, emerald band, entrance canopy on -Y."""
    m = MB()
    m.prism(chamfer_rect(PW - 2.4, PD - 2.4, 1.0), 0, 4.0, col="teal", ao="top", top=False)
    for i in range(int((PW - 2.4) / 2.0) + 1):
        x = -(PW - 2.4) / 2 + i * 2.0
        if abs(x) < 4: continue                                  # keep entrance open
        m.box(x-0.08, -(PD-2.4)/2-0.2, 0, x+0.08, -(PD-2.4)/2, 4.0, col="stone", top=False, bottom=False)
    m.prism(chamfer_rect(PW, PD, 1.5), 4.0, ph, col="graphite", bottom=True)
    m.prism(chamfer_rect(PW + 0.08, PD + 0.08, 1.5), ph - 0.55, ph - 0.35, mat=1, col="obsidian", top=True, bottom=True)
    cy = -PD / 2
    m.box(-6, cy - 4.5, 4.4, 6, cy, 4.75, col="obsidian")      # entrance canopy
    m.box(-6, cy - 4.56, 4.3, 6, cy - 4.44, 4.4, mat=1)        # canopy lip glow
    m.box(-6.05, cy - 4.5, 0, -5.75, cy - 4.2, 4.4, col="stone", top=False, bottom=False)
    m.box(5.75, cy - 4.5, 0, 6.05, cy - 4.2, 4.4, col="stone", top=False, bottom=False)
    ob = m.finish(name + "_plinth", [body, em_g], coll); ob.parent = root
    return ob


def build_mast(name, z0, mast_h, body, em_y, coll, root):
    """Stone mast with two ring platforms and a gold beacon; returns mast top z."""
    m = MB(); z1 = z0 + mast_h; r = 0.35; n = 8
    ring = [(r*math.cos(2*math.pi*i/n), r*math.sin(2*math.pi*i/n)) for i in range(n)]
    m.prism(ring, z0, z1, col="stone")
    for k in (0.35, 0.7):
        zz = z0 + mast_h * k
        m.prism([(2.5*px, 2.5*py) for px, py in ring], zz, zz + 0.25, col="obsidian", bottom=True)
    m.prism([(1.6*px, 1.6*py) for px, py in ring], z1, z1 + 1.2, mat=1, bottom=True)
    ob = m.finish(name + "_mast", [body, em_y], coll); ob.parent = root
    beacon = bpy.data.objects.new("hook_beacon", None); coll.objects.link(beacon)
    beacon.parent = root; beacon.location = (0, 0, z1 + 0.6)
    return z1


def build_slab(seed=101, **over):
    P = dict(SLAB_DEFAULTS); P.update(over)
    rng = random.Random(seed)
    floors = rng.randint(*P["floors"]) if isinstance(P["floors"], tuple) else P["floors"]
    fin_extra = round(rng.uniform(*P["fin_extra"]), 2)
    mast_h = round(rng.uniform(*P["mast_h"]), 2)
    W, D, fh, ph = P["W"], P["D"], P["fh"], P["plinth_h"]
    name = "shaddai_tower_slab"
    coll, root, (body, em_g, em_c, em_y) = kit_setup(name)

    build_plinth(name, P["PW"], P["PD"], ph, body, em_g, coll, root)

    # --- floor modules (linked duplicates): plain + strip
    def floor_mesh(strip):
        m = MB(); x, y = W / 2, D / 2
        m.box(-x-0.15, -y-0.15, 0, x+0.15, y+0.15, 0.55, col="graphite")               # spandrel
        m.box(-x+0.2, -y+0.2, 0.55, x-0.2, y-0.2, fh, col="teal", ao="top", top=False, bottom=False)
        n = int(W / P["mull"])
        for i in range(n):
            mx = -x + P["mull"] / 2 + i * P["mull"]
            m.box(mx-0.06, -y-0.15, 0.55, mx+0.06, -y+0.2, fh, col="stone", top=False, bottom=False)
            m.box(mx-0.06, y-0.2, 0.55, mx+0.06, y+0.15, fh, col="stone", top=False, bottom=False)
        for i in range(8):
            my = -y + 0.625 + i * 1.25
            if abs(abs(my) - P["fin_y"]) < 0.6: continue
            m.box(-x-0.15, my-0.06, 0.55, -x+0.2, my+0.06, fh, col="stone", top=False, bottom=False)
            m.box(x-0.2, my-0.06, 0.55, x+0.15, my+0.06, fh, col="stone", top=False, bottom=False)
        if strip:
            m.box(-x-0.21, -y-0.21, 0.2, x+0.21, y+0.21, 0.38, mat=1)
        return m

    me_plain = floor_mesh(False).finish(name + "_floor", [body, em_g], coll)
    me_strip = floor_mesh(True).finish(name + "_floor_strip", [body, em_g], coll)
    for o in (me_plain, me_strip): o.parent = root; o.location.z = ph
    for i in range(1, floors):
        src = me_strip if (i % P["strip_every"]) == P["strip_every"] - 1 else me_plain
        o = bpy.data.objects.new(f"{name}_f{i:02d}", src.data); coll.objects.link(o)   # linked duplicate
        o.parent = root; o.location.z = ph + i * fh
    if P["strip_every"] == 1: me_plain.data = me_strip.data

    zr = ph + floors * fh
    # --- blades: 4 tapered fins on the short ends, cyan leading edge
    m = MB(); fo = P["fin_out"]; ztop = zr + fin_extra
    for sx in (-1, 1):
        x0 = sx * (W / 2 - 0.2)
        prof = [(0, ph), (fo, ph), (fo, ztop - 5), (0.35, ztop), (0, ztop)]
        prof = [(x0 + sx * u, z) for u, z in prof]
        if sx < 0: prof = list(reversed(prof))
        for fy in (-P["fin_y"], P["fin_y"]):
            m.profile_y(prof, fy - 0.25, fy + 0.25, col="graphite")
            ex = x0 + sx * (fo + 0.04)
            m.box(min(ex, ex + sx*0.08), fy - 0.06, ph + 0.3, max(ex, ex + sx*0.08), fy + 0.06, ztop - 5.2, mat=1)
    ob = m.finish(name + "_blades", [body, em_c], coll); ob.parent = root

    # --- crown: roof cap, parapet, penthouse, emerald halo
    m = MB(); x, y = W / 2, D / 2
    m.box(-x-0.15, -y-0.15, zr, x+0.15, y+0.15, zr+0.6, col="obsidian")
    for a in ((-x-0.15,-y-0.15,x+0.15,-y+0.15),(-x-0.15,y-0.15,x+0.15,y+0.15),(-x-0.15,-y-0.15,-x+0.15,y+0.15),(x-0.15,-y-0.15,x+0.15,y+0.15)):
        m.box(a[0], a[1], zr+0.6, a[2], a[3], zr+1.8, col="stone", bottom=False)
    m.prism(chamfer_rect(10, 6, 1.2), zr+0.6, zr+5.6, col="graphite")
    m.prism(chamfer_rect(10.1, 6.1, 1.2), zr+5.0, zr+5.25, mat=1, bottom=True)
    ob = m.finish(name + "_crown", [body, em_g], coll); ob.parent = root

    z1 = build_mast(name, zr + 5.6, mast_h, body, em_y, coll, root)

    params = dict(P, floors=floors, fin_extra=fin_extra, mast_h=mast_h, height=round(z1 + 1.2, 2))
    params["floors_range"] = list(SLAB_DEFAULTS["floors"]); params.pop("fin_extra_range", None)
    return root, coll, {k: (list(v) if isinstance(v, tuple) else v) for k, v in params.items()}


# ---------------------------------------------------------------- polygon floors (setback + spire)
def poly(w, d, c, o=0.0):
    """Chamfered rect footprint offset outward by o (c=0 -> plain rect)."""
    if c <= 0:
        x, y = w / 2 + o, d / 2 + o
        return [(-x,-y),(x,-y),(x,y),(-x,y)]
    return chamfer_rect(w + 2 * o, d + 2 * o, c + o * 0.4142)


def ccw(pts):
    a = sum(pts[i][0] * pts[(i+1) % len(pts)][1] - pts[(i+1) % len(pts)][0] * pts[i][1] for i in range(len(pts)))
    return pts if a > 0 else list(reversed(pts))


def poly_floor(mname, w, d, c, fh, strip, spacing, body, em, coll, corners=()):
    m = MB()
    m.prism(poly(w, d, c, 0.15), 0, 0.55, col="graphite", bottom=True)                 # spandrel
    g = poly(w, d, c, -0.2)
    m.prism(g, 0.55, fh, col="teal", ao="top", top=False)                              # glass
    for i in range(len(g)):
        a, b = Vector(g[i]), Vector(g[(i + 1) % len(g)]); L = (b - a).length
        if L < 0.5: continue
        t = (b - a) / L; n = Vector((t.y, -t.x)); k = max(1, int(L / spacing))
        for j in range(k):
            p = a + t * (L * (j + 0.5) / k)
            q = [p - t*0.06 - n*0.02, p + t*0.06 - n*0.02, p + t*0.06 + n*0.35, p - t*0.06 + n*0.35]
            m.prism(ccw([tuple(v) for v in q]), 0.55, fh, col="stone", top=False)       # mullion
    if strip:
        m.prism(poly(w, d, c, 0.21), 0.2, 0.38, mat=1, bottom=True)
    for ci in corners:                                         # glow sliver; twisted floors stack it into a helix
        v = Vector(g[ci]); u = v.normalized(); tt = Vector((-u.y, u.x)); p = v + u * 0.3
        q = [p - tt*0.18 - u*0.15, p + tt*0.18 - u*0.15, p + tt*0.18 + u*0.15, p - tt*0.18 + u*0.15]
        m.prism(ccw([tuple(x) for x in q]), 0.55, fh, mat=1)
    return m.finish(mname, [body, em], coll)


def place(src, coll, root, name, z, s=1.0, rot=0.0):
    o = bpy.data.objects.new(name, src.data); coll.objects.link(o)                      # linked duplicate
    o.parent = root; o.location.z = z; o.scale = (s, s, 1); o.rotation_euler.z = math.radians(rot)
    return o


def _setup_floors(name, key, w, d, c, P, body, em_g, coll, root, z, corners=()):
    plain = poly_floor(f"{name}_{key}_floor", w, d, c, P["fh"], False, P["mull"], body, em_g, coll, corners)
    strip = poly_floor(f"{name}_{key}_floor_strip", w, d, c, P["fh"], True, P["mull"], body, em_g, coll, corners)
    return plain, strip


SETBACK_DEFAULTS = dict(tiers=[(26.0, 18.0, 2.5, (9, 12)), (19.0, 13.0, 2.0, (8, 11)), (12.0, 9.0, 1.5, (6, 9))],
                        fh=3.6, plinth_h=7.0, PW=32.0, PD=24.0, mast_h=(10.0, 16.0), mull=1.6, strip_every=4)


def build_setback(seed=202, **over):
    P = dict(SETBACK_DEFAULTS); P.update(over); rng = random.Random(seed)
    name = "shaddai_tower_setback"; fh, ph = P["fh"], P["plinth_h"]
    coll, root, (body, em_g, em_c, em_y) = kit_setup(name)
    build_plinth(name, P["PW"], P["PD"], ph, body, em_g, coll, root)
    t = MB(); z = ph; counts = []
    for ti, (w, d, c, nr) in enumerate(P["tiers"]):
        n = rng.randint(*nr); counts.append(n)
        plain, strip = _setup_floors(name, f"t{ti}", w, d, c, P, body, em_g, coll, root, z)
        for i in range(n):
            src = strip if (i % P["strip_every"]) == P["strip_every"] - 1 else plain
            place(src, coll, root, f"{name}_t{ti}_f{i:02d}", z + i * fh)
        for o in (plain, strip): bpy.data.objects.remove(o, do_unlink=True)            # instances keep the mesh
        z += n * fh
        t.prism(poly(w, d, c, 0.15), z, z + 0.7, col="graphite", bottom=True)          # terrace deck
        t.prism(poly(w, d, c, 0.24), z + 0.45, z + 0.68, mat=1, bottom=True)            # terrace halo
        z += 0.7
    w, d, c = P["tiers"][-1][:3]
    t.prism(poly(w * 0.55, d * 0.55, c * 0.6), z, z + 4.5, col="graphite")              # penthouse
    t.prism(poly(w * 0.55, d * 0.55, c * 0.6, 0.06), z + 3.9, z + 4.15, mat=1, bottom=True)
    ob = t.finish(name + "_terraces", [body, em_c], coll); ob.parent = root
    mast_h = round(rng.uniform(*P["mast_h"]), 2)
    z1 = build_mast(name, z + 4.5, mast_h, body, em_y, coll, root)
    params = dict(P, tier_floors=counts, mast_h=mast_h, height=round(z1 + 1.2, 2))
    return root, coll, _clean(params)


SPIRE_DEFAULTS = dict(R=24.0, floors=(40, 46), fh=3.6, taper=0.5, twist=(2.0, 3.0), helix=(0, 4), plinth_h=7.0,
                      PW=34.0, PD=34.0, needle=(26.0, 36.0), mull=1.8, strip_every=4)


def build_spire(seed=303, **over):
    P = dict(SPIRE_DEFAULTS); P.update(over); rng = random.Random(seed)
    name = "shaddai_tower_spire"; fh, ph, R = P["fh"], P["plinth_h"], P["R"]
    floors = rng.randint(*P["floors"]); twist = round(rng.uniform(*P["twist"]), 3)
    needle = round(rng.uniform(*P["needle"]), 2)
    coll, root, (body, em_g, em_c, em_y) = kit_setup(name)
    build_plinth(name, P["PW"], P["PD"], ph, body, em_g, coll, root)
    c = R * 0.2929                                                                       # regular octagon
    plain, strip = _setup_floors(name, "oct", R, R, c, P, body, em_g, coll, root, ph, P["helix"])
    scale = lambda i: 1 - (1 - P["taper"]) * (i / (floors - 1)) ** 1.4
    for i in range(floors):
        src = strip if (i % P["strip_every"]) == P["strip_every"] - 1 else plain
        place(src, coll, root, f"{name}_f{i:02d}", ph + i * fh, scale(i), i * twist)
    for o in (plain, strip): bpy.data.objects.remove(o, do_unlink=True)                # instances keep the mesh
    zr = ph + floors * fh; ts = scale(floors - 1); rot = (floors - 1) * twist
    oct_ = lambda r: poly(r, r, r * 0.2929)
    # crown: roof cap + emerald halos stepping up the needle
    k = MB(); k.prism(oct_(R * ts + 0.3), zr, zr + 0.8, col="graphite", bottom=True)
    r0, r1 = R * ts * 0.55, 0.3
    for f in (0.12, 0.3, 0.5):
        rr = r0 + (r1 - r0) * f + 0.12; zz = zr + 0.8 + needle * f
        k.prism(oct_(rr), zz, zz + 0.3, mat=1, bottom=True)
    ob = k.finish(name + "_crown", [body, em_g], coll); ob.parent = root; ob.rotation_euler.z = math.radians(rot)
    # needle: lofted octagon tapering to a gold tip
    n = MB(); a, b = oct_(r0), oct_(r1); za, zb = zr + 0.8, zr + 0.8 + needle
    for i in range(8):
        j = (i + 1) % 8
        n.quad([(a[i][0], a[i][1], za), (a[j][0], a[j][1], za), (b[j][0], b[j][1], zb), (b[i][0], b[i][1], zb)], 0, "graphite")
    n.prism(oct_(0.5), zb, zb + 2.0, mat=1, bottom=True)
    ob = n.finish(name + "_needle", [body, em_y], coll); ob.parent = root; ob.rotation_euler.z = math.radians(rot)
    beacon = bpy.data.objects.new("hook_beacon", None); coll.objects.link(beacon)
    beacon.parent = root; beacon.location = (0, 0, zb + 1.0)
    params = dict(P, floors=floors, twist=twist, needle=needle, height=round(zb + 2.0, 2))
    return root, coll, _clean(params)


def _clean(p):
    return {k: (list(v) if isinstance(v, tuple) else v) for k, v in p.items()}


def tri_count(coll):
    dg = bpy.context.evaluated_depsgraph_get(); t = 0
    for o in coll.objects:
        if o.type == "MESH":
            me = o.evaluated_get(dg).to_mesh(); me.calc_loop_triangles(); t += len(me.loop_triangles)
            o.evaluated_get(dg).to_mesh_clear()
    return t
