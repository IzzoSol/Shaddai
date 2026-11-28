# SHADDAI Kit 32 - THE UNDERGROUND BAZAAR (2026-10-23, owner ref "Celest Fantasy" golden ring + pyramid city: "in the middle of shaddai
# city would love an elevator into this underground bazaar and city ... the middle is a platform elevator that goes up and down into
# this realm"; "the underground bazaar city has a train station that connects to the colosseum train and the underwater train").
# One cavern city under the Grid, origin = centre of the plaza floor (Z up, metres):
#   golden ring (tilted band with an inscribed glow belt) over a stepped PYRAMID, a canal ring with boats, a bazaar of stall rows,
#   five rising arcade TERRACES round the cavern wall, a starry cavern dome (runtime adds star points), the LIFT ARRIVAL platform
#   (hook_lift) under the shaft, and the TRAIN STATION on the west wall: two platforms + tunnel portals (hook_line_colosseum,
#   hook_line_undersea - the undersea portal opens into a glass tube with reef).
# Materials: 0 body (vertex colour), 1 glow (em_bazaar), 2 water (bazaar_water, runtime shimmer). Run after k1_tower.py,
# k8_realm_stations.py, k28_realm_landmarks.py, k31_edge_realms.py (MB, _s, _octo, mat_body, mat_emit, fix_vertex_colors, _coll,
# _clear, dome_at, spire, mat_named). Export: tools/k32_export_bg.py. Fixes are param changes.
import bpy, math, random

BZ = dict(R_wall=420.0, wall_h=120.0, ceil_c=178.0, shaft_r=145.0, pyr_base=260.0, pyr_h=330.0, canal_r0=192.0, canal_r1=220.0, ring_r=300.0, ring_z=100.0, shaft_len=110.0)   # floor depth = ceil_c + shaft_len (the shaft opens AT the Grid centre circle)
# v02 (owner 2026-11-05: "an underground elevator that connects to the middle of the map with the top of the pyramid there ... still has
# ground there but perfect opening parts for the elevator ... a good mix between the opening and a solid floor"). Owner picks: the capstone
# is the centrepiece, a glow gap + 6 walk-on glass oculi, a cinematic elevator. The street stays SOLID (a 5 m slab); under it a round
# FUNNEL widens into the cavern ceiling around the pyramid's top steps. Openings in the slab: the GAP round the capstone (gap_r) and six
# OCULI (oc_r at oc_ring, between the six roads). The pyramid is truncated so its 14.4 m gold top step is flush with the street (pyr_h =
# depth). The lift is an INCLINED glass car on a rail down the east face (step corners), landing on a platform at the pyramid's foot.
BZ.update(pyr_h=288.0, shaft_r=75.0, slab_t=5.0, fun_top_r=36.0, gap_r=14.0, oc_r=5.0, oc_ring=28.0, oc_n=6, oc_a0=30.0, rail_clear=1.2)
def oculi():   # the six oculus centres (x, y) on the street ring, between the roads (roads leave the centre at 0, 60, ... deg)
    return [(BZ["oc_ring"] * math.cos(math.radians(BZ["oc_a0"] + 60 * k)), BZ["oc_ring"] * math.sin(math.radians(BZ["oc_a0"] + 60 * k))) for k in range(BZ["oc_n"])]
def rail_x(z):   # the incline rail rides the east face's step corners (+ clearance): corner k = (b_k, (k+1)*storey)
    n, st = 18, BZ["pyr_h"] / 18; return BZ["pyr_base"] / 2 * (1 + 1.0 / n) - (BZ["pyr_base"] / 2 / n) * (z / st) + BZ["rail_clear"]


def ceil_z(r):   # the cavern ceiling = underside of the Grid: 120 m at the wall rising to 178 m at the shaft rim
    R = BZ["R_wall"]; return BZ["wall_h"] + (BZ["ceil_c"] - BZ["wall_h"]) * max(0.0, min(1.0, (R - r) / (R - BZ["shaft_r"])))


def _hook(coll, ob, name, loc, **props):
    h = bpy.data.objects.new(name, None); coll.objects.link(h); h.parent = ob; h.location = loc
    for k, v in props.items(): h[k] = v
    return h


def build_bazaar():
    name = "shaddai_bazaar_city"; coll = _coll("K32_bazaar"); _clear(name); m = MB(); rng = random.Random(3232); P = BZ
    sand, ivory, gold, bronze, stone, dark, palm, leaf = _s(0xe6d2a8), _s(0xf3ead6), _s(0xd9a63e), _s(0x8a5a2a), _s(0xc9b48a), _s(0x1a1410), _s(0x6b4a2a), _s(0x3f7a3a)
    water, night = _s(0x0e3c78), _s(0x0b1230)
    nightA, nightB, nightC, plazaD = _s(0x14121e), _s(0x1e1a2e), _s(0x262038), _s(0x1a1824)   # neon underground body tones
    # plaza floor + promenade inlays
    def annulus(r0, r1, z0, z1, col, n=64, mi=0):
        A, B = _octo(0, 0, r0, n), _octo(0, 0, r1, n)
        for i in range(n):
            j = (i + 1) % n; m.quad([(A[i][0], A[i][1], z1), (B[i][0], B[i][1], z1), (B[j][0], B[j][1], z1), (A[j][0], A[j][1], z1)][::-1], mi, col)
    m.prism(_octo(0, 0, P["canal_r0"], 64), -2, 0, 0, plazaD); annulus(P["canal_r1"], P["R_wall"], -2, 0, plazaD)
    for r in (60, 100, 190, 230): m.prism(_octo(0, 0, r + 0.6, 64), 0.0, 0.06, 4, top=True); m.prism(_octo(0, 0, r, 64)[::-1], 0.0, 0.06, 0, plazaD, top=False)
    # PYRAMID: 12 steps, glowing joints, shrine on top
    n = 18
    for k in range(n):
        b = P["pyr_base"] * (1 - k / n) / 2; z0, z1 = k * P["pyr_h"] / n, (k + 1) * P["pyr_h"] / n
        m.prism([(-b, -b), (b, -b), (b, b), (-b, b)], z0, z1, 0, gold if k >= n - 3 else (ivory if k % 2 else sand), ao="bot")
        m.prism([(-b - 0.3, -b - 0.3), (b + 0.3, -b - 0.3), (b + 0.3, b + 0.3), (-b - 0.3, b + 0.3)], z1 - 0.5, z1, 1, top=False)
        nw = max(2, int(b / 4)); zw = z0 + (z1 - z0) * 0.35
        for side in range(4):                                                                       # lit window rows (the ref's glittering facade)
            for w in range(-nw + 1, nw, 2):
                x0, x1 = w * b / nw - b / nw * 0.35, w * b / nw + b / nw * 0.35
                if side == 0: m.quad([(x0, -b - 0.05, zw), (x1, -b - 0.05, zw), (x1, -b - 0.05, zw + 2.4), (x0, -b - 0.05, zw + 2.4)], 1, gold)
                elif side == 1: m.quad([(x1, b + 0.05, zw), (x0, b + 0.05, zw), (x0, b + 0.05, zw + 2.4), (x1, b + 0.05, zw + 2.4)], 1, gold)
                elif side == 2: m.quad([(-b - 0.05, x1, zw), (-b - 0.05, x0, zw), (-b - 0.05, x0, zw + 2.4), (-b - 0.05, x1, zw + 2.4)], 1, gold)
                else: m.quad([(b + 0.05, x0, zw), (b + 0.05, x1, zw), (b + 0.05, x1, zw + 2.4), (b + 0.05, x0, zw + 2.4)], 1, gold)
    m.box(-9, -P["pyr_base"] / 2 - 12, 0, 9, -P["pyr_base"] / 2 - 0.5, 0.25, col=gold)              # gold apron to the hidden door
    # v02: no capstone above pyr_h - the gold top step IS the street-level platform; the runtime builds the capstone shrine on it
    for sx, sy in ((-1, -1), (1, -1), (-1, 1), (1, 1)):                                            # domed temples at the pyramid's feet
        x, y = sx * (P["pyr_base"] / 2 + 14), sy * (P["pyr_base"] / 2 + 14)
        m.prism(_octo(x, y, 9, 16), 0, 10, 0, ivory, ao="bot"); dome_at(m, x, y, 10, 9, gold, 16, 5); spire(m, x, y, 19, 1.2, 10, gold, 6)
        for k in range(8): a = k * math.pi / 4; m.quad([(x + 9.05 * math.cos(a) - 1.2 * math.sin(a), y + 9.05 * math.sin(a) + 1.2 * math.cos(a), 2), (x + 9.05 * math.cos(a) + 1.2 * math.sin(a), y + 9.05 * math.sin(a) - 1.2 * math.cos(a), 2), (x + 9.05 * math.cos(a) + 1.2 * math.sin(a), y + 9.05 * math.sin(a) - 1.2 * math.cos(a), 7), (x + 9.05 * math.cos(a) - 1.2 * math.sin(a), y + 9.05 * math.sin(a) + 1.2 * math.cos(a), 7)], 1, gold)
    # CANAL ring + bridges + boats
    m.prism(_octo(0, 0, P["canal_r1"], 64), -3, -0.4, 2, water, top=True)
    for r in (P["canal_r0"], P["canal_r1"]): m.prism(_octo(0, 0, r + 1.2, 64), -0.4, 0.9, 0, gold if r == P["canal_r0"] else ivory, top=True); m.prism(_octo(0, 0, r, 64)[::-1], -0.4, 0.9, 0, ivory, top=False)
    for a in range(4):
        ang = a * math.pi / 2 + math.pi / 4; c, s = math.cos(ang), math.sin(ang)
        for t in range(12):
            r0, r1 = P["canal_r0"] - 2 + t * 3, P["canal_r0"] + 1 + t * 3; z = 0.6 + 2.2 * math.sin(math.pi * t / 11)
            P4 = [(r0 * c - 7 * s, r0 * s + 7 * c), (r1 * c - 7 * s, r1 * s + 7 * c), (r1 * c + 7 * s, r1 * s - 7 * c), (r0 * c + 7 * s, r0 * s - 7 * c)]
            m.prism(P4[::-1] if (c * s) < 0 else P4, z - 0.8, z, 0, ivory)
    for k in range(18):
        a = rng.uniform(0, 2 * math.pi); r = rng.uniform(P["canal_r0"] + 6, P["canal_r1"] - 6); x, y = r * math.cos(a), r * math.sin(a); tx, ty = -math.sin(a), math.cos(a)
        m.prism([(x - tx * 6 - ty * 1.6, y - ty * 6 + tx * 1.6), (x + tx * 7, y + ty * 7), (x - tx * 6 + ty * 1.6, y - ty * 6 - tx * 1.6)], -0.4, 0.7, 0, gold)
        m.box(x - 0.2, y - 0.2, 0.7, x + 0.2, y + 0.2, 1.0, mat=1)
    # BAZAAR: stall rows on the plaza between canal and terraces (awnings in warm cloth colours)
    cloth = [_s(0xb83a2a), _s(0xe0a03a), _s(0x2a6ab8), _s(0x3a9a6a), _s(0x8a3ab8)]
    for ring_r, cnt in ((234, 52), (262, 58)):
        for k in range(cnt):
            a = 2 * math.pi * (k + 0.5) / cnt
            if abs(math.sin(a)) < 0.12 and math.cos(a) < 0: continue                                     # keep the west avenue to the station clear
            if abs(math.sin(a)) < 0.10 and math.cos(a) > 0: continue                                     # east: the lift
            x, y = ring_r * math.cos(a), ring_r * math.sin(a); tx, ty = -math.sin(a), math.cos(a); nx, ny = math.cos(a), math.sin(a)
            def q(u, v): return (x + tx * u + nx * v, y + ty * u + ny * v)
            m.prism([q(-4, -3), q(4, -3), q(4, 3), q(-4, 3)], 0, 1.1, 0, bronze)
            for u in (-3.8, 3.8):
                for v in (-2.8, 2.8): m.prism(_octo(*q(u, v), 0.15, 6), 1.1, 3.4, 0, bronze, top=False)
            c_ = cloth[k % len(cloth)]
            m.quad([(*q(-4.4, -3.6), 3.2), (*q(4.4, -3.6), 3.2), (*q(4.4, 0), 4.2), (*q(-4.4, 0), 4.2)], 0, c_)
            m.quad([(*q(-4.4, 0), 4.2), (*q(4.4, 0), 4.2), (*q(4.4, 3.6), 3.2), (*q(-4.4, 3.6), 3.2)], 0, c_)
            if k % 3 == 0: m.box(*q(-0.3, -0.3), 3.6, *q(0.3, 0.3), 4.0, mat=1)
    # PALMS round the canal
    for k in range(36):
        a = 2 * math.pi * k / 36; r = P["canal_r1"] + 6; x, y = r * math.cos(a), r * math.sin(a); h = rng.uniform(9, 14)
        m.prism(_octo(x, y, 0.45, 6), 0, h, 0, palm, top=False)
        for f in range(6):
            fa = f * math.pi / 3 + rng.random() * 0.3; ex, ey = x + 5 * math.cos(fa), y + 5 * math.sin(fa)
            m.quad([(x, y, h), (ex + 0.8 * math.sin(fa), ey - 0.8 * math.cos(fa), h - 2.2), (ex - 0.8 * math.sin(fa), ey + 0.8 * math.cos(fa), h - 2.2)], 0, leaf)
    # TERRACES: five arcade tiers round the cavern wall (arch windows glow), gardens on each lip
    for t in range(5):
        r0, r1, z0, z1 = 285 + t * 24, P["R_wall"], t * 16, (t + 1) * 16
        segs = 72
        for k in range(segs):
            a0, a1 = 2 * math.pi * k / segs, 2 * math.pi * (k + 1) / segs
            if t == 0 and abs(((a0 + a1) / 2) - math.pi) < 0.09: continue                                # station mouth (west)
            p0, p1 = (r0 * math.cos(a0), r0 * math.sin(a0)), (r0 * math.cos(a1), r0 * math.sin(a1))
            m.quad([(p0[0], p0[1], z0), (p1[0], p1[1], z0), (p1[0], p1[1], z1), (p0[0], p0[1], z1)][::-1], 0, nightA if t % 2 else nightB, ao="bot")
            o0, o1 = (r1 * math.cos(a0), r1 * math.sin(a0)), (r1 * math.cos(a1), r1 * math.sin(a1))
            m.quad([(p0[0], p0[1], z1), (p1[0], p1[1], z1), (o1[0], o1[1], z1), (o0[0], o0[1], z1)][::-1], 0, nightC)
            am = (a0 + a1) / 2; w = r0 * (a1 - a0) * 0.32; cx, cy = (r0 - 0.15) * math.cos(am), (r0 - 0.15) * math.sin(am); tx, ty = -math.sin(am), math.cos(am)
            for zz in (z0 + 2, z0 + 9):
                m.quad([(cx - tx * w, cy - ty * w, zz), (cx + tx * w, cy + ty * w, zz), (cx + tx * w, cy + ty * w, zz + 4.5), (cx - tx * w, cy - ty * w, zz + 4.5)][::-1], 3 + (k + t) % 3 if rng.random() < 0.55 else 1, gold)
            for q in range(2):                                                                          # stacked houses on each lip (ref: tiers dense with homes)
                aq = a0 + (a1 - a0) * (0.25 + 0.5 * q); hh = rng.uniform(10, 34); rq = r0 + rng.uniform(5, 18); hw_ = rng.uniform(3, 5.5)
                hh = min(hh, ceil_z(rq) - z1 - 6)
                qx, qy = rq * math.cos(aq), rq * math.sin(aq); tx2, ty2 = -math.sin(aq), math.cos(aq); nx2, ny2 = math.cos(aq), math.sin(aq)
                pts = [(qx - tx2 * hw_ - nx2 * 4, qy - ty2 * hw_ - ny2 * 4), (qx + tx2 * hw_ - nx2 * 4, qy + ty2 * hw_ - ny2 * 4), (qx + tx2 * hw_ + nx2 * 4, qy + ty2 * hw_ + ny2 * 4), (qx - tx2 * hw_ + nx2 * 4, qy - ty2 * hw_ + ny2 * 4)]
                m.prism(pts, z1, z1 + hh, 0, nightA if (k + q) % 2 else nightC, ao="bot")
                nm = 3 + (k + q + t) % 3
                for wz in range(int(z1 + 2), int(z1 + hh - 1), 3):                                      # lit window rows (sparse, warm + neon)
                    if rng.random() < 0.45:
                        wx, wy = qx - nx2 * 4.06, qy - ny2 * 4.06; ww = hw_ * rng.uniform(0.3, 0.8)
                        m.quad([(wx - tx2 * ww, wy - ty2 * ww, wz), (wx + tx2 * ww, wy + ty2 * ww, wz), (wx + tx2 * ww, wy + ty2 * ww, wz + 0.9), (wx - tx2 * ww, wy - ty2 * ww, wz + 0.9)][::-1], 1 if rng.random() < 0.5 else nm, gold)
                if rng.random() < 0.6:                                                                  # vertical neon sign strip
                    sx_, sy_ = qx - nx2 * 4.3 + tx2 * hw_ * 0.8, qy - ny2 * 4.3 + ty2 * hw_ * 0.8; sh_ = min(hh - 2, rng.uniform(5, 14)); sz_ = z1 + rng.uniform(1, max(1.5, hh - sh_))
                    m.box(sx_ - 0.5, sy_ - 0.5, sz_, sx_ + 0.5, sy_ + 0.5, sz_ + sh_, mat=3 + (k + q + 1) % 3)
                if rng.random() < 0.45:                                                                 # box sign out over the terrace
                    bx_, by_ = qx - nx2 * 6.5, qy - ny2 * 6.5; bz_ = z1 + rng.uniform(3, max(3.5, hh - 3)); bw_ = rng.uniform(1.5, 3.2)
                    m.quad([(bx_ - tx2 * bw_, by_ - ty2 * bw_, bz_), (bx_ + tx2 * bw_, by_ + ty2 * bw_, bz_), (bx_ + tx2 * bw_, by_ + ty2 * bw_, bz_ + bw_ * 0.8), (bx_ - tx2 * bw_, by_ - ty2 * bw_, bz_ + bw_ * 0.8)][::-1], 3 + (k + q + 2) % 3, gold)
                if rng.random() < 0.7:
                    wx, wy = qx - nx2 * 4.05, qy - ny2 * 4.05
                    pass
                if rng.random() < 0.12: dome_at(m, qx, qy, z1 + hh, min(hw_, 4) * 0.8, gold, 10, 3)
    # UNDER-THE-GRID CAVERN (owner 2026-10-23: "underground scene underneath the city grid", not a dome): rough rock wall up to the
    # vault, a concrete + rock ceiling (the Grid's underside) with girders, hanging foundations, pipe runs, light grates, support
    # pillars, and the central LIGHT SHAFT over the pyramid where daylight falls from the Grid.
    rockA, rockB, rockC, concrete, steel_ = _s(0x2a2622), _s(0x36302a), _s(0x1e1b18), _s(0x4a4a4e), _s(0x3a3f48)
    for k in range(96):
        a0, a1 = 2 * math.pi * k / 96, 2 * math.pi * (k + 1) / 96
        if abs(((a0 + a1) / 2) - math.pi) < 0.07: continue
        for zb in range(0, int(P["wall_h"]), 20):
            j0, j1 = rng.uniform(-6, 6), rng.uniform(-6, 6); r0_, r1_ = P["R_wall"] + 2 + j0, P["R_wall"] + 2 + j1
            m.quad([(r0_ * math.cos(a0), r0_ * math.sin(a0), zb), (r0_ * math.cos(a1), r0_ * math.sin(a1), zb), (r1_ * math.cos(a1), r1_ * math.sin(a1), zb + 20), (r1_ * math.cos(a0), r1_ * math.sin(a0), zb + 20)], 0, rng.choice((rockA, rockB, rockC)))
    NR, NA = 10, 72
    radii = [P["shaft_r"] + (P["R_wall"] + 2 - P["shaft_r"]) * k / NR for k in range(NR + 1)]
    for k in range(NR):
        for j in range(NA):
            a0, a1 = 2 * math.pi * j / NA, 2 * math.pi * (j + 1) / NA; ra, rb = radii[k], radii[k + 1]
            za, zb = ceil_z(ra) + rng.uniform(-2, 2), ceil_z(rb) + rng.uniform(-2, 2)
            m.quad([(ra * math.cos(a0), ra * math.sin(a0), za), (rb * math.cos(a0), rb * math.sin(a0), zb), (rb * math.cos(a1), rb * math.sin(a1), zb), (ra * math.cos(a1), ra * math.sin(a1), za)][::-1], 0, rng.choice((concrete, rockB, concrete, rockA)))
    for k in range(24):
        a = 2 * math.pi * k / 24; c_, s_ = math.cos(a), math.sin(a); tx, ty = -s_, c_
        for t in range(10):
            ra, rb = P["shaft_r"] + t * 38, P["shaft_r"] + (t + 1) * 38
            if rb > P["R_wall"]: break
            za, zb = ceil_z(ra) - 4, ceil_z(rb) - 4
            m.quad([(ra * c_ - tx * 1.5, ra * s_ - ty * 1.5, za), (rb * c_ - tx * 1.5, rb * s_ - ty * 1.5, zb), (rb * c_ + tx * 1.5, rb * s_ + ty * 1.5, zb), (ra * c_ + tx * 1.5, ra * s_ + ty * 1.5, za)], 0, steel_)
            m.quad([(ra * c_ - tx * 1.5, ra * s_ - ty * 1.5, za), (ra * c_ - tx * 1.5, ra * s_ - ty * 1.5, za + 4), (rb * c_ - tx * 1.5, rb * s_ - ty * 1.5, zb + 4), (rb * c_ - tx * 1.5, rb * s_ - ty * 1.5, zb)], 0, steel_)
    for k in range(70):
        a = rng.uniform(0, 2 * math.pi); r = rng.uniform(max(P["shaft_r"], 145.0) + 20, P["R_wall"] - 30); x, y = r * math.cos(a), r * math.sin(a)
        w, d, h = rng.uniform(10, 30), rng.uniform(10, 30), rng.uniform(6, 22); zc = ceil_z(r)
        m.box(x - w / 2, y - d / 2, zc - h, x + w / 2, y + d / 2, zc + 1, col=concrete if k % 3 else rockB)
        if rng.random() < 0.5: m.box(x - w / 2 + 1, y - d / 2 - 0.05, zc - h + 1.5, x + w / 2 - 1, y - d / 2, zc - h + 2.3, mat=4)
    for k in range(40):
        a = rng.uniform(0, 2 * math.pi); r = rng.uniform(max(P["shaft_r"], 145.0) + 15, P["R_wall"] - 20); x, y = r * math.cos(a), r * math.sin(a); g = rng.uniform(4, 9); zc = ceil_z(r) - 0.6
        m.quad([(x - g, y - g, zc), (x - g, y + g, zc), (x + g, y + g, zc), (x + g, y - g, zc)], 6, steel_)
    for k in range(18):
        a0 = rng.uniform(0, 2 * math.pi); r = rng.uniform(170, 400); span = rng.uniform(0.25, 0.7); zc = ceil_z(r) - rng.uniform(6, 12)
        for t in range(10):
            aa, ab = a0 + span * t / 10, a0 + span * (t + 1) / 10
            for off, mi in ((0, 0), (2.4, 0), (1.2, 4)):
                rr = r + off
                m.box(min(rr * math.cos(aa), rr * math.cos(ab)) - 0.5, min(rr * math.sin(aa), rr * math.sin(ab)) - 0.5, zc - 0.5, max(rr * math.cos(aa), rr * math.cos(ab)) + 0.5, max(rr * math.sin(aa), rr * math.sin(ab)) + 0.5, zc + (0.4 if mi else 0.8), mat=mi, col=steel_)
    for k in range(12):
        a = 2 * math.pi * (k + 0.5) / 12
        if abs(a - math.pi) < 0.2: continue
        x, y = 390 * math.cos(a), 390 * math.sin(a)
        m.prism(_octo(x, y, 11, 12), 80, ceil_z(390) + 1, 0, concrete, top=False); m.prism(_octo(x, y, 14, 12), ceil_z(390) - 8, ceil_z(390) + 1, 0, steel_, top=False)
        for zz in range(90, int(ceil_z(390)) - 10, 18): m.prism(_octo(x, y, 11.3, 12), zz, zz + 0.8, 4, top=False)
    # v02 FUNNEL: a cone frustum from the ceiling hole (shaft_r at ceil_c) up to the underside of the street slab (fun_top_r at depth - slab_t).
    # Clearance to every pyramid step corner >= 3.5 m (checked step by step: the pyramid narrows faster than the funnel).
    SH, D, ST, FT = P["shaft_r"], P["ceil_c"] + P["shaft_len"], P["slab_t"], P["fun_top_r"]
    zb_, zt_ = P["ceil_c"], D - ST
    def fun_r(z): return SH + (FT - SH) * (z - zb_) / (zt_ - zb_)
    NAF, NBF = 72, 10
    for b_ in range(NBF):
        z0_, z1_ = zb_ + (zt_ - zb_) * b_ / NBF, zb_ + (zt_ - zb_) * (b_ + 1) / NBF; r0_, r1_ = fun_r(z0_), fun_r(z1_)
        for j in range(NAF):
            a0, a1 = 2 * math.pi * j / NAF, 2 * math.pi * (j + 1) / NAF
            m.quad([(r0_ * math.cos(a0), r0_ * math.sin(a0), z0_), (r0_ * math.cos(a1), r0_ * math.sin(a1), z0_), (r1_ * math.cos(a1), r1_ * math.sin(a1), z1_), (r1_ * math.cos(a0), r1_ * math.sin(a0), z1_)], 0, concrete if (b_ + j) % 7 else steel_)
    for zz in (zb_ + 18, zb_ + 42, zb_ + 66, zt_ - 6):                                                   # glow rings climbing the funnel
        rr = fun_r(zz) - 0.3
        for j in range(NAF):
            a0, a1 = 2 * math.pi * j / NAF, 2 * math.pi * (j + 1) / NAF
            m.quad([(rr * math.cos(a0), rr * math.sin(a0), zz), (rr * math.cos(a1), rr * math.sin(a1), zz), (rr * math.cos(a1), rr * math.sin(a1), zz + 1.1), (rr * math.cos(a0), rr * math.sin(a0), zz + 1.1)][::-1], 1, gold)
    m.prism(_octo(0, 0, SH + 1.2, 32), P["ceil_c"] - 2, P["ceil_c"] + 1, 1, top=False)                     # gold rim where the funnel meets the ceiling
    # STREET SLAB underside (faces down into the funnel): annulus gap_r..fun_top_r with the six oculus holes punched out (fine polar grid,
    # a cell is skipped when its centre lies inside an oculus), then short gold-lined wells through the slab for the gap and each oculus.
    OC = oculi(); GR, OR = P["gap_r"], P["oc_r"]
    NAS, NRS = 180, 16
    for i in range(NRS):
        ra, rb = GR + (FT - GR) * i / NRS, GR + (FT - GR) * (i + 1) / NRS
        for j in range(NAS):
            a0, a1 = 2 * math.pi * j / NAS, 2 * math.pi * (j + 1) / NAS; am, rm = (a0 + a1) / 2, (ra + rb) / 2
            cx_, cy_ = rm * math.cos(am), rm * math.sin(am)
            if any(math.hypot(cx_ - ox, cy_ - oy) < OR + 0.6 for ox, oy in OC): continue                 # skip a little wide; the collar below hides the seam
            m.quad([(ra * math.cos(a0), ra * math.sin(a0), zt_), (ra * math.cos(a1), ra * math.sin(a1), zt_), (rb * math.cos(a1), rb * math.sin(a1), zt_), (rb * math.cos(a0), rb * math.sin(a0), zt_)][::-1], 0, concrete)
    m.prism(_octo(0, 0, GR, 64), zt_, D, 0, steel_, top=False, bottom=False)                              # the gap's well wall
    m.prism(_octo(0, 0, GR + 0.05, 64), D - 1.4, D - 0.4, 1, top=False, bottom=False)                     # glow band just under the street
    for ox, oy in OC:
        m.prism(_octo(ox, oy, OR, 32), zt_ - 0.6, D, 0, gold, top=False, bottom=False)                      # oculus well (gold lined)
        m.prism(_octo(ox, oy, OR + 0.05, 32), zt_ - 0.6, zt_ + 0.3, 1, top=False, bottom=False)             # glow lip seen from below
        A_, B_ = _octo(ox, oy, OR, 32), _octo(ox, oy, OR + 1.8, 32)
        for i in range(32):                                                                                 # gold collar under the slab (covers the grid seam)
            j = (i + 1) % 32; m.quad([(A_[i][0], A_[i][1], zt_ - 0.6), (A_[j][0], A_[j][1], zt_ - 0.6), (B_[j][0], B_[j][1], zt_ - 0.6), (B_[i][0], B_[i][1], zt_ - 0.6)], 0, gold)
    # THE GOLDEN RING: tilted band, inscribed glow belt on the inner face
    seg, hw, th, tilt = 96, 22.0, 9.0, math.radians(5)
    def rp(a, r, zoff):
        x, y = r * math.cos(a), r * math.sin(a); z = P["ring_z"] + zoff + y * math.sin(tilt); return (x, y * math.cos(tilt), z)
    for k in range(seg):
        a0, a1 = 2 * math.pi * k / seg, 2 * math.pi * (k + 1) / seg; R = P["ring_r"]
        m.quad([rp(a0, R, -hw), rp(a1, R, -hw), rp(a1, R, hw), rp(a0, R, hw)], 0, gold)                         # inner face
        m.quad([rp(a0, R + th, hw), rp(a1, R + th, hw), rp(a1, R + th, -hw), rp(a0, R + th, -hw)], 0, bronze)     # outer face
        m.quad([rp(a0, R, hw), rp(a1, R, hw), rp(a1, R + th, hw), rp(a0, R + th, hw)], 0, gold)                   # top lip
        m.quad([rp(a0, R + th, -hw), rp(a1, R + th, -hw), rp(a1, R, -hw), rp(a0, R, -hw)], 0, bronze)             # bottom lip
        m.quad([rp(a0, R - 0.2, -2.5), rp(a1, R - 0.2, -2.5), rp(a1, R - 0.2, 2.5), rp(a0, R - 0.2, 2.5)][::-1], 1, gold)   # glow belt
        for g_ in range(3):                                                                          # inscription glyphs above + below the belt
            ga, gb = a0 + (a1 - a0) * (g_ / 3 + 0.05), a0 + (a1 - a0) * (g_ / 3 + 0.05 + rng.uniform(0.12, 0.26))
            for zz in (-14, -9, 6, 11):
                if rng.random() < 0.6: m.quad([rp(ga, R - 0.25, zz), rp(gb, R - 0.25, zz), rp(gb, R - 0.25, zz + rng.uniform(1.2, 3.0)), rp(ga, R - 0.25, zz + 2)][::-1], 1, gold)
        if k % 8 == 0:                                                                                            # hanging tethers to the terraces
            x, y, z = rp(a0, R + th / 2, hw); m.box(x - 0.6, y - 0.6, z, x + 0.6, y + 0.6, ceil_z(math.hypot(x, y)) + 1, col=bronze)   # hung from the ceiling
    # v02 INCLINE LIFT (replaces the old glass column at x = 247): two gold rails + a glow spine down the EAST face, riding the step corners
    # (rail_x), from the street-level top step to the floor; one bracket per step; the ARRIVAL platform at the foot (east avenue, kept clear).
    D_ = P["pyr_h"]; NS_ = 72
    for t in range(NS_):
        z0_, z1_ = D_ * t / NS_, D_ * (t + 1) / NS_; x0_, x1_ = rail_x(z0_), rail_x(z1_)
        for yy, mi, col_, w_ in ((-2.6, 0, gold, 0.35), (2.6, 0, gold, 0.35), (0.0, 1, gold, 0.18)):
            m.quad([(x0_, yy - w_, z0_ + 0.5), (x0_, yy + w_, z0_ + 0.5), (x1_, yy + w_, z1_ + 0.5), (x1_, yy - w_, z1_ + 0.5)], mi, col_)          # rail top
            m.quad([(x0_, yy - w_, z0_), (x1_, yy - w_, z1_), (x1_, yy - w_, z1_ + 0.5), (x0_, yy - w_, z0_ + 0.5)], 0, bronze)                       # rail side
    stz = P["pyr_h"] / 18
    for k in range(18):                                                                                     # one bracket per step corner
        bx, bz = P["pyr_base"] / 2 * (1 - k / 18), (k + 1) * stz
        for yy in (-2.6, 2.6): m.box(bx - 0.4, yy - 0.4, bz - 0.2, rail_x(bz) + 0.4, yy + 0.4, bz + 0.6, col=bronze)
    XA = rail_x(0.0)
    m.box(XA - 2, -14, 0, XA + 22, 14, 1.0, col=gold); m.box(XA - 2.4, -14.4, 0.8, XA + 22.4, 14.4, 1.05, mat=1)   # arrival platform
    for sy in (-1, 1): m.box(XA - 2, sy * 13.6 - 0.3, 1.0, XA + 22, sy * 13.6 + 0.3, 2.1, col=gold)                # side rails
    m.box(XA - 2, -3.4, 0, XA + 1, 3.4, 0.35, col=bronze)                                                  # buffer stop under the car
    LX = XA + 10.0
    # TRAIN STATION (west): two platforms, canopy, tunnel portals; undersea portal = glass tube start with reef
    # v02 STATION (owner 2026-11-05: "the underground tunnel train that connects to the bazaar, stairs of the train and perfect station
    # organized" - v01 ran both tunnel portals straight through the two platforms). Now: one ISLAND PLATFORM (1.3 m, |y| < ST_PW) between
    # two sunken TRACKS (trench |y| ST_T0..ST_T1, rails at +-ST_TY), portals centred on the tracks, a flight of STAIRS down to the cavern
    # at the hall mouth. South track = Colosseum Line, north track = Undersea Line (glass reef tube). Runtime trains ride hook_track_*.
    SX = -P["R_wall"] - 2
    ST_PW, ST_T0, ST_T1, ST_TY, ST_X0, ST_X1 = 24.6, 25.0, 37.0, 31.0, SX - 112, SX - 6
    m.box(SX - 120, -ST_T0, -2, SX + 4, ST_T0, 0, col=stone)                                                # hall floor under the island
    for s in (-1, 1):
        ya, yb = sorted((s * ST_T0, s * ST_T1)); yc, yd = sorted((s * ST_T1, s * 42.0))
        m.box(SX - 120, ya, -3.0, SX + 4, yb, -1.2, col=dark)                                               # track trench bed
        m.box(SX - 120, yc, -2, SX + 4, yd, 0, col=stone)                                                   # outer walkway strip by the wall
        for ry in (s * ST_TY - 0.9, s * ST_TY + 0.9): m.box(SX - 140, ry - 0.12, -1.2, SX + 2, ry + 0.12, -0.95, col=steel_)   # rails
        for x in range(int(SX - 138), int(SX), 3): m.box(x, s * ST_TY - 1.6, -1.25, x + 0.5, s * ST_TY + 1.6, -1.15, col=bronze)  # sleepers
    m.box(ST_X0, -ST_PW, 0, ST_X1, ST_PW, 1.3, col=ivory)                                                   # the island platform
    for s in (-1, 1): ya, yb = sorted((s * (ST_PW - 0.5), s * ST_PW)); m.box(ST_X0, ya, 1.3, ST_X1, yb, 1.42, mat=1)   # glowing edge line
    for k in range(5):                                                                                      # STAIRS down to the cavern floor (hall mouth)
        z_ = 1.3 * (1 - (k + 1) / 5.0); m.box(ST_X1 + k * 1.6, -12, 0, ST_X1 + (k + 1) * 1.6, 12, max(0.06, z_ + 0.26), col=ivory)
        m.box(ST_X1 + k * 1.6, -12, max(0.06, z_ + 0.26), ST_X1 + k * 1.6 + 0.12, 12, max(0.06, z_ + 0.3), mat=1)   # lit nosing
    for sy in (-1, 1): m.box(ST_X1, sy * 12.4 - 0.2, 0, ST_X1 + 8, sy * 12.4 + 0.2, 2.4, col=gold)          # stair handrails
    for x in range(int(SX - 108), int(SX - 8), 16):
        for py in (-12, 12): m.prism(_octo(x, py, 0.5, 8), 1.3, 12, 0, gold, top=False)                      # canopy columns on the island
    m.box(SX - 118, -38, 12, SX + 2, 38, 13.2, col=bronze); m.box(SX - 118, -34, 11.8, SX + 2, 34, 12.0, mat=1)
    # STATION SHELL (verified in-game 2026-11-05: without it you saw out of the hall into open space): side walls, a vaulted ceiling,
    # and the end wall with openings only where the two tracks enter their bores. The cavern-side mouth stays open (the stairs).
    SH0, SH1, SHZ = SX - 124, SX + 2, 15.0
    for s in (-1, 1):
        ya, yb = sorted((s * 42.0, s * 43.0)); m.box(SH0, ya, -3.0, SH1, yb, SHZ, col=concrete)                 # side wall
        for x in range(int(SH0) + 6, int(SH1), 14): m.box(x, s * 41.6 - 0.3, 2.0, x + 6, s * 41.6 + 0.3, 2.5, mat=1)   # wall light strips
    m.box(SH0, -43.0, SHZ, SH1, 43.0, SHZ + 1.0, col=concrete)                                              # ceiling slab
    for x in range(int(SH0) + 4, int(SH1), 12): m.box(x, -40, SHZ - 0.6, x + 0.8, 40, SHZ, col=steel_)     # ceiling ribs
    PR = 6.5                                                                                                # end wall round the two portals (centre y +-31, floor -1.2)
    m.box(SH0 - 1, -(ST_TY - PR), -3.0, SH0, ST_TY - PR, SHZ, col=concrete)                                 # between the portals
    for s in (-1, 1):
        ya, yb = sorted((s * (ST_TY + PR), s * 43.0)); m.box(SH0 - 1, ya, -3.0, SH0, yb, SHZ, col=concrete)    # outside each portal
        ya, yb = sorted((s * (ST_TY - PR), s * (ST_TY + PR))); m.box(SH0 - 1, ya, -1.2 + PR, SH0, yb, SHZ, col=concrete)   # above each portal
        cy, cz = s * ST_TY, -1.2                                                                            # corner frame: arc -> square opening edge
        for k in range(24):
            a0, a1 = math.pi * k / 24, math.pi * (k + 1) / 24
            def edge(a):   # where the ray from the portal centre at angle a meets the square [cy-PR, cy+PR] x [cz, cz+PR]
                dy, dz = math.cos(a), math.sin(a); t = min(PR / abs(dy) if abs(dy) > 1e-6 else 1e9, PR / dz if dz > 1e-6 else 1e9); return (cy + dy * t, cz + dz * t)
            p0, p1, e0, e1 = (cy + PR * math.cos(a0), cz + PR * math.sin(a0)), (cy + PR * math.cos(a1), cz + PR * math.sin(a1)), edge(a0), edge(a1)
            m.quad([(SH0 - 0.5, p0[0], p0[1]), (SH0 - 0.5, p1[0], p1[1]), (SH0 - 0.5, e1[0], e1[1]), (SH0 - 0.5, e0[0], e0[1])], 0, concrete)
    for s, tube in ((-1, False), (1, True)):                                                                # tunnel portals centred on the tracks
        py = s * ST_TY
        for k in range(24):
            a0, a1 = math.pi * k / 24, math.pi * (k + 1) / 24; r = 6.5
            c0 = (SX - 120, py + r * math.cos(a0), -1.2 + r * math.sin(a0)); c1 = (SX - 120, py + r * math.cos(a1), -1.2 + r * math.sin(a1))
            m.quad([c0, c1, (c1[0] - 4, c1[1], c1[2]), (c0[0] - 4, c0[1], c0[2])], 1 if tube else 0, gold)
        for k in range(24):                                                                                 # dark tunnel bore behind the portal (reads as depth)
            a0, a1 = math.pi * k / 24, math.pi * (k + 1) / 24
            for s0 in range(0, 40, 10):
                if tube: break
                m.quad([(SX - 124 - s0, py + 6.3 * math.cos(a0), -1.2 + 6.3 * math.sin(a0)), (SX - 134 - s0, py + 6.3 * math.cos(a0), -1.2 + 6.3 * math.sin(a0)),
                        (SX - 134 - s0, py + 6.3 * math.cos(a1), -1.2 + 6.3 * math.sin(a1)), (SX - 124 - s0, py + 6.3 * math.cos(a1), -1.2 + 6.3 * math.sin(a1))], 0, dark)
        if tube:                                                                                            # glass tube into the reef + coral clumps
            for k in range(16):
                a0, a1 = math.pi * k / 16, math.pi * (k + 1) / 16
                for s0 in range(0, 160, 20):
                    m.quad([(SX - 124 - s0, py + 7 * math.cos(a0), -1.2 + 7 * math.sin(a0)), (SX - 124 - s0 - 20, py + 7 * math.cos(a0), -1.2 + 7 * math.sin(a0)),
                            (SX - 124 - s0 - 20, py + 7 * math.cos(a1), -1.2 + 7 * math.sin(a1)), (SX - 124 - s0, py + 7 * math.cos(a1), -1.2 + 7 * math.sin(a1))], 2, water)
            for k in range(26):
                x, y = SX - 130 - rng.uniform(0, 150), py + rng.choice((-1, 1)) * rng.uniform(9, 18); c_ = cloth[k % len(cloth)]
                m.prism(_octo(x, y, rng.uniform(1, 2.6), 7), -2, rng.uniform(1.5, 5), 0, c_)
    # FIGHT DISTRICT (owner refs: underground boxing hall, neon city): the AGENT vs AGENT BOXING LEAGUE venue on the north plaza +
    # neon sign blocks on the north terraces. Neon = material slots 3 pink / 4 cyan / 5 violet. Spectating + Sparks prizes only (no wagering).
    VX, VY = 0.0, -60.0   # inside the pyramid's first storey (18.3 m ceiling), entered by the hidden door on the south face
    # THE FIGHT PIT (owner ref 2026-10-23: underground agent-vs-agent / human boxing): a sunken ring in a square well, stacked spectator
    # balconies on all four sides, giant holo screens hung over the ring, neon + graffiti walls, sagging cables. Spectate + Sparks only.
    pitD, PW, ringH = 0.0, 17.0, 1.8   # raised ring on the plaza (the plaza slab can't be holed)
    blk, conc, rust, rope, canvas, emb = _s(0x111218), _s(0x2c2a30), _s(0x5a2a1e), _s(0x15151a), _s(0x6a2418), _s(0xff5a2a)
    m.box(VX - PW, VY - PW, 0.0, VX + PW, VY + PW, 0.06, col=conc)                                         # fight-floor slab
    for (x0, y0, x1, y1) in ((-PW, -PW, -5, -PW + 1), (5, -PW, PW, -PW + 1), (-PW, PW - 1, PW, PW), (-PW, -PW, -PW + 1, PW), (PW - 1, -PW, PW, PW)):
        m.box(VX + x0, VY + y0, 0.0, VX + x1, VY + y1, 1.0, col=blk)                                          # low barrier round the floor
    m.box(VX - 4, VY - PW - 0.1, 0.0, VX + 4, VY - PW + 1.1, 1.05, col=(0.9, 0.3, 0.1)) if False else None   # (entry gap below)
    rz = -pitD + ringH
    m.box(VX - 8, VY - 8, 0.06, VX + 8, VY + 8, rz - 0.15, col=blk); m.box(VX - 7.6, VY - 7.6, rz - 0.15, VX + 7.6, VY + 7.6, rz, col=canvas)   # ring + canvas
    for k in range(48):                                                                                     # red emblem on the canvas
        a0, a1 = 2 * math.pi * k / 48, 2 * math.pi * (k + 1) / 48
        for (r0, r1) in ((4.6, 5.2), (2.0, 2.5)):
            m.quad([(VX + r0 * math.cos(a0), VY + r0 * math.sin(a0), rz + 0.01), (VX + r1 * math.cos(a0), VY + r1 * math.sin(a0), rz + 0.01), (VX + r1 * math.cos(a1), VY + r1 * math.sin(a1), rz + 0.01), (VX + r0 * math.cos(a1), VY + r0 * math.sin(a1), rz + 0.01)], 3, emb)
    for sx in (-1, 1):
        for sy in (-1, 1): m.prism(_octo(VX + sx * 7.6, VY + sy * 7.6, 0.22, 8), rz, rz + 1.9, 0, rope)          # black posts
    for zr in (0.6, 1.1, 1.6):                                                                              # black ropes, red-lit underside strip
        for (x0, y0, x1, y1) in ((-7.6, -7.6, 7.6, -7.6), (7.6, -7.6, 7.6, 7.6), (7.6, 7.6, -7.6, 7.6), (-7.6, 7.6, -7.6, -7.6)):
            dx, dy = (0.05 if x0 == x1 else 0), (0.05 if y0 == y1 else 0)
            m.box(VX + min(x0, x1) - dx, VY + min(y0, y1) - dy, rz + zr, VX + max(x0, x1) + dx, VY + max(y0, y1) + dy, rz + zr + 0.09, col=rope)
    for lvl, zb in enumerate((5.5, 10.5, 15.5)):                                                            # stacked balconies on 4 sides (over the pit rim)
        inset = PW + 2 + lvl * 1.5
        for side in range(4):
            for j in range(10):
                t0, t1 = -inset + j * 2 * inset / 10, -inset + (j + 1) * 2 * inset / 10
                if side == 0: q = [(VX + t0, VY - inset - 5), (VX + t1, VY - inset - 5), (VX + t1, VY - inset), (VX + t0, VY - inset)]
                elif side == 1: q = [(VX + t0, VY + inset), (VX + t1, VY + inset), (VX + t1, VY + inset + 5), (VX + t0, VY + inset + 5)]
                elif side == 2: q = [(VX - inset - 5, VY + t0), (VX - inset, VY + t0), (VX - inset, VY + t1), (VX - inset - 5, VY + t1)]
                else: q = [(VX + inset, VY + t0), (VX + inset + 5, VY + t0), (VX + inset + 5, VY + t1), (VX + inset, VY + t1)]
                m.prism(q, zb - 0.6, zb, 0, conc, top=True, bottom=True)
            if side == 0: e0, e1 = (VX - inset, VY - inset), (VX + inset, VY - inset)
            elif side == 1: e0, e1 = (VX + inset, VY + inset), (VX - inset, VY + inset)
            elif side == 2: e0, e1 = (VX - inset, VY + inset), (VX - inset, VY - inset)
            else: e0, e1 = (VX + inset, VY - inset), (VX + inset, VY + inset)
            m.quad([(e0[0], e0[1], zb), (e1[0], e1[1], zb), (e1[0], e1[1], zb + 1.1), (e0[0], e0[1], zb + 1.1)], 0, rust)     # railing panel
            m.quad([(e0[0], e0[1], zb - 0.62), (e1[0], e1[1], zb - 0.62), (e1[0], e1[1], zb - 0.45), (e0[0], e0[1], zb - 0.45)], 4 if lvl % 2 else 3, gold)   # neon fascia
        for sx in (-1, 1):
            for sy in (-1, 1): m.prism(_octo(VX + sx * (inset + 2.5), VY + sy * (inset + 2.5), 0.6, 8), -pitD if lvl == 0 else zb - 6.6, zb, 0, blk)   # columns
    sw, sh, sz = 11.0, 5.0, 11.8                                                                            # hanging holo screen cube over the ring
    for (x0, y0, x1, y1) in ((-sw / 2, -sw / 2, sw / 2, -sw / 2), (sw / 2, -sw / 2, sw / 2, sw / 2), (sw / 2, sw / 2, -sw / 2, sw / 2), (-sw / 2, sw / 2, -sw / 2, -sw / 2)):
        m.quad([(VX + x0, VY + y0, sz), (VX + x1, VY + y1, sz), (VX + x1, VY + y1, sz + sh), (VX + x0, VY + y0, sz + sh)][::-1], 4, gold)
        m.quad([(VX + x0, VY + y0, sz), (VX + x1, VY + y1, sz), (VX + x1, VY + y1, sz + sh), (VX + x0, VY + y0, sz + sh)], 0, blk)
    m.box(VX - sw / 2, VY - sw / 2, sz + sh, VX + sw / 2, VY + sw / 2, sz + sh + 0.5, col=blk)
    for sx in (-1, 1):
        for sy in (-1, 1): m.box(VX + sx * 5 - 0.1, VY + sy * 5 - 0.1, sz + sh + 0.5, VX + sx * 5 + 0.1, VY + sy * 5 + 0.1, P["pyr_h"] / 18 - 0.2, col=blk)   # hangers to the storey ceiling
    for k in range(18):                                                                                     # sagging cables across the well
        x0, y0 = VX + rng.uniform(-PW - 8, PW + 8), VY - PW - 8; x1, y1 = VX + rng.uniform(-PW - 8, PW + 8), VY + PW + 8; z0 = rng.uniform(P["pyr_h"] / 18 - 1.6, P["pyr_h"] / 18 - 0.3)   # v02: under the (now 16 m) storey ceiling
        if k % 2: x0, y0, x1, y1 = VX - PW - 8, VY + rng.uniform(-PW - 8, PW + 8), VX + PW + 8, VY + rng.uniform(-PW - 8, PW + 8)
        prev = None
        for t in range(9):
            u = t / 8; p_ = (x0 + (x1 - x0) * u, y0 + (y1 - y0) * u, z0 - 2.5 * math.sin(math.pi * u))
            if prev: m.box(min(prev[0], p_[0]) - 0.07, min(prev[1], p_[1]) - 0.07, min(prev[2], p_[2]) - 0.07, max(prev[0], p_[0]) + 0.07, max(prev[1], p_[1]) + 0.07, max(prev[2], p_[2]) + 0.07, col=blk)
            prev = p_
    for k in range(26):                                                                                     # neon + graffiti panels on the back walls
        side = k % 3; w = rng.uniform(3, 9); h = rng.uniform(2, 7); z = rng.uniform(2, max(2.5, P["pyr_h"] / 18 - h - 0.5)); off = rng.uniform(-PW, PW)   # v02: stay under the storey ceiling
        if side == 0: q = [(VX + off - w / 2, VY + PW + 12.9, z), (VX + off + w / 2, VY + PW + 12.9, z), (VX + off + w / 2, VY + PW + 12.9, z + h), (VX + off - w / 2, VY + PW + 12.9, z + h)]
        elif side == 1: q = [(VX - PW - 12.9, VY + off + w / 2, z), (VX - PW - 12.9, VY + off - w / 2, z), (VX - PW - 12.9, VY + off - w / 2, z + h), (VX - PW - 12.9, VY + off + w / 2, z + h)]
        else: q = [(VX + PW + 12.9, VY + off - w / 2, z), (VX + PW + 12.9, VY + off + w / 2, z), (VX + PW + 12.9, VY + off + w / 2, z + h), (VX + PW + 12.9, VY + off - w / 2, z + h)]
        m.quad(q[::-1], 3 + k % 3, gold) if k % 3 != 1 else m.quad(q[::-1], 0, rng.choice((rust, _s(0x3a2a5a), _s(0x1a4a5a))))
    for (x0, y0, x1, y1) in ((-PW - 13, PW + 13, PW + 13, PW + 13.4), (-PW - 13.4, -PW - 13, -PW - 13, PW + 13), (PW + 13, -PW - 13, PW + 13.4, PW + 13)):
        m.box(VX + x0, VY + y0, -pitD, VX + x1, VY + y1, P["pyr_h"] / 18 - 0.1, col=blk)                    # back walls of the fight hall
    for zz in (4.0, 9.0, 14.0):                                                                              # dim work lights under the storey ceiling
        for xx in (-24, 0, 24): m.box(VX + xx - 3, VY - 6, P["pyr_h"] / 18 - 0.5, VX + xx + 3, VY + 6, P["pyr_h"] / 18 - 0.3, mat=1) if zz == 4.0 else None
    hz = P["pyr_h"] / 18                                                                                       # interior shell of the first storey (inside faces)
    hb = P["pyr_base"] / 2 - 0.6
    m.quad([(-hb, -hb, hz - 0.05), (-hb, hb, hz - 0.05), (hb, hb, hz - 0.05), (hb, -hb, hz - 0.05)], 0, blk)   # ceiling (faces down)
    for (a, b) in (((-hb, -hb), (hb, -hb)), ((hb, -hb), (hb, hb)), ((hb, hb), (-hb, hb)), ((-hb, hb), (-hb, -hb))):
        m.quad([(b[0], b[1], 0), (a[0], a[1], 0), (a[0], a[1], hz), (b[0], b[1], hz)], 0, blk)                  # inner walls (face in)
    # entry corridor from the hidden door (south face, y = -pyr_base/2) to the hall
    yS = -P["pyr_base"] / 2
    m.box(-4, yS, 0.0, 4, VY - PW - 14, 0.06, col=conc)
    for sx in (-1, 1): m.box(sx * 4 - (0.4 if sx > 0 else 0), yS, 0, sx * 4 + (0 if sx > 0 else 0.4), VY - PW - 14, 6, col=blk)
    for yy in range(int(yS) + 6, int(VY - PW - 14), 8): m.box(-3.6, yy, 5.6, 3.6, yy + 0.6, 5.8, mat=3)
    # THE HIDDEN DOOR: a gold-framed panel flush with the south face, a keypad beside it (hook_pitdoor)
    m.box(-3.2, yS - 0.45, 0.0, 3.2, yS - 0.05, 6.2, col=_s(0x2a2018))
    for sx in (-1, 1): m.box(sx * 3.2 - 0.25, yS - 0.6, 0, sx * 3.2 + 0.25, yS - 0.05, 6.6, col=gold)
    m.box(-3.45, yS - 0.6, 6.2, 3.45, yS - 0.05, 6.6, col=gold)
    m.box(4.0, yS - 0.5, 1.3, 4.9, yS - 0.05, 2.5, col=blk); m.box(4.15, yS - 0.55, 1.45, 4.75, yS - 0.5, 2.35, mat=4)   # keypad

    for t in range(5):                                                                                      # neon sign blocks on the north terraces
        r0 = 285 + t * 24 - 0.4
        for k in range(14):
            a = math.radians(rng.uniform(52, 128)); w = rng.uniform(4, 11); h = rng.uniform(2, 7); z = t * 16 + rng.uniform(2, 15 - min(h, 13))
            cx_, cy_ = r0 * math.cos(a), r0 * math.sin(a); tx, ty = -math.sin(a), math.cos(a)
            m.quad([(cx_ - tx * w / 2, cy_ - ty * w / 2, z), (cx_ + tx * w / 2, cy_ + ty * w / 2, z), (cx_ + tx * w / 2, cy_ + ty * w / 2, z + h), (cx_ - tx * w / 2, cy_ - ty * w / 2, z + h)][::-1], 3 + (k % 3), gold)
    mats = [mat_body(), mat_named("em_bazaar", _s(0xffc35a), 4.0), mat_named("bazaar_water", _s(0x2a8adf), 1.0),
            mat_named("em_neon_pink", _s(0xff2fa0), 5.0), mat_named("em_neon_cyan", _s(0x22e6ff), 5.0), mat_named("em_neon_violet", _s(0x9a4dff), 5.0), mat_named("em_grate_light", _s(0xdfe8ff), 6.0)]
    ob = m.finish(name, mats, coll); fix_vertex_colors(ob)
    ob["realm"], ob["label"], ob["floor_z"], ob["wall_r"], ob["depth_m"], ob["shaft_r"] = "bazaar", "The Underground Bazaar", 0.0, P["R_wall"], P["ceil_c"] + P["shaft_len"], P["shaft_r"]
    _hook(coll, ob, "hook_lift", (LX, 0, 1.0), shaft_top=ceil_z(LX))                                      # where the rider steps off (arrival platform)
    _hook(coll, ob, "hook_incline_top", (rail_x(P["pyr_h"]), 0, P["pyr_h"] + 0.5), label="Capstone")        # rail top (street level)
    _hook(coll, ob, "hook_incline_bot", (rail_x(0.0), 0, 0.5), label="Bazaar floor")                        # rail foot
    ob["gap_r"], ob["oc_r"], ob["oc_ring"], ob["oc_a0"], ob["slab_t"], ob["fun_top_r"], ob["top_half"] = P["gap_r"], P["oc_r"], P["oc_ring"], P["oc_a0"], P["slab_t"], P["fun_top_r"], P["pyr_base"] / 2 / 18
    _hook(coll, ob, "hook_line_colosseum", (SX - 60, -21, 1.3), line="colosseum", label="Colosseum Line")     # v02: platform edge beside the south track
    _hook(coll, ob, "hook_line_undersea", (SX - 60, 21, 1.3), line="undersea", label="Undersea Line")          # v02: platform edge beside the north track
    _hook(coll, ob, "hook_track_colosseum", (SX - 60, -31, -0.9), line="colosseum")                          # train path: x runs SX-150 (tunnel) .. SX-8
    _hook(coll, ob, "hook_track_undersea", (SX - 60, 31, -0.9), line="undersea")
    ob["st_pw"], ob["st_x0"], ob["st_x1"] = 24.6, SX - 112, SX - 6
    _hook(coll, ob, "hook_boxing", (0.0, -60.0, 1.9), venue="agent-boxing-league", label="Agent Boxing League")
    _hook(coll, ob, "hook_pitdoor", (0.0, -P["pyr_base"] / 2 - 2.0, 0.0), label="Hidden door")
    _hook(coll, ob, "hook_pitspawn", (0.0, -60.0 - 17.0 - 6.0, 0.1))
    return ob


BAZAAR_BUILDERS = dict(bazaar=build_bazaar)
