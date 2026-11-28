# SHADDAI Kit 5 - hover race ships. Run inside Blender 5.x after k1_tower.py is exec'd into the same namespace.
# Contract = Shaddai-3d world-hovercars.js: metres, nose along three.js +Z (= Blender -Y), y up, hull floor hovers
# BASE m above the origin (origin = ground under ship centre), userData.saddle seat. Ids/dims match TYPES there.
# Per ship: hull mesh (body + accent emissive) + child "thrusters" mesh (cyan emissive, pulse on boost).
import bpy, math
from mathutils import Vector

BASE = 0.5
def _lin(hexv):
    c = ((hexv >> 16) & 255) / 255, ((hexv >> 8) & 255) / 255, (hexv & 255) / 255
    return srgb_to_lin(c)

# hull: [f (+0.5 nose .. -0.5 tail), k (half-width frac), z0, z1 (m above BASE), n squareness]
# cab: canopy (f0 front, f1 back, h, k);  wing: top-view polygon in (x frac of hw, f) for the right side, z, t;
# fins: [(x frac, f0, f1, h, cant_deg)];  nac: [(x frac, z, r, f0, f1)];  thr: [(x frac, z, r)]
SHIPS = {
  "arrow":   dict(L=5.6, W=2.6, H=1.1, body=0x16233a, belly=0x0a0f18, accent="emerald", stripe=0x2bff88,
               hull=[(.5,.04,.30,.36,2.4),(.38,.28,.14,.52,3),(.2,.52,.06,.74,3.2),(0,.62,.02,.84,3.4),(-.25,.58,.04,.80,3.6),(-.45,.50,.10,.62,4),(-.5,.46,.14,.56,4)],
               cab=(.24,-.06,.30,.30), wing=([(.45,.12),(1.0,-.30),(1.0,-.44),(.45,-.40)], .28, .07),
               fins=[(.62,-.26,-.5,.42,14)], nac=[], thr=[(-.42,.22,.17),(.42,.22,.17),(-.42,.50,.15),(.42,.50,.15)]),
  "viper":   dict(L=5.4, W=2.4, H=0.9, body=0x101418, belly=0x07090c, accent="emerald", stripe=0x2bff88,
               hull=[(.5,.03,.18,.24,2.2),(.35,.30,.08,.36,4),(.12,.62,.02,.56,5),(-.15,.70,.0,.64,5),(-.4,.64,.04,.54,5),(-.5,.58,.08,.46,5)],
               cab=(.16,-.1,.24,.26), wing=([(.62,.0),(.98,-.22),(.98,-.42),(.62,-.40)], .12, .06),
               fins=[(0,-.2,-.5,.48,0)], nac=[(.78,.22,.15,.1,-.42)], thr=[(-.3,.28,.16),(.3,.28,.16)]),
  "raptor":  dict(L=5.0, W=3.4, H=0.9, body=0x0e3b2a, belly=0x061a12, accent="gold", stripe=0xe8c45c,
               hull=[(.5,.03,.24,.30,2.3),(.34,.16,.12,.46,2.8),(.12,.24,.04,.66,3),(-.12,.26,.02,.70,3.2),(-.38,.22,.06,.56,3.4),(-.5,.18,.12,.46,3.4)],
               cab=(.2,-.04,.24,.20), wing=([(.2,.30),(1.0,-.34),(1.0,-.46),(.2,-.36)], .22, .08),
               fins=[(.42,-.18,-.48,.55,24)], nac=[], thr=[(-.14,.32,.17),(.14,.32,.17)]),
  "lancer":  dict(L=6.2, W=2.0, H=0.9, body=0xf1efe6, belly=0x8a8a86, accent="gold", stripe=0xe8c45c,
               hull=[(.5,.02,.30,.34,2.2),(.3,.20,.18,.48,2.6),(.1,.36,.06,.70,2.8),(-.12,.40,.04,.76,3),(-.36,.36,.08,.62,3.2),(-.5,.30,.14,.52,3.2)],
               cab=(.12,-.1,.22,.30), wing=([(.36,-.14),(1.0,-.34),(1.0,-.44),(.36,-.42)], .26, .06),
               canard=([(.3,.30),(.72,.22),(.72,.16),(.3,.14)], .36, .05),
               fins=[(0,-.24,-.5,.40,0)], nac=[], thr=[(0,.33,.24),(-.3,.2,.12),(.3,.2,.12)]),
  "bruiser": dict(L=5.6, W=3.0, H=1.3, body=0x2b3138, belly=0x15181c, accent="gold", stripe=0xe8c45c,
               hull=[(.5,.06,.30,.50,2.6),(.36,.22,.16,.82,3.2),(.1,.30,.08,1.0,3.6),(-.2,.30,.08,.96,3.8),(-.44,.26,.14,.80,4),(-.5,.24,.18,.72,4)],
               cab=(.22,0,.28,.24), wing=([(.24,.06),(.66,.0),(.66,-.18),(.24,-.14)], .44, .12),
               fins=[], nac=[(.72,.40,.36,.4,-.5)], thr=[(-.72,.40,.20),(.72,.40,.20),(-.72,.16,.11),(.72,.16,.11)]),
}


def loft(m, st, L, hw, ring, colfn, mat=0, smooth=True, cx=0.0):
    """Superellipse loft along -Y (nose first). st: (f, w_half_m, z0, z1, n). Fans cap both ends."""
    rings = []
    for (f, w, z0, z1, n) in st:
        y = -f * L; zc = (z0 + z1) / 2; hh = max(0.01, (z1 - z0) / 2); e = 2.0 / n; pts = []
        for q in range(ring):
            a = 2 * math.pi * q / ring; ca, sa = math.cos(a), math.sin(a)
            pts.append((cx + w * math.copysign(abs(ca) ** e, ca), y, zc + hh * math.copysign(abs(sa) ** e, sa)))
        rings.append(pts)
    for i in range(len(rings) - 1):
        A, B = rings[i], rings[i + 1]
        for q in range(ring):
            r2 = (q + 1) % ring
            v = [A[q], B[q], B[r2], A[r2]]
            c = colfn(v, i)
            f = m.quad(v, mat, c); f.smooth = smooth
    for e, R in ((0, rings[0]), (len(rings) - 1, rings[-1])):
        ctr = tuple(sum(p[k] for p in R) / ring for k in range(3))
        for q in range(ring):
            r2 = (q + 1) % ring
            v = [ctr, R[r2], R[q]] if e == 0 else [ctr, R[q], R[r2]]
            m.quad(v, mat, colfn(v, e))


def slab_x(m, prof, x0, x1, mat=0, col="graphite"):
    """Polygon in the (y, z) plane extruded across x (fins). prof CCW seen from +x."""
    n = len(prof)
    m.quad([(x1, y, z) for y, z in prof], mat, col)
    m.quad([(x0, y, z) for y, z in reversed(prof)], mat, col)
    for i in range(n):
        (ay, az), (by, bz) = prof[i], prof[(i + 1) % n]
        m.quad([(x0, ay, az), (x0, by, bz), (x1, by, bz), (x1, ay, az)], mat, col)


def _ccw2(pts):
    a = sum(pts[i][0] * pts[(i+1) % len(pts)][1] - pts[(i+1) % len(pts)][0] * pts[i][1] for i in range(len(pts)))
    return pts if a > 0 else list(reversed(pts))


def build_ship(sid, ring=24):
    S = SHIPS[sid]; L, W, H = S["L"], S["W"], S["H"]; hw = W / 2
    name = f"shaddai_ship_{sid}"
    coll = bpy.data.collections.get("K5_ships") or bpy.data.collections.new("K5_ships")
    if coll.name not in bpy.context.scene.collection.children: bpy.context.scene.collection.children.link(coll)
    old = bpy.data.objects.get(name)
    if old:
        for ch in list(old.children_recursive): bpy.data.objects.remove(ch, do_unlink=True)
        bpy.data.objects.remove(old, do_unlink=True)
    body = mat_body(); em = mat_emit(S["accent"], PAL[S["accent"]], 8); em_t = mat_emit("cyan", PAL["cyan"])
    top_c, belly_c, stripe_c = _lin(S["body"]), _lin(S["belly"]), _lin(S["stripe"])
    glass = (0.012, 0.028, 0.035)

    def hull_col(v, i):
        cxm = sum(p[0] for p in v) / len(v); czm = sum(p[2] for p in v) / len(v)
        ztop = BASE + max(r[3] for r in S["hull"]) * 0.55
        if czm < BASE + 0.18: return belly_c
        if abs(cxm) < hw * 0.13 and czm > ztop: return tuple(c * 0.5 for c in stripe_c)   # livery spine stripe
        return top_c

    m = MB()
    st = [(f, hw * k, BASE + z0, BASE + z1, n) for f, k, z0, z1, n in S["hull"]]
    loft(m, st, L, hw, ring, hull_col)
    # canopy: smooth glass blister on the spine
    f0, f1, ch, ck = S["cab"]; zt = BASE + max(r[3] for r in S["hull"]) - 0.06; cw = hw * ck
    cab = [(f0, cw * .25, zt - .02, zt + .03, 2.4), (f0 - (f0 - f1) * .25, cw * .9, zt - .02, zt + ch * .75, 2.2),
           ((f0 + f1) / 2, cw, zt - .02, zt + ch, 2.1), (f1 + (f0 - f1) * .15, cw * .8, zt - .02, zt + ch * .6, 2.3), (f1, cw * .3, zt - .02, zt + .05, 2.4)]
    loft(m, cab, L, hw, 16, lambda v, i: (0.10, 0.16, 0.18) if sum(p[2] for p in v) / len(v) > zt + ch * .8 else glass)
    # wings (both sides) + glowing leading edges
    for key in ("wing", "canard"):
        if key not in S: continue
        poly2, wz, wt = S[key]
        for sx in (-1, 1):
            pts = _ccw2([(sx * hw * x, -f * L) for x, f in poly2])
            m.prism(pts, BASE + wz - wt / 2, BASE + wz + wt / 2, 0, top_c, bottom=True)
            a, b = poly2[0], poly2[1]
            A = Vector((sx * hw * a[0], -a[1] * L)); B = Vector((sx * hw * b[0], -b[1] * L))
            t = (B - A).normalized(); nrm = Vector((-t.y, t.x)) * 0.05
            m.prism(_ccw2([tuple(A + nrm), tuple(B + nrm), tuple(B - nrm), tuple(A - nrm)]),
                    BASE + wz + wt / 2 - 0.004, BASE + wz + wt / 2 + 0.022, 1, bottom=True)
    # fins (canted pairs or a single dorsal)
    zt_hull = BASE + max(r[3] for r in S["hull"])
    for (x, fa, fb, h, cant) in S["fins"]:
        prof = [(-fa * L, zt_hull - 0.15), (-fb * L, zt_hull - 0.15), (-fb * L, zt_hull + h), (-(fb + (fa - fb) * .55) * L, zt_hull + h * .9)]
        xs = (-1, 1) if x else (0,)
        for sx in xs:
            before = len(m.bm.faces)
            slab_x(m, prof, sx * hw * x - 0.04, sx * hw * x + 0.04, 0, top_c)
            if cant:
                ang = math.radians(cant) * sx; piv = Vector((sx * hw * x, 0, zt_hull - 0.15))
                vs = {v for f in list(m.bm.faces)[before:] for v in f.verts}
                for v in vs:
                    d = v.co - piv; y, z = d.x * math.cos(ang) - d.z * math.sin(ang), d.x * math.sin(ang) + d.z * math.cos(ang)
                    v.co = piv + Vector((y, d.y, z))
    # side nacelles / pods
    for (x, z, r, fa, fb) in S["nac"]:
        for sx in (-1, 1):
            st2 = [(fa, r * .45, BASE + z - r * .45, BASE + z + r * .45, 2.4), (fa - (fa - fb) * .2, r, BASE + z - r, BASE + z + r, 2.6),
                   (fb + (fa - fb) * .15, r, BASE + z - r, BASE + z + r, 2.8), (fb, r * .8, BASE + z - r * .8, BASE + z + r * .8, 3)]
            loft(m, st2, L, hw, 16, lambda v, i: belly_c if sum(p[2] for p in v) / len(v) < BASE + z - r * .4 else top_c, cx=sx * hw * x)
            m.box(sx * hw * x - 0.05 if sx > 0 else sx * hw * x - 0.05, -fa * L + 0.3, BASE + z - 0.04,
                  sx * hw * x + 0.05, -fb * L - 0.3, BASE + z + 0.04, col=top_c)   # pylon spar
    # belt line (accent emissive) along both flanks, between the nose taper and the tail
    hs = S["hull"]; fa_, fb_ = hs[1][0], hs[-2][0]
    def at(f):
        for (f0_, k0, za, zb, _), (f1_, k1, zc_, zd, _) in zip(hs, hs[1:]):
            if f1_ <= f <= f0_:
                u = (f0_ - f) / (f0_ - f1_)
                return hw * (k0 + (k1 - k0) * u), BASE + ((za + zb) + ((zc_ + zd) - (za + zb)) * u) / 2
        return hw * hs[-1][1], BASE + (hs[-1][2] + hs[-1][3]) / 2
    N = 14
    for i in range(N):
        f0_, f1_ = fa_ + (fb_ - fa_) * i / N, fa_ + (fb_ - fa_) * (i + 1) / N
        (wa, za), (wb, zb) = at(f0_), at(f1_)
        xw = max(wa, wb) + 0.004
        prof = [(-f1_ * L, zb - 0.025), (-f1_ * L, zb + 0.025), (-f0_ * L, za + 0.025), (-f0_ * L, za - 0.025)]
        prof = prof if sum(prof[i][0] * prof[(i+1) % 4][1] - prof[(i+1) % 4][0] * prof[i][1] for i in range(4)) > 0 else prof[::-1]
        for sx in (-1, 1):
            slab_x(m, prof, sx * xw - 0.012, sx * xw + 0.012, 1, "obsidian")
    # tail light bar (accent)
    m.box(-hw * 0.32, L / 2 - 0.02, BASE + 0.30, hw * 0.32, L / 2 + 0.02, BASE + 0.36, mat=1)
    hull = m.finish(name, [body, em], coll, recalc=True)

    # thrusters: dark nozzle cone + emissive cyan core disc, separate node for boost pulsing
    t = MB()
    for (x, z, r) in S["thr"]:
        cx = x * hw
        ringp = lambda rr: [(cx + rr * math.cos(2 * math.pi * k / 12), rr * math.sin(2 * math.pi * k / 12)) for k in range(12)]
        y0, y1 = L / 2 - 0.35, L / 2 + 0.06
        o_, i_ = ringp(r), ringp(r * 0.72)
        yc = y1 - 0.06                                                   # recessed core plane
        P = lambda pt, y: (pt[0], y, BASE + z + pt[1])
        for k in range(12):                                              # closed cup: tube, back cap, lip, recess, core
            j = (k + 1) % 12
            t.quad([P(o_[k], y0), P(o_[j], y0), P(o_[j], y1), P(o_[k], y1)], 0, "obsidian")
            t.quad([P(o_[k], y1), P(o_[j], y1), P(i_[j], y1), P(i_[k], y1)], 0, "stone")
            t.quad([P(i_[k], y1), P(i_[j], y1), P(i_[j], yc), P(i_[k], yc)], 0, "obsidian")
            t.quad([(cx, yc, BASE + z), P(i_[k], yc), P(i_[j], yc)], 1, "obsidian")
            t.quad([(cx, y0, BASE + z), P(o_[j], y0), P(o_[k], y0)], 0, "obsidian")
    zb_min = BASE + min(r[2] for r in S["hull"])
    for fx in (0.28, -0.3):
        for sx in (-1, 1):
            pr = min(0.2, at(fx)[0] * 0.3); cx_, cy_ = sx * at(fx)[0] * 0.55, -fx * L
            pad = [(cx_ + pr * math.cos(2 * math.pi * k / 10), cy_ + pr * math.sin(2 * math.pi * k / 10)) for k in range(10)]
            t.prism(pad, zb_min - 0.035, zb_min + 0.03, 1, "obsidian", bottom=True)
    thr = t.finish(name + "_thrusters", [body, em_t], coll, recalc=True); thr.parent = hull
    for i, (x, z, r) in enumerate(S["thr"]):
        e = bpy.data.objects.new(f"hook_exhaust_{sid}_{i}", None); coll.objects.link(e); e.parent = hull
        e.location = (x * hw, L / 2 + 0.1, BASE + z); e.empty_display_size = r
    seat = bpy.data.objects.new(f"saddle_{sid}", None); coll.objects.link(seat); seat.parent = hull
    seat.location = (0, -((f0 + f1) / 2) * L, zt - 0.05); seat.empty_display_size = 0.3
    return hull
