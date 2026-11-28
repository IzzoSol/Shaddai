# SHADDAI Kit 35 - SUBURB STAR CITY (2026-10-23, owner: "redesign that city so it aligns, a cool style, sacred geometry, hills and valleys, sky homes
# with connectors to the ground"; TURTLE direction via the SHADDAI MCP): a 12-point hexagram star radiating from a central plaza, terraced hills
# rising outward, arboreal stilt pods, light-filament towers, water-crescent pavilions, crystal domes, and glass lift towers + braided sky ladders
# climbing ~180 m to the floating Aurelia Sky City above. Palette: off-white #F5F3EF, gold #C9A227, orange #FF6B35 (+ garden green).
# Frame: metres, Z up, origin = plaza centre on the ground; +Y = outward (toward the rim / the sky city). Materials: 0 body, 1 gold glow,
# 2 orange glow, 3 glass, 4 water. Export: tools/k35_export_bg.py -> shaddai_suburb_star_v01.glb
import bpy, math, random

SS = dict(R=400.0, plaza=58.0, arms=12, sky_h=180.0)


def build_star_city():
    name = "shaddai_suburb_star"; coll = _coll("K35_suburb"); _clear(name); m = MB(); rng = random.Random(3535); P = SS
    white, ivory, gold, orange, stone, leaf, leaf2, glass, water, trunk = _s(0xf5f3ef), _s(0xe9e2d2), _s(0xc9a227), _s(0xff6b35), _s(0xcfc6b4), _s(0x4f9a52), _s(0x2f7a44), _s(0x9fd8ff), _s(0x1aa58a), _s(0x6b5a44)
    R, N = P["R"], P["arms"]
    # TERRACED HILLS: 7 ring terraces rising outward (valley at the plaza); radial star roads cut through every 30 deg (glowing edges)
    def road(deg, half=0.075): return abs(((deg + 15) % 30) - 15) < half * 30 / (2 * math.pi) * 6
    rings = [(P["plaza"], 90, 0.0), (90, 140, 3.0), (140, 195, 7.0), (195, 250, 12.0), (250, 300, 17.0), (300, 350, 22.0), (350, R, 28.0)]
    seg = 144
    for (r0, r1, h) in rings:
        for k in range(seg):
            d0, d1 = 360 * k / seg, 360 * (k + 1) / seg; dm = (d0 + d1) / 2
            onroad = abs(((dm + 15) % 30) - 15) < 2.2
            a0, a1 = math.radians(d0), math.radians(d1)
            q = [(r0 * math.sin(a0), r0 * math.cos(a0)), (r1 * math.sin(a0), r1 * math.cos(a0)), (r1 * math.sin(a1), r1 * math.cos(a1)), (r0 * math.sin(a1), r0 * math.cos(a1))]
            top = (h * 0.35) if onroad else h
            m.prism(q[::-1], -30, top, 0, stone if onroad else (leaf2 if k % 7 == 0 else ivory), top=True)
            if not onroad: m.quad([(q[0][0] * 0.999, q[0][1] * 0.999, top + 0.02), (q[3][0] * 0.999, q[3][1] * 0.999, top + 0.02), (q[3][0] * 0.999, q[3][1] * 0.999, top + 0.35), (q[0][0] * 0.999, q[0][1] * 0.999, top + 0.35)], 1, gold)   # gold terrace lip
    for k in range(N):                                                                                      # glowing road kerbs on every star arm
        a = math.radians(k * 30); c_, s_ = math.sin(a), math.cos(a); tx, ty = c_, -s_ * 0 + 0
        for side in (-1, 1):
            off = math.radians(2.2 * side)
            for (r0, r1, h) in rings:
                p0 = (r0 * math.sin(a + off), r0 * math.cos(a + off)); p1 = (r1 * math.sin(a + off), r1 * math.cos(a + off)); z = h * 0.35 + 0.05
                m.quad([(p0[0], p0[1], z), (p1[0], p1[1], z), (p1[0], p1[1], z + 0.3), (p0[0], p0[1], z + 0.3)], 2, orange)
    # PLAZA: hexagram inlay (two gold triangles), crystal dome, 6 water crescents
    m.prism(_octo(0, 0, P["plaza"], 72), -30, 0.0, 0, white, top=True)
    for rot in (0, 60):
        pts = [(52 * math.sin(math.radians(rot + 120 * i)), 52 * math.cos(math.radians(rot + 120 * i))) for i in range(3)]
        for i in range(3):
            p0, p1 = pts[i], pts[(i + 1) % 3]; dx, dy = p1[0] - p0[0], p1[1] - p0[1]; ln = math.hypot(dx, dy); nx, ny = -dy / ln * 0.6, dx / ln * 0.6
            m.quad([(p0[0] - nx, p0[1] - ny, 0.03), (p1[0] - nx, p1[1] - ny, 0.03), (p1[0] + nx, p1[1] + ny, 0.03), (p0[0] + nx, p0[1] + ny, 0.03)], 1, gold)
    for r in (20, 54): m.prism(_octo(0, 0, r + 0.5, 72), 0.0, 0.05, 1, top=True); m.prism(_octo(0, 0, r, 72)[::-1], 0.0, 0.05, 0, white, top=False)
    m.prism(_octo(0, 0, 18, 32), 0, 3, 0, white)                                                            # crystal dome
    for la in range(6):
        e0, e1 = (math.pi / 2) * la / 6, (math.pi / 2) * (la + 1) / 6
        for lo in range(24):
            b0, b1 = 2 * math.pi * lo / 24, 2 * math.pi * (lo + 1) / 24; ra, rb = 17 * math.cos(e0), max(0.4, 17 * math.cos(e1)); za, zb = 3 + 17 * math.sin(e0), 3 + 17 * math.sin(e1)
            q = [(ra * math.cos(b0), ra * math.sin(b0), za), (ra * math.cos(b1), ra * math.sin(b1), za), (rb * math.cos(b1), rb * math.sin(b1), zb), (rb * math.cos(b0), rb * math.sin(b0), zb)]
            mi = 0 if lo % 4 == 0 else 3; m.quad(q, mi, gold if mi == 0 else glass); m.quad(q[::-1], mi, gold if mi == 0 else glass)
    spire(m, 0, 0, 20, 1.2, 16, gold, 8)
    for k in range(6):                                                                                      # water crescents + pavilions
        a = math.radians(30 + 60 * k); cx, cy = 38 * math.sin(a), 38 * math.cos(a)
        for j in range(16):
            t0, t1 = -math.pi / 2 + math.pi * j / 16, -math.pi / 2 + math.pi * (j + 1) / 16; ang = a + math.pi
            def cp(t, r): return (cx + r * math.sin(ang + t), cy + r * math.cos(ang + t))
            q = [cp(t0, 6), cp(t1, 6), cp(t1, 10), cp(t0, 10)]
            m.quad([(x, y, 0.15) for x, y in q][::-1], 4, water)
        m.prism(_octo(cx, cy, 3.4, 10), 0, 0.6, 0, white); dome_at(m, cx, cy, 3.6, 3.4, gold, 10, 3)
        for j in range(4): aa = j * math.pi / 2; m.prism(_octo(cx + 2.9 * math.cos(aa), cy + 2.9 * math.sin(aa), 0.25, 6), 0.6, 3.6, 0, white, top=False)
    # HOMES on the terraces (one archetype per terrace band, rotated round the star)
    def pod(x, y, z, s):   # arboreal stilt pod: stilt, pod body, leaf crown
        m.prism(_octo(x, y, 0.6 * s, 8), z, z + 8 * s, 0, white, top=False)
        dome_at(m, x, y, z + 8 * s, 4 * s, white, 12, 4); m.prism(_octo(x, y, 4.05 * s, 12), z + 8 * s - 1.5 * s, z + 8 * s, 0, glass, top=False)
        m.prism(_octo(x, y, 4.2 * s, 12), z + 8 * s - 0.2, z + 8 * s + 0.1, 2, top=False)
        dome_at(m, x, y, z + 12 * s, 2.6 * s, leaf, 10, 3)
    def filament(x, y, z, h):   # light-filament tower: slim shaft + glowing rings + orange tip
        m.prism(_octo(x, y, 1.6, 10), z, z + h, 0, white, top=False)
        for zz in range(int(z + 8), int(z + h), 9): m.prism(_octo(x, y, 2.4, 12), zz, zz + 0.5, 1, top=False)
        m.prism(_octo(x, y, 0.8, 8), z + h, z + h + 6, 2, bottom=True)
    def terrace_home(x, y, z, a, sc=2.0):   # stepped terrace home with garden roofs facing the plaza
        c_, s_ = math.cos(a), math.sin(a)
        for k in range(3):
            w, d, hh = (12 - k * 3) * sc, (9 - k * 2) * sc, 3.2 * sc
            pts = [(-w / 2, -d / 2), (w / 2, -d / 2), (w / 2, d / 2), (-w / 2, d / 2)]
            P2 = [(x + px * c_ - py * s_, y + px * s_ + py * c_) for px, py in pts]
            m.prism(P2[::-1], z + k * hh, z + (k + 1) * hh, 0, white if k % 2 == 0 else ivory, top=True)
            m.prism([(x + px * 0.96 * c_ - py * 0.96 * s_, y + px * 0.96 * s_ + py * 0.96 * c_) for px, py in pts][::-1], z + (k + 1) * hh, z + (k + 1) * hh + 0.25, 0, leaf, top=True)
            m.quad([(P2[0][0], P2[0][1], z + k * hh + 1.2), (P2[1][0], P2[1][1], z + k * hh + 1.2), (P2[1][0], P2[1][1], z + k * hh + 2.4), (P2[0][0], P2[0][1], z + k * hh + 2.4)], 3, glass)
    def crystal(x, y, z, r):    # communal crystal dome
        m.prism(_octo(x, y, r, 16), z, z + 1.5, 0, white); dome_at(m, x, y, z + 1.5, r * 0.96, glass, 16, 4); spire(m, x, y, z + 1.5 + r, 0.5, 4, gold, 6)
    # GARDEN CITY (owner 2026-10-23: "it can be gardens more and each is a different garden with some buildings"): each of the 12 star
    # wedges is a themed garden on every terrace (zen, orchard, flowers, water, hedge rings, crystal), with ONE building per wedge on
    # alternate terraces (~36 buildings, ~half domed).
    blooms = [_s(0xff6b35), _s(0xffc94a), _s(0xe85aa8), _s(0x9a6bff), _s(0xf5f3ef)]
    def wedge_pt(k, rm, frac): a = math.radians(k * 30 + frac); return rm * math.sin(a), rm * math.cos(a), a
    def zen(k, r0, r1, h):
        rm = (r0 + r1) / 2
        for f in (-9, 0, 9):
            x, y, a = wedge_pt(k, rm, f)
            for rr in (3.0, 5.0, 7.0): m.prism(_octo(x, y, rr + 0.25, 24), h + 0.02, h + 0.06, 0, white, top=True); m.prism(_octo(x, y, rr, 24)[::-1], h + 0.02, h + 0.06, 0, stone, top=False)
            m.prism(_octo(x, y, 1.6, 7), h, h + 1.4 + rng.random(), 0, _s(0x7a746a))
    def orchard(k, r0, r1, h):
        for rr in (r0 + 10, (r0 + r1) / 2, r1 - 10):
            for f in (-10, -4, 4, 10):
                x, y, a = wedge_pt(k, rr, f + rng.uniform(-1, 1)); m.prism(_octo(x, y, 0.5, 6), h, h + 4.5, 0, trunk, top=False)
                dome_at(m, x, y, h + 4, 3.0, leaf if rng.random() < 0.7 else _s(0xffb0c8), 8, 3)
    def flowers(k, r0, r1, h):
        for j, f in enumerate(range(-11, 12, 3)):
            a0, a1 = math.radians(k * 30 + f), math.radians(k * 30 + f + 2.2); c = blooms[(j + k) % len(blooms)]
            q = [(r0 + 6) * math.sin(a0), (r0 + 6) * math.cos(a0)], [(r1 - 6) * math.sin(a0), (r1 - 6) * math.cos(a0)], [(r1 - 6) * math.sin(a1), (r1 - 6) * math.cos(a1)], [(r0 + 6) * math.sin(a1), (r0 + 6) * math.cos(a1)]
            m.prism([tuple(v) for v in q][::-1], h, h + 0.6, 0, c, top=True)
    def watergarden(k, r0, r1, h):
        rm = (r0 + r1) / 2
        for f in (-7, 7):
            x, y, a = wedge_pt(k, rm, f); m.prism(_octo(x, y, 9, 20), h, h + 0.5, 0, white, top=False); m.prism(_octo(x, y, 8.4, 20), h + 0.3, h + 0.35, 4, top=True)
            for j in range(5): aa = j * 2 * math.pi / 5; m.prism(_octo(x + 5 * math.cos(aa), y + 5 * math.sin(aa), 1.0, 10), h + 0.35, h + 0.45, 0, leaf, top=True)   # lily pads
    def hedges(k, r0, r1, h):
        rm = (r0 + r1) / 2; x, y, a = wedge_pt(k, rm, 0)
        for rr in (6, 11, 16):
            for j in range(20):
                if j % 5 == (rr // 5) % 5: continue                                                           # openings make it a little maze
                b0, b1 = 2 * math.pi * j / 20, 2 * math.pi * (j + 1) / 20
                q = [(x + rr * math.cos(b0), y + rr * math.sin(b0)), (x + (rr + 1.2) * math.cos(b0), y + (rr + 1.2) * math.sin(b0)), (x + (rr + 1.2) * math.cos(b1), y + (rr + 1.2) * math.sin(b1)), (x + rr * math.cos(b1), y + rr * math.sin(b1))]
                m.prism(q[::-1], h, h + 1.8, 0, leaf2, top=True)
    def crystals(k, r0, r1, h):
        for j in range(9):
            x, y, a = wedge_pt(k, rng.uniform(r0 + 8, r1 - 8), rng.uniform(-11, 11)); hh = rng.uniform(3, 9); rr = rng.uniform(0.8, 1.8)
            A = _octo(x, y, rr, 6)
            for i in range(6): m.quad([(A[i][0], A[i][1], h), (A[(i + 1) % 6][0], A[(i + 1) % 6][1], h), (x, y, h + hh)], 3 if j % 3 else 2, glass)
    GARDENS = [zen, orchard, flowers, watergarden, hedges, crystals]
    for ri, (r0, r1, h) in enumerate(rings[1:]):
        for k in range(N):
            GARDENS[(k + ri) % len(GARDENS)](k, r0, r1, h)
            if ri % 2 == 0:                                                                                     # one building per wedge on alternate terraces
                rm = (r0 + r1) / 2; x, y, a = wedge_pt(k, rm, 12.5 if k % 2 else -12.5); t = (k + ri) % 4
                if t == 0: crystal(x, y, h, 11 + rng.random() * 4)
                elif t == 1: pod(x, y, h, 2.2)
                elif t == 2: terrace_home(x, y, h, -a, 2.0)
                else: filament(x, y, h, 40 + rng.random() * 30)
    for k in range(N):                                                                                     # tall filament towers at the star tips
        a = math.radians(k * 30); filament((R - 14) * math.sin(a), (R - 14) * math.cos(a), 28, 70 + 25 * (k % 3))
    # CONNECTORS TO THE SKY CITY (+Y side): 3 glass lift towers with gold rings + 2 braided sky ladders
    H = P["sky_h"]
    for k, (x, y) in enumerate(((-90, R - 30), (0, R - 10), (90, R - 30))):
        m.prism(_octo(x, y, 6.5, 16), 28, H, 3, top=False)
        for zz in range(40, int(H), 18): m.prism(_octo(x, y, 7.2, 16), zz, zz + 0.8, 1, top=False)
        m.prism(_octo(x, y, 9, 16), H, H + 2, 0, gold); m.prism(_octo(x, y, 9, 16), 28, 30, 0, gold)
        for j in range(4): aa = math.pi / 4 + j * math.pi / 2; m.prism(_octo(x + 7.4 * math.cos(aa), y + 7.4 * math.sin(aa), 0.4, 6), 28, H, 0, white, top=False)
    for k, x0 in enumerate((-45, 45)):                                                                   # braided ladders (two helices)
        cx, cy = x0, R - 20; prev = [None, None]
        for i in range(90):
            t = i / 89; z = 28 + (H - 28) * t
            for st in range(2):
                ang = t * math.pi * 8 + st * math.pi; p = (cx + 4 * math.cos(ang), cy + 4 * math.sin(ang), z)
                if prev[st]: a_, b_ = prev[st], p; m.box(min(a_[0], b_[0]) - 0.35, min(a_[1], b_[1]) - 0.35, min(a_[2], b_[2]) - 0.35, max(a_[0], b_[0]) + 0.35, max(a_[1], b_[1]) + 0.35, max(a_[2], b_[2]) + 0.35, mat=2 if st else 1)
                prev[st] = p
            if i % 6 == 0: m.box(cx - 4, cy - 0.2, z - 0.1, cx + 4, cy + 0.2, z + 0.1, col=white)
    mats = [mat_body(), mat_named("em_star_gold", _s(0xffd27a), 3.5), mat_named("em_star_orange", _s(0xff6b35), 4.0), mat_named("star_glass", _s(0x9fd8ff), 0.6), mat_named("edge_water", _s(0x22e0b0), 1.5)]
    ob = m.finish(name, mats, coll); fix_vertex_colors(ob); ob["realm"], ob["label"], ob["radius_m"] = "suburb", "Suburb Star City", R
    for k, (x, y) in enumerate(((-90, R - 30), (0, R - 10), (90, R - 30))):
        hk = bpy.data.objects.new("hook_skylift_%d" % k, None); coll.objects.link(hk); hk.parent = ob; hk.location = (x, y, 30); hk["top_m"] = H
    return ob


STAR_BUILDERS = dict(star=build_star_city)
