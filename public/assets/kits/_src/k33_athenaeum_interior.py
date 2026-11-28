# SHADDAI Kit 33 - ATHENAEUM INTERIOR (2026-10-23, owner refs: white + gold rotunda under a geodesic glass dome with a hanging core and a
# holo globe over a pool; classrooms with floor-to-ceiling windows, holo desks, a holo teaching projection and living green walls; a
# command atrium with tiered balconies round a holo world map). Built ON the campus plan (public/athenaeum-layout.js) so every station,
# collider and class keeps working: rotunda R 34 m / 30 m high, six wings at 30/90/150/210/270/330 deg (along 40..84 m, half width 12,
# 14 m high, 14 m doorways), north apse (Dean's Atrium, r 14, 22 m), south gate corridor to 64 m.
# Frame: game +x east, +z south -> Blender x = x, y = -z (north = +y). Origin = rotunda centre, floor z = 0.
# Materials: 0 body (vertex colour), 1 gold glow (em_ath_gold), 2 holo cyan (ath_holo), 3 glass (ath_glass, runtime transparent).
# Run after k1_tower.py, k8_realm_stations.py, k28_realm_landmarks.py, k31_edge_realms.py. Export: tools/k33_export_bg.py.
import bpy, math, random

ATH = dict(F2=9.0, F2_r0=16.0, LIFT_R=13.8, LIFT_DEG=(60.0, 300.0), R=34.0, H_DRUM=18.0, H_DOME=30.0, door=7.0, wing0=40.0, wing_len=44.0, wing_half=12.0, wing_h=14.0, apse_r=14.0, apse_h=22.0, gate_end=64.0)
WINGS = [30, 90, 150, 210, 270, 330]


def _pol(deg, r): a = math.radians(deg); return (math.sin(a) * r, math.cos(a) * r)


def build_athenaeum():
    name = "shaddai_athenaeum_interior"; coll = _coll("K33_athenaeum"); _clear(name); m = MB(); rng = random.Random(3333); P = ATH
    marble, white, pearl, goldc, shade, leaf, leaf2, deskc, floor2 = _s(0xf2efe8), _s(0xfafaf7), _s(0xe4e1da), _s(0xd9b25a), _s(0xb9b5ac), _s(0x3f8a3a), _s(0x2f6e30), _s(0xf4f2ee), _s(0xdcd8cf)
    R, HD = P["R"], P["H_DRUM"]
    # ---------------- ROTUNDA FLOOR: marble, gold inlay rings, the railed opening onto the lower ring + pool + holo globe
    def ring(r0, r1, z, col, n=64, mi=0):
        for i in range(n):
            a0, a1 = 2 * math.pi * i / n, 2 * math.pi * (i + 1) / n
            m.quad([(r0 * math.cos(a0), r0 * math.sin(a0), z), (r1 * math.cos(a0), r1 * math.sin(a0), z), (r1 * math.cos(a1), r1 * math.sin(a1), z), (r0 * math.cos(a1), r0 * math.sin(a1), z)], mi, col)
    ring(11.5, R, 0.0, marble)
    for r in (14, 20, 27): ring(r, r + 0.25, 0.02, goldc, mi=1)
    ring(4.5, 11.5, -4.0, floor2)                                                                          # lower ring (visible through the opening)
    m.prism(_octo(0, 0, 11.5, 48)[::-1], -4.0, 0.0, 0, pearl, top=False)                                     # opening wall
    m.prism(_octo(0, 0, 4.5, 48), -4.0, -3.4, 0, pearl, top=True)                                           # pool rim
    m.prism(_octo(0, 0, 4.2, 48), -3.6, -3.5, 2, top=True)                                                  # holo pool surface
    for k in range(32):                                                                                      # gold railing round the opening
        a = 2 * math.pi * k / 32; x, y = 11.7 * math.cos(a), 11.7 * math.sin(a)
        m.prism(_octo(x, y, 0.06, 6), 0, 1.05, 1, top=False)
    m.prism(_octo(0, 0, 11.9, 48), 1.0, 1.12, 1, top=False); m.prism(_octo(0, 0, 11.6, 48)[::-1], 1.0, 1.12, 1, top=False); ring(11.6, 11.9, 1.12, goldc, 48, 1)   # handrail = ring, not a disc
    # holo globe: lat/long shell (holo material) floating over the pool
    gz, gr = 5.0, 2.6
    for la in range(6):
        e0, e1 = -math.pi / 2 + math.pi * la / 6, -math.pi / 2 + math.pi * (la + 1) / 6
        for lo in range(12):
            a0, a1 = 2 * math.pi * lo / 12, 2 * math.pi * (lo + 1) / 12
            if (la + lo) % 2: continue
            p = lambda e, a: (gr * math.cos(e) * math.cos(a), gr * math.cos(e) * math.sin(a), gz + gr * math.sin(e))
            m.quad([p(e0, a0), p(e0, a1), p(e1, a1), p(e1, a0)], 2, white)
    m.prism(_octo(0, 0, 3.4, 32), gz - 0.05, gz + 0.05, 2, top=True)                                        # equator halo
    # ---------------- DRUM WALL with 8 openings (6 wings, apse N, gate S), oval portholes, organic columns
    openings = [(d, P["door"]) for d in WINGS] + [(0, 6.0), (180, P["door"])]
    def blocked(deg):
        for (d, half) in openings:
            dd = abs((deg - d + 180) % 360 - 180)
            if dd < math.degrees(half / R): return True
        return False
    seg = 120
    for k in range(seg):
        d0, d1 = 360 * k / seg, 360 * (k + 1) / seg
        if blocked((d0 + d1) / 2): continue
        (x0, y0), (x1, y1) = _pol(d0, R), _pol(d1, R)
        m.quad([(x0, y0, 0), (x1, y1, 0), (x1, y1, HD), (x0, y0, HD)][::-1], 0, white, ao="bot")
        if k % 5 == 2:                                                                                        # oval porthole (soft glow)
            dm = (d0 + d1) / 2
            for j in range(10):
                t0, t1 = 2 * math.pi * j / 10, 2 * math.pi * (j + 1) / 10
                (cx, cy) = _pol(dm, R - 0.06); tx, ty = math.cos(math.radians(dm)), -math.sin(math.radians(dm))
                pa = (cx + tx * 1.6 * math.cos(t0), cy + ty * 1.6 * math.cos(t0), 9 + 2.2 * math.sin(t0)); pb = (cx + tx * 1.6 * math.cos(t1), cy + ty * 1.6 * math.cos(t1), 9 + 2.2 * math.sin(t1))
                m.quad([(cx, cy, 9), pa, pb], 2, white)
    for (d, half) in openings:                                                                                 # flared white columns + gold arch at every opening
        for sgn in (-1, 1):
            dd = d + sgn * math.degrees(half / R + 0.04); (x, y) = _pol(dd, R - 1.2)
            NZ, NSd = 18, 16                                                                                      # smooth flared shaft (continuous, no steps)
            rad_ = lambda z: 0.85 + 0.75 * ((z - HD / 2) / (HD / 2)) ** 2
            ringz = [[(x + rad_(HD * k / NZ) * math.cos(2 * math.pi * j / NSd), y + rad_(HD * k / NZ) * math.sin(2 * math.pi * j / NSd), HD * k / NZ) for j in range(NSd)] for k in range(NZ + 1)]
            for k in range(NZ):
                for j in range(NSd):
                    j2 = (j + 1) % NSd; f = m.quad([ringz[k][j], ringz[k][j2], ringz[k + 1][j2], ringz[k + 1][j]], 0, white); f.smooth = True
            m.prism(_octo(x, y, 1.0, 10), HD - 1.4, HD - 1.1, 1, top=False)
        (ax0, ay0), (ax1, ay1) = _pol(d - math.degrees(half / R), R - 0.1), _pol(d + math.degrees(half / R), R - 0.1)
        for j in range(12):                                                                                    # arch band
            t0, t1 = math.pi * j / 12, math.pi * (j + 1) / 12
            qa = (ax0 + (ax1 - ax0) * (0.5 - 0.5 * math.cos(t0)), ay0 + (ay1 - ay0) * (0.5 - 0.5 * math.cos(t0)), 10 + 4 * math.sin(t0))
            qb = (ax0 + (ax1 - ax0) * (0.5 - 0.5 * math.cos(t1)), ay0 + (ay1 - ay0) * (0.5 - 0.5 * math.cos(t1)), 10 + 4 * math.sin(t1))
            m.quad([qa, qb, (qb[0], qb[1], HD), (qa[0], qa[1], HD)], 0, pearl)
            m.quad([qa, qb, (qb[0], qb[1], qb[2] + 0.3), (qa[0], qa[1], qa[2] + 0.3)], 1, goldc)
    # ---------------- BALCONY LEVEL (z = HD): annular deck r 27..34, gold rail, two curved stairs from the floor
    ring(27.0, R, HD, pearl); ring(27.0, R, HD - 0.4, shade)
    for k in range(72):
        a = 2 * math.pi * k / 72; m.prism(_octo(27.2 * math.cos(a), 27.2 * math.sin(a), 0.05, 6), HD, HD + 1.05, 1, top=False)
    m.prism(_octo(0, 0, 27.35, 72), HD + 1.0, HD + 1.1, 1, top=False); m.prism(_octo(0, 0, 27.05, 72)[::-1], HD + 1.0, HD + 1.1, 1, top=False); ring(27.05, 27.35, HD + 1.1, goldc, 72, 1)
    for base in (120, 240):                                                                                     # curved stairs hugging the wall
        for st in range(30):
            a0, a1 = math.radians(base + st * 1.6), math.radians(base + (st + 1) * 1.6); z = (st + 1) * P["F2"] / 30
            p4 = [(29.5 * math.sin(a0), 29.5 * math.cos(a0)), (33.6 * math.sin(a0), 33.6 * math.cos(a0)), (33.6 * math.sin(a1), 33.6 * math.cos(a1)), (29.5 * math.sin(a1), 29.5 * math.cos(a1))]
            m.prism(p4[::-1], z - 0.35, z, 0, white)
            if st % 3 == 0: m.prism(_octo(29.4 * math.sin(a0), 29.4 * math.cos(a0), 0.05, 6), z, z + 1.0, 1, top=False)
    # ---------------- SECOND FLOOR (owner 2026-10-23: "the athenaeum two floors with an elevator"): a gallery ring at 9 m round the
    # rotunda (the centre stays open to the core + globe), glass balustrade + gold rail, study pods and planters; two GLASS CAPSULE
    # ELEVATORS (owner ref: chrome-capped glass cars on polished rails) at 60 / 300 deg dock at both floors (hook_lift_*; the cars are
    # child objects athena_lift_car_* that the game moves).
    F2, F0 = P["F2"], P["F2_r0"]
    def near_lift(deg): return any(abs((deg - d + 180) % 360 - 180) < 9 for d in P["LIFT_DEG"])
    for k in range(96):
        d0, d1 = 360 * k / 96, 360 * (k + 1) / 96
        (a0x, a0y), (a1x, a1y) = _pol(d0, F0), _pol(d1, F0); (b0x, b0y), (b1x, b1y) = _pol(d0, R - 0.2), _pol(d1, R - 0.2)
        m.quad([(a0x, a0y, F2), (a1x, a1y, F2), (b1x, b1y, F2), (b0x, b0y, F2)][::-1], 0, marble)                       # walk surface
        m.quad([(a0x, a0y, F2 - 0.6), (b0x, b0y, F2 - 0.6), (b1x, b1y, F2 - 0.6), (a1x, a1y, F2 - 0.6)][::-1], 0, white)   # soffit
        m.quad([(a0x, a0y, F2 - 0.6), (a1x, a1y, F2 - 0.6), (a1x, a1y, F2), (a0x, a0y, F2)], 0, pearl)                      # edge
        if k % 2 == 0: m.quad([(a0x * 1.02, a0y * 1.02, F2 - 0.62), (a1x * 1.02, a1y * 1.02, F2 - 0.62), (a1x * 1.08, a1y * 1.08, F2 - 0.62), (a0x * 1.08, a0y * 1.08, F2 - 0.62)], 1, white)   # soffit glow
        if not near_lift((d0 + d1) / 2):                                                                                    # balustrade (glass + gold top rail)
            m.quad([(a0x, a0y, F2), (a1x, a1y, F2), (a1x, a1y, F2 + 1.05), (a0x, a0y, F2 + 1.05)], 3, white)
            m.quad([(a0x, a0y, F2 + 1.05), (a1x, a1y, F2 + 1.05), (a1x, a1y, F2 + 1.15), (a0x, a0y, F2 + 1.15)], 1, goldc)
    for k in range(12):                                                                                                     # study pods + planters on the gallery
        deg = 15 + k * 30
        if near_lift(deg): continue
        x, y = _pol(deg, 26)
        if k % 3 == 0: m.prism(_octo(x, y, 1.8, 14), F2, F2 + 0.9, 0, white); m.prism(_octo(x, y, 1.6, 14), F2 + 0.9, F2 + 1.0, 0, leaf2)
        else:
            m.prism(_octo(x, y, 1.3, 12), F2, F2 + 0.75, 0, deskc)
            m.quad([(x - 0.8, y, F2 + 0.8), (x + 0.8, y, F2 + 0.8), (x + 0.8, y, F2 + 1.6), (x - 0.8, y, F2 + 1.6)], 2, white)
            m.quad([(x + 0.8, y, F2 + 0.8), (x - 0.8, y, F2 + 0.8), (x - 0.8, y, F2 + 1.6), (x + 0.8, y, F2 + 1.6)], 2, white)
    for i_, deg in enumerate(P["LIFT_DEG"]):                                                                                   # elevator shafts: chrome rails + rings
        lx, ly = _pol(deg, P["LIFT_R"])
        for q in range(4):
            a = math.pi / 4 + q * math.pi / 2; rx, ry = lx + 2.6 * math.cos(a), ly + 2.6 * math.sin(a)
            m.prism(_octo(rx, ry, 0.16, 8), 0, HD + 1.5, 0, _s(0xcfd6de), top=True)
        for zz in (0.05, F2 + 0.05, HD + 1.4): m.prism(_octo(lx, ly, 2.75, 24), zz, zz + 0.12, 1, top=False); m.prism(_octo(lx, ly, 2.55, 24)[::-1], zz, zz + 0.12, 1, top=False)
        m.prism(_octo(lx, ly, 2.9, 24), HD + 1.5, HD + 2.1, 0, _s(0xcfd6de))
    # ---------------- GEODESIC DOME: white ribs + glass panels from the drum top to the oculus
    rings_, merid = 6, 24
    def dp(i, j):
        e = (math.pi / 2) * i / rings_ * 0.92; a = 2 * math.pi * j / merid + (math.pi / merid if i % 2 else 0)
        return ((R) * math.cos(e) * math.cos(a), (R) * math.cos(e) * math.sin(a), HD + (P["H_DOME"] - HD + 8) * math.sin(e))
    for i in range(rings_):
        for j in range(merid):
            A_, B_, C_ = dp(i, j), dp(i, j + 1), dp(i + 1, j)
            m.quad([A_, B_, C_], 3, white); D_ = dp(i + 1, j + 1); m.quad([B_, D_, C_], 3, white)
            for (p_, q_) in ((A_, B_), (A_, C_), (B_, C_)):                                                     # ribs: strips in the dome's tangent plane
                ex, ey, ez = q_[0] - p_[0], q_[1] - p_[1], q_[2] - p_[2]
                mx_, my_, mz_ = (p_[0] + q_[0]) / 2, (p_[1] + q_[1]) / 2, (p_[2] + q_[2]) / 2 - HD
                nl = math.sqrt(mx_ * mx_ + my_ * my_ + mz_ * mz_) or 1; nx_, ny_, nz_ = mx_ / nl, my_ / nl, mz_ / nl
                wx, wy, wz = ey * nz_ - ez * ny_, ez * nx_ - ex * nz_, ex * ny_ - ey * nx_
                wl = math.sqrt(wx * wx + wy * wy + wz * wz) or 1; wx, wy, wz = wx / wl * 0.45, wy / wl * 0.45, wz / wl * 0.45
                ix, iy, iz = -nx_ * 0.12, -ny_ * 0.12, -nz_ * 0.12
                quad = [(p_[0] - wx + ix, p_[1] - wy + iy, p_[2] - wz + iz), (q_[0] - wx + ix, q_[1] - wy + iy, q_[2] - wz + iz), (q_[0] + wx + ix, q_[1] + wy + iy, q_[2] + wz + iz), (p_[0] + wx + ix, p_[1] + wy + iy, p_[2] + wz + iz)]
                m.quad(quad, 0, white); m.quad(quad[::-1], 0, white)
    ztop = dp(rings_, 0)[2]
    m.prism(_octo(0, 0, R * math.cos(math.pi / 2 * 0.92), 24), ztop - 0.6, ztop, 0, goldc)
    # ---------------- HANGING CORE: column from the oculus with stacked rings (gold edges, glowing undersides) ending in an emitter
    m.prism(_octo(0, 0, 1.4, 16), 12, ztop, 0, white, top=False)
    for (rr, zz) in ((9.0, 22.5), (6.2, 19.5), (3.8, 16.5)):
        m.prism(_octo(0, 0, rr, 48), zz, zz + 0.9, 0, white, top=True, bottom=True)
        m.prism(_octo(0, 0, rr + 0.12, 48), zz + 0.35, zz + 0.55, 1, top=False)
        m.prism(_octo(0, 0, rr - 0.6, 48), zz - 0.02, zz, 2, top=False, bottom=True)
        for k in range(6): a = math.pi * k / 3; m.box(rr * 0.5 * math.cos(a) - 0.1, rr * 0.5 * math.sin(a) - 0.1, zz + 0.9, rr * 0.5 * math.cos(a) + 0.1, rr * 0.5 * math.sin(a) + 0.1, zz + 3.0, col=goldc)
    m.prism(_octo(0, 0, 2.4, 16), 11.0, 12.0, 0, goldc); m.prism(_octo(0, 0, 1.2, 16), 9.5, 11.0, 2, bottom=True)
    # ---------------- planters + display pods on the main floor
    for k in range(10):
        a = 2 * math.pi * (k + 0.5) / 10
        if blocked(math.degrees(a) % 360) or abs(((math.degrees(a)) % 360) - 180) < 20: pass
        x, y = 17 * math.cos(a), 17 * math.sin(a)
        if k % 2 == 0:
            m.prism(_octo(x, y, 2.2, 14), 0, 0.9, 0, white); m.prism(_octo(x, y, 2.0, 14), 0.9, 1.0, 0, leaf2)
            for f in range(7): fa = rng.uniform(0, 2 * math.pi); m.quad([(x, y, 1.0), (x + 1.8 * math.cos(fa), y + 1.8 * math.sin(fa), 2.2), (x + 1.2 * math.cos(fa + 0.4), y + 1.2 * math.sin(fa + 0.4), 2.6)], 0, leaf)
        else:
            m.prism(_octo(x, y, 1.1, 14), 0, 0.6, 0, white); m.prism(_octo(x, y, 0.9, 14), 0.6, 3.2, 3, top=False); m.prism(_octo(x, y, 0.45, 10), 1.0, 2.6, 2, top=True, bottom=True)
            m.prism(_octo(x, y, 1.1, 14), 3.2, 3.6, 1, top=True)
    # ---------------- WINGS: classrooms (window wall, green wall, holo desks, teaching projection, light strips)
    W0, WL, WH, HH = P["wing0"], P["wing_len"], P["wing_half"], P["wing_h"]
    for d in WINGS:
        a = math.radians(d); ux, uy = math.sin(a), math.cos(a); vx, vy = -uy, ux        # along (out from centre) / across
        def at(al, ac, z=0.0): return (ux * al + vx * ac, uy * al + vy * ac, z)
        def quad_w(al0, al1, ac, z0, z1, mi, col, flip=False):
            v = [at(al0, ac, z0), at(al1, ac, z0), at(al1, ac, z1), at(al0, ac, z1)]; m.quad(v[::-1] if flip else v, mi, col)
        # floor + ceiling
        m.quad([at(R - 1, -P["door"]), at(W0, -P["door"]), at(W0, P["door"]), at(R - 1, P["door"])], 0, marble)                 # doorway corridor floor
        for sgn in (-1, 1): quad_w(R - 1, W0, sgn * P["door"], 0, 12, 0, white, flip=sgn < 0)
        m.quad([at(R - 1, -P["door"], 12), at(R - 1, P["door"], 12), at(W0, P["door"], 12), at(W0, -P["door"], 12)], 0, pearl)
        m.quad([at(W0, -WH), at(W0 + WL, -WH), at(W0 + WL, WH), at(W0, WH)], 0, marble)
        m.quad([at(W0, -WH, HH), at(W0, WH, HH), at(W0 + WL, WH, HH), at(W0 + WL, -WH, HH)], 0, white)
        for al in range(int(W0) + 4, int(W0 + WL), 8): m.quad([at(al, -WH + 1, HH - 0.05), at(al, WH - 1, HH - 0.05), at(al + 0.6, WH - 1, HH - 0.05), at(al + 0.6, -WH + 1, HH - 0.05)], 1, white)   # light strips
        # VAULTED ROOF (owner 2026-10-23: "the top of the athenaeum buildings need to be done correctly not just flat but beautiful"):
        # a barrel vault of white ribs + glass bays over each wing, gold ridge + eave fascia, curved glass gable at the far end
        VR, NS = 5.5, 12
        def vp(t, al, lift=0.0):
            ac = -(WH + 1.0) * math.cos(math.pi * t); z = HH + 0.3 + (VR + lift) * math.sin(math.pi * t); return at(al, ac, z)
        for i in range(NS):
            t0, t1 = i / NS, (i + 1) / NS; glass_bay = 2 <= i < NS - 2
            for al in range(int(W0), int(W0 + WL), 4):
                a0_, a1_ = al, min(al + 4, W0 + WL)
                m.quad([vp(t0, a0_), vp(t0, a1_), vp(t1, a1_), vp(t1, a0_)][::-1], 3 if glass_bay else 0, white)
                m.quad([vp(t0, a0_, -0.25), vp(t1, a0_, -0.25), vp(t1, a1_, -0.25), vp(t0, a1_, -0.25)][::-1], 3 if glass_bay else 0, white)
            for al in range(int(W0), int(W0 + WL) + 1, 4):                                                      # ribs (arched, both faces)
                rq = [vp(t0, al - 0.25, 0.25), vp(t0, al + 0.25, 0.25), vp(t1, al + 0.25, 0.25), vp(t1, al - 0.25, 0.25)]
                m.quad(rq, 0, white); m.quad(rq[::-1], 0, white)
        for al in range(int(W0), int(W0 + WL), 4):                                                              # gold ridge
            m.quad([vp(0.5, al, 0.3), vp(0.5, al + 4, 0.3), vp(0.52, al + 4, 0.32), vp(0.48, al, 0.32)][::-1], 1, goldc)
        for sgn in (-1, 1):                                                                                      # eave fascia (gold strip) + overhang
            m.quad([at(W0 - 0.5, sgn * (WH + 1.0), HH + 0.1), at(W0 + WL + 0.5, sgn * (WH + 1.0), HH + 0.1), at(W0 + WL + 0.5, sgn * (WH + 1.0), HH + 0.55), at(W0 - 0.5, sgn * (WH + 1.0), HH + 0.55)][:: (1 if sgn > 0 else -1)], 1, goldc)
            m.quad([at(W0 - 0.5, sgn * WH, HH + 0.1), at(W0 + WL + 0.5, sgn * WH, HH + 0.1), at(W0 + WL + 0.5, sgn * (WH + 1.0), HH + 0.1), at(W0 - 0.5, sgn * (WH + 1.0), HH + 0.1)][:: (-1 if sgn > 0 else 1)], 0, white)
        for i in range(NS):                                                                                      # curved glass gable at the far end
            t0, t1 = i / NS, (i + 1) / NS; e = W0 + WL + 0.02
            c0 = at(e, 0, HH + 0.3); m.quad([c0, vp(t0, e), vp(t1, e)], 3, white); m.quad([c0, vp(t1, e), vp(t0, e)], 3, white)
        # outer facade on the solid side: white vertical fins + round portholes (glow) instead of a blank wall
        for al in range(int(W0) + 2, int(W0 + WL), 4):
            f0, f1 = at(al - 0.2, -WH - 0.05), at(al + 0.2, -WH - 0.05)
            m.quad([(f0[0], f0[1], 0), (f1[0], f1[1], 0), (f1[0], f1[1], HH), (f0[0], f0[1], HH)][::-1], 0, pearl)
            o_ = at(al + 2, -WH - 0.9)
            m.prism(_octo(o_[0], o_[1], 0.12, 6), 0, HH, 0, white, top=False)
        for al in range(int(W0) + 4, int(W0 + WL), 8):
            for zz in (4.0, 9.5):
                c_ = at(al, -WH - 0.08, zz)
                for j in range(12):
                    t0, t1 = 2 * math.pi * j / 12, 2 * math.pi * (j + 1) / 12
                    p0, p1 = at(al + 1.1 * math.cos(t0), -WH - 0.08, zz + 1.1 * math.sin(t0)), at(al + 1.1 * math.cos(t1), -WH - 0.08, zz + 1.1 * math.sin(t1))
                    m.quad([c_, p1, p0], 2, white)
        # end wall (front of class: big holo board) + entry wall with the doorway
        quad_w(0, 0, 0, 0, 0, 0, white)
        m.quad([at(W0 + WL, -WH), at(W0 + WL, WH), at(W0 + WL, WH, HH), at(W0 + WL, -WH, HH)], 0, white)
        m.quad([at(W0 + WL - 0.1, -6), at(W0 + WL - 0.1, 6), at(W0 + WL - 0.1, 6, 9), at(W0 + WL - 0.1, -6, 9)], 2, white)        # holo board
        for (ac0, ac1) in ((-WH, -P["door"]), (P["door"], WH)):
            m.quad([at(W0, ac0), at(W0, ac0, HH), at(W0, ac1, HH), at(W0, ac1)], 0, white)
        m.quad([at(W0, -P["door"], 12), at(W0, -P["door"], HH), at(W0, P["door"], HH), at(W0, P["door"], 12)], 0, white)
        # window wall (+across): glass with mullions;  green wall (-across): planted panels on white shelves
        quad_w(W0, W0 + WL, WH, 0, 0.6, 0, white)
        quad_w(W0, W0 + WL, WH, 0.6, HH, 3, white)
        for al in range(int(W0), int(W0 + WL) + 1, 4): m.quad([at(al - 0.12, WH - 0.05, 0.6), at(al + 0.12, WH - 0.05, 0.6), at(al + 0.12, WH - 0.05, HH), at(al - 0.12, WH - 0.05, HH)], 0, white)
        quad_w(W0, W0 + WL, -WH, 0, HH, 0, white, flip=True)
        for z0 in (2.0, 5.5, 9.0):
            m.quad([at(W0 + 2, -WH + 0.05, z0), at(W0 + WL - 2, -WH + 0.05, z0), at(W0 + WL - 2, -WH + 0.05, z0 + 2.6), at(W0 + 2, -WH + 0.05, z0 + 2.6)][::-1], 0, leaf if z0 != 5.5 else leaf2)
            m.box(*at(W0 + 2, -WH, z0 - 0.3)[:2], z0 - 0.3, *at(W0 + WL - 2, -WH + 1.0, 0)[:2], z0, col=white) if False else None
        # desk rows facing the holo board: curved white desks + glowing screens
        for row in range(5):
            al = W0 + 8 + row * 6.0
            for c in (-8.5, -4.5, 0.5, 4.5, 8.5):
                if abs(c) < 1.5: continue
                cx_, cy_, _ = at(al, c); m.prism(_octo(cx_, cy_, 1.25, 10), 0, 0.75, 0, deskc)
                sx, sy, _ = at(al + 0.6, c)
                m.quad([(sx - vx * 0.8, sy - vy * 0.8, 0.8), (sx + vx * 0.8, sy + vy * 0.8, 0.8), (sx + vx * 0.8, sy + vy * 0.8, 1.6), (sx - vx * 0.8, sy - vy * 0.8, 1.6)], 2, white)
                bx, by, _ = at(al - 1.4, c); m.prism(_octo(bx, by, 0.5, 10), 0, 0.5, 0, pearl); m.box(bx - 0.5, by - 0.5, 0.5, bx + 0.5, by + 0.5, 1.2, col=pearl) if False else None
        # teaching projection: pedestal + glowing figure at the front
        px, py, _ = at(W0 + WL - 5, 0); m.prism(_octo(px, py, 1.4, 16), 0, 0.3, 1, top=True)
        m.prism(_octo(px, py, 0.35, 10), 0.3, 1.9, 2, top=False); m.prism(_octo(px, py, 0.55, 10), 1.9, 2.6, 2, top=True)
    # ---------------- DEAN'S ATRIUM (north apse): tiered balconies round a holo world map ring
    ay = P["wing0"] + P["apse_r"]; AR = P["apse_r"]
    m.prism(_octo(0, ay, AR, 32), -0.02, 0.0, 0, marble, top=True)
    m.quad([(-6, R - 1, 0), (6, R - 1, 0), (6, P["wing0"], 0), (-6, P["wing0"], 0)], 0, marble)
    for sgn in (-1, 1): m.quad([(sgn * 6, R - 1, 0), (sgn * 6, P["wing0"], 0), (sgn * 6, P["wing0"], 12), (sgn * 6, R - 1, 12)][:: (1 if sgn > 0 else -1)], 0, white)
    for k in range(48):
        a0, a1 = 2 * math.pi * k / 48, 2 * math.pi * (k + 1) / 48
        if abs(math.atan2(math.sin(a0 + math.pi / 2), math.cos(a0 + math.pi / 2))) < 0.42: continue        # doorway on the south side
        p0, p1 = (AR * math.cos(a0), ay + AR * math.sin(a0)), (AR * math.cos(a1), ay + AR * math.sin(a1))
        m.quad([(p0[0], p0[1], 0), (p1[0], p1[1], 0), (p1[0], p1[1], P["apse_h"]), (p0[0], p0[1], P["apse_h"])][::-1], 0, white)
        if k % 3 == 0: m.quad([(p0[0] * 0.995, ay + (p0[1] - ay) * 0.995, 4), (p1[0] * 0.995, ay + (p1[1] - ay) * 0.995, 4), (p1[0] * 0.995, ay + (p1[1] - ay) * 0.995, 18), (p0[0] * 0.995, ay + (p0[1] - ay) * 0.995, 18)][::-1], 3, white)
    for t, zz in enumerate((6.0, 11.0, 16.0)):                                                                   # tiered balconies
        r0 = AR - 3.2 - t * 0.0
        for k in range(48):
            a0, a1 = 2 * math.pi * k / 48, 2 * math.pi * (k + 1) / 48
            if abs(math.atan2(math.sin(a0 + math.pi / 2), math.cos(a0 + math.pi / 2))) < 0.42: continue
            m.quad([(r0 * math.cos(a0), ay + r0 * math.sin(a0), zz), (AR * math.cos(a0), ay + AR * math.sin(a0), zz), (AR * math.cos(a1), ay + AR * math.sin(a1), zz), (r0 * math.cos(a1), ay + r0 * math.sin(a1), zz)][::-1], 0, pearl)
            m.quad([(r0 * math.cos(a0), ay + r0 * math.sin(a0), zz), (r0 * math.cos(a1), ay + r0 * math.sin(a1), zz), (r0 * math.cos(a1), ay + r0 * math.sin(a1), zz + 1.0), (r0 * math.cos(a0), ay + r0 * math.sin(a0), zz + 1.0)], 3, white)
            m.quad([(r0 * math.cos(a0), ay + r0 * math.sin(a0), zz + 1.0), (r0 * math.cos(a1), ay + r0 * math.sin(a1), zz + 1.0), (r0 * math.cos(a1), ay + r0 * math.sin(a1), zz + 1.1), (r0 * math.cos(a0), ay + r0 * math.sin(a0), zz + 1.1)], 1, goldc)
    m.prism(_octo(0, ay, 5.0, 40), 0, 0.9, 0, white); m.prism(_octo(0, ay, 4.6, 40), 0.9, 0.95, 2, top=True)       # world map table
    for k in range(12):
        a = 2 * math.pi * k / 12; x, y = 7.2 * math.cos(a), ay + 7.2 * math.sin(a); m.prism(_octo(x, y, 0.9, 8), 0, 0.8, 0, deskc)
        m.quad([(x - 0.7 * math.sin(a), y + 0.7 * math.cos(a), 0.85), (x + 0.7 * math.sin(a), y - 0.7 * math.cos(a), 0.85), (x + 0.7 * math.sin(a), y - 0.7 * math.cos(a), 1.6), (x - 0.7 * math.sin(a), y + 0.7 * math.cos(a), 1.6)], 2, white)
    m.prism(_octo(0, ay, AR + 0.4, 32), P["apse_h"], P["apse_h"] + 0.6, 1, top=False)                        # gold cornice
    for la in range(6):                                                                                            # ribbed dome (glass bays between white ribs)
        e0, e1 = (math.pi / 2) * la / 6, (math.pi / 2) * (la + 1) / 6
        for lo in range(24):
            a0, a1 = 2 * math.pi * lo / 24, 2 * math.pi * (lo + 1) / 24; ra, rb = (AR + 0.2) * math.cos(e0), max(0.6, (AR + 0.2) * math.cos(e1)); za, zb = P["apse_h"] + 0.6 + 9 * math.sin(e0), P["apse_h"] + 0.6 + 9 * math.sin(e1)
            q4 = [(ra * math.cos(a0), ay + ra * math.sin(a0), za), (ra * math.cos(a1), ay + ra * math.sin(a1), za), (rb * math.cos(a1), ay + rb * math.sin(a1), zb), (rb * math.cos(a0), ay + rb * math.sin(a0), zb)]
            mi_ = 0 if lo % 3 == 0 else 3; m.quad(q4, mi_, white); m.quad(q4[::-1], mi_, white)
    m.prism(_octo(0, ay, 1.6, 12), P["apse_h"] + 9.4, P["apse_h"] + 12, 3, top=False); m.prism(_octo(0, ay, 2.0, 12), P["apse_h"] + 12, P["apse_h"] + 12.5, 1)
    spire(m, 0, ay, P["apse_h"] + 12.5, 0.9, 5, goldc, 8)
    # ---------------- GATE CORRIDOR (south): white arches every 6 m, gold keylines
    for y in range(-int(P["gate_end"]), -int(R) + 3, 6):
        for sgn in (-1, 1): m.box(sgn * 7.2 - 0.6, y - 0.6, 0, sgn * 7.2 + 0.6, y + 0.6, 9, col=white)
        for j in range(10):
            t0, t1 = math.pi * j / 10, math.pi * (j + 1) / 10
            m.quad([(-7.2 * math.cos(t0), y - 0.6, 9 + 3 * math.sin(t0)), (-7.2 * math.cos(t1), y - 0.6, 9 + 3 * math.sin(t1)), (-7.2 * math.cos(t1), y + 0.6, 9 + 3 * math.sin(t1)), (-7.2 * math.cos(t0), y + 0.6, 9 + 3 * math.sin(t0))], 0, pearl)
        m.box(-0.15, y - 0.65, 11.6, 0.15, y + 0.65, 12.1, mat=1)
    m.quad([(-7, -P["gate_end"], 0), (7, -P["gate_end"], 0), (7, -R + 3, 0), (-7, -R + 3, 0)], 0, marble)
    mats = [mat_body(), mat_named("em_ath_gold", _s(0xffd27a), 3.0), mat_named("ath_holo", _s(0x5fe0ff), 4.0), mat_named("ath_glass", _s(0xbfe8ff), 0.6)]
    ob = m.finish(name, mats, coll); fix_vertex_colors(ob); ob["realm"], ob["label"] = "athenaeum", "The Athenaeum"
    ob["floor2_m"], ob["floor2_r0"], ob["lift_r"] = P["F2"], P["F2_r0"], P["LIFT_R"]
    chrome = _s(0xdfe5ec)
    for i_, deg in enumerate(P["LIFT_DEG"]):
        lx, ly = _pol(deg, P["LIFT_R"]); c = MB()
        c.prism(_octo(0, 0, 2.3, 24), 0, 0.35, 0, chrome, top=True, bottom=True)                      # floor disc + base ring
        c.prism(_octo(0, 0, 2.4, 24), 0.12, 0.3, 1, top=False)
        c.prism(_octo(0, 0, 2.2, 24), 0.35, 3.1, 3, top=False)                                       # glass drum
        for q in range(8): a = q * math.pi / 4; c.box(2.15 * math.cos(a) - 0.06, 2.15 * math.sin(a) - 0.06, 0.35, 2.15 * math.cos(a) + 0.06, 2.15 * math.sin(a) + 0.06, 3.1, col=chrome)
        c.prism(_octo(0, 0, 2.3, 24), 3.1, 3.35, 0, chrome)
        dome_at(c, 0, 0, 3.35, 2.25, chrome, 24, 5)                                                    # chrome dome cap
        c.prism(_octo(0, 0, 1.6, 20), 3.05, 3.1, 1, bottom=True, top=False)                           # warm ceiling ring light
        car = c.finish("athena_lift_car_%d" % i_, mats, coll); fix_vertex_colors(car); car.parent = ob; car.location = (lx, ly, 0)
        hk = bpy.data.objects.new("hook_lift_%d" % i_, None); coll.objects.link(hk); hk.parent = ob; hk.location = (lx, ly, 0)
    return ob


ATH_BUILDERS = dict(athenaeum=build_athenaeum)
