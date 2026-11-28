# SHADDAI Kit 31 - EDGE REALMS (2026-10-23, owner: "the edge of the realms is blocked off but we can make it visually stunning and a
# sky realm later on ... edge realms (not on map) not accessible ... after you get really close you can only go by foot and have
# certain cosmetics that aren't out yet"). Four vistas floating on the cloud sea beyond the island rim (rim_m 4800), one per owner
# reference plate, plus one cloud-sea ring around the whole island:
#   harbor - CLOUD HARBOR: white palace ring with domes + spires around an inner sea of sailboats (ref 55617508)
#   arch   - ASCENSION ARCH: promenade over the clouds lined with rotunda towers under a colossal ribbed arch (ref 730b0ace)
#   veil   - SCRIPTURE VEIL: stepped dais on a floating rock under rising ribbons of light-script (ref 9c607f32)
#   rise   - RINGWORLD RISE: harbor town whose city band curves up into the sky (ref 13fe1a08)
#   cloudsea - lumpy cloud ring 4.85-8.6 km at -160 m (the drop beyond the rim was only a sky gradient)
# Contract: metres, Z up, origin = causeway head ON the rim (ground level), the realm extends along +Y (= outward; three -z).
# Every realm: a 14 m causeway with lamps + pylons into the clouds, and a SEALED GATE (veil quad, material "edge_veil") with
# hook_gate {cosmetic} - world-edge-realms.js keeps the rim closed until the player is on foot AND owns that cosmetic.
# Materials: 0 body (vertex colour), 1 glow (em_edge_<id>), 2 edge_veil (runtime shimmer), script ribbons = child "edge_script"
# (UVs; runtime glyph texture). Run after k1_tower.py, k8_realm_stations.py, k28_realm_landmarks.py (MB, _s, _octo, mat_body,
# mat_emit, fix_vertex_colors, _coll, _clear). Export headless: tools/k31_export_bg.py. Fixes are param changes.
import bpy, bmesh, math, random
from mathutils import noise, Vector

EDGE = {
    "harbor": dict(label="Cloud Harbor", cosmetic="skyward-pilgrim-veil", glow=0x9fe4ff, causeway=420),
    "arch":   dict(label="Ascension Arch", cosmetic="skyward-pilgrim-veil", glow=0xbfeaff, causeway=300),
    "veil":   dict(label="Scripture Veil", cosmetic="skyward-pilgrim-veil", glow=0xffb347, causeway=360),
    "rise":   dict(label="Ringworld Rise", cosmetic="skyward-pilgrim-veil", glow=0xff5a3c, causeway=400),
    "skycity": dict(label="Aurelia Sky City", cosmetic="skyward-pilgrim-veil", glow=0x5fffd0, causeway=380),
}
CW = 14.0   # causeway width (m)


def mat_named(name, rgb, strength):
    m = bpy.data.materials.get(name)
    if m: return m
    m = mat_emit(name, rgb, strength); m.name = name; return m


# ---------------------------------------------------------------- shared shapes
def dome_at(m, x, y, z, r, col, n=14, rings=4):
    for k in range(rings):
        z0, z1 = z + r * math.sin(k * math.pi / (2 * rings)), z + r * math.sin((k + 1) * math.pi / (2 * rings))
        ra, rb = r * math.cos(k * math.pi / (2 * rings)), max(0.2, r * math.cos((k + 1) * math.pi / (2 * rings)))
        A, B = _octo(x, y, ra, n), _octo(x, y, rb, n)
        for i in range(n):
            j = (i + 1) % n
            m.quad([(A[i][0], A[i][1], z0), (A[j][0], A[j][1], z0), (B[j][0], B[j][1], z1), (B[i][0], B[i][1], z1)], 0, col)


def spire(m, x, y, z, r, h, col, n=8):
    """Tapered needle with a glow tip."""
    A = _octo(x, y, r, n)
    for i in range(n):
        j = (i + 1) % n; m.quad([(A[i][0], A[i][1], z), (A[j][0], A[j][1], z), (x, y, z + h)], 0, col)
    m.prism(_octo(x, y, r * 0.25, 6), z + h * 0.92, z + h * 1.02, 1, bottom=True)


def lump(m, x, y, z, rx, ry, rz, col_top, col_bot, lat=5, lon=9):
    """Cloud puff: upper hemisphere + a squashed belly (reads as cumulus from above and from the side)."""
    rings = []
    for a in range(lat + 1):
        t = -0.35 * math.pi / 2 + (math.pi / 2 + 0.35 * math.pi / 2) * a / lat           # -32 deg .. +90 deg
        rr, zz = math.cos(t), math.sin(t) * (rz if t > 0 else rz * 0.45)
        rings.append([(x + rx * rr * math.cos(2 * math.pi * k / lon), y + ry * rr * math.sin(2 * math.pi * k / lon), z + zz) for k in range(lon)])
    for a in range(lat):
        col = col_bot if a < 2 else col_top
        for k in range(lon):
            j = (k + 1) % lon; A, B = rings[a], rings[a + 1]
            f = m.quad([A[k], A[j], B[k]], 0, col) if a == lat - 1 else m.quad([A[k], A[j], B[j], B[k]], 0, col)
            f.smooth = True                                                                     # soft puffs, not facets
    m.quad(list(reversed(rings[0])), 0, col_bot)


def cloud_collar(m, rng, cx, cy, R, z, n, top, bot, spread=(0.85, 1.25), size=(14, 42)):
    for _ in range(n):
        a = rng.uniform(0, 2 * math.pi); rr = R * rng.uniform(*spread); s = rng.uniform(*size)
        lump(m, cx + rr * math.cos(a), cy + rr * math.sin(a), z + rng.uniform(-18, 6), s, s * rng.uniform(0.7, 1.1), s * rng.uniform(0.45, 0.7), top, bot)


def float_island(m, cx, cy, R, z, depth, top, side, under, n=24):
    """Floating rock: flat top disc (thickness 4 m) + a tapering underside that ends in a point."""
    m.prism(_octo(cx, cy, R, n), z - 4, z, 0, top, top=True)
    rings = [(R, z - 4), (R * 0.86, z - depth * 0.25), (R * 0.6, z - depth * 0.55), (R * 0.28, z - depth * 0.85)]
    for k in range(len(rings) - 1):
        A, B = _octo(cx, cy, rings[k][0], n), _octo(cx, cy, rings[k + 1][0], n)
        col = side if k == 0 else under
        for i in range(n):
            j = (i + 1) % n
            m.quad([(B[i][0], B[i][1], rings[k + 1][1]), (B[j][0], B[j][1], rings[k + 1][1]), (A[j][0], A[j][1], rings[k][1]), (A[i][0], A[i][1], rings[k][1])], 0, col)
    A = _octo(cx, cy, rings[-1][0], n)
    for i in range(n):
        j = (i + 1) % n; m.quad([(cx, cy, z - depth), (A[j][0], A[j][1], rings[-1][1]), (A[i][0], A[i][1], rings[-1][1])], 0, under)


def causeway(m, L, deck, rail, pylon, z=0.0):
    """The foot bridge from the rim: deck, parapets, lamp posts every 30 m, pylons into the clouds every 120 m."""
    w = CW / 2
    m.box(-w, 0, z - 1.6, w, L, z, col=deck)
    for sx in (-1, 1):
        m.box(sx * w - (0.6 if sx > 0 else 0), 0, z, sx * w + (0 if sx > 0 else 0.6), L, z + 1.1, col=rail)
        m.box(sx * (w - 0.3) - 0.08, 0, z + 1.1, sx * (w - 0.3) + 0.08, L, z + 1.2, mat=1)          # glow rail
        for y in range(15, int(L), 30):
            m.box(sx * (w - 0.3) - 0.2, y - 0.2, z + 1.1, sx * (w - 0.3) + 0.2, y + 0.2, z + 6.5, col=rail)
            m.box(sx * (w - 0.3) - 0.45, y - 0.45, z + 6.5, sx * (w - 0.3) + 0.45, y + 0.45, z + 7.1, mat=1)
    for y in range(60, int(L), 120):
        m.prism(_octo(0, y, 4.0, 10), z - 190, z - 1.6, 0, pylon, top=False)
        m.prism(_octo(0, y, 5.2, 10), z - 6, z - 1.6, 0, rail, top=False)


def sealed_gate(m, y, frame, z=0.0, h=30.0):
    """Two pylons + lintel + a glowing veil filling the opening (material slot 2, both faces)."""
    w = CW / 2 + 1.0
    for sx in (-1, 1):
        m.prism(_octo(sx * (w + 3.2), y, 3.2, 10), z - 1.6, z + h + 6, 0, frame)
        m.prism(_octo(sx * (w + 3.2), y, 3.6, 10), z + h + 6, z + h + 7.2, 1, bottom=True)
        for zz in range(6, int(h), 8): m.prism(_octo(sx * (w + 3.2), y, 3.35, 10), z + zz, z + zz + 0.5, 1, top=False)
    m.box(-w - 6.4, y - 2.2, z + h, w + 6.4, y + 2.2, z + h + 4.2, col=frame)
    m.box(-w - 6.4, y - 2.3, z + h + 1.6, w + 6.4, y + 2.3, z + h + 2.2, mat=1)
    m.quad([(-w, y, z), (w, y, z), (w, y, z + h), (-w, y, z + h)], 2, frame)
    m.quad([(w, y + 0.05, z), (-w, y + 0.05, z), (-w, y + 0.05, z + h), (w, y + 0.05, z + h)], 2, frame)


def _start(eid):
    name = "shaddai_edge_%s" % eid; coll = _coll("K31_edge_realms"); _clear(name)
    return name, coll, MB(), random.Random(31 + sum(map(ord, eid)))


def _finish(m, name, coll, eid, gate_y, extra=None):
    E = EDGE[eid]
    mats = [mat_body(), mat_named("em_edge_" + eid, _s(E["glow"]), 4.0), mat_named("edge_veil", _s(E["glow"]), 2.0)]
    ob = m.finish(name, mats, coll); fix_vertex_colors(ob)
    ob["edge_id"], ob["label"], ob["causeway_len"], ob["causeway_w"], ob["cosmetic"] = eid, E["label"], float(E["causeway"]), CW, E["cosmetic"]
    hk = bpy.data.objects.new("hook_gate", None); coll.objects.link(hk); hk.parent = ob; hk.location = (0, gate_y, 0)
    hk["cosmetic"], hk["foot_only"] = E["cosmetic"], 1
    for k, v in (extra or {}).items(): ob[k] = v
    return ob


# ---------------------------------------------------------------- CLOUD HARBOR
def build_edge_harbor():
    eid = "harbor"; name, coll, m, rng = _start(eid); L = EDGE[eid]["causeway"]
    white, ivory, shade, sea, deep = _s(0xf4f6fa), _s(0xe6e2d8), _s(0xaab4c6), _s(0x1d4f9c), _s(0x0f2c66)
    rock, under, cl_t, cl_b = _s(0xdfe4ec), _s(0x6d7a92), _s(0xffffff), _s(0xb9c6dc)
    causeway(m, L, ivory, white, shade); sealed_gate(m, 34, white)
    cy, R, Rin = L + 300, 300.0, 190.0
    float_island(m, 0, cy, R, 0, 240, rock, shade, under)
    m.prism(_octo(0, cy, Rin, 32), -0.6, 0.35, 0, sea)                                       # inner sea (sits in the ring)
    m.prism(_octo(0, cy, Rin * 0.55, 24), 0.35, 0.4, 0, deep, top=True)
    for k in range(20):                                                                     # palace ring, gap at the causeway
        a0, a1 = 2 * math.pi * k / 20 + 0.03, 2 * math.pi * (k + 1) / 20 - 0.03
        if abs(math.atan2(math.sin((a0 + a1) / 2 + math.pi / 2), math.cos((a0 + a1) / 2 + math.pi / 2))) < 0.2: continue
        h = 26 + 22 * rng.random(); r0, r1 = Rin + 6, R - 14
        P = [(r0 * math.cos(a0), cy + r0 * math.sin(a0)), (r1 * math.cos(a0), cy + r1 * math.sin(a0)), (r1 * math.cos(a1), cy + r1 * math.sin(a1)), (r0 * math.cos(a1), cy + r0 * math.sin(a1))]
        m.prism(list(reversed(P)), 0, h, 0, white if k % 2 else ivory, ao="bot")
        ri, ro = r0 + 7, r1 - 7                                                                 # setback upper tier + cornices
        Q = [(ri * math.cos(a0 + 0.012), cy + ri * math.sin(a0 + 0.012)), (ro * math.cos(a0 + 0.012), cy + ro * math.sin(a0 + 0.012)), (ro * math.cos(a1 - 0.012), cy + ro * math.sin(a1 - 0.012)), (ri * math.cos(a1 - 0.012), cy + ri * math.sin(a1 - 0.012))]
        m.prism(list(reversed(Q)), h, h + 9 + 6 * rng.random(), 0, ivory if k % 2 else white)
        Pc = [((r0 - 1.2) * math.cos(a0), cy + (r0 - 1.2) * math.sin(a0)), ((r1 + 1.2) * math.cos(a0), cy + (r1 + 1.2) * math.sin(a0)), ((r1 + 1.2) * math.cos(a1), cy + (r1 + 1.2) * math.sin(a1)), ((r0 - 1.2) * math.cos(a1), cy + (r0 - 1.2) * math.sin(a1))]
        m.prism(list(reversed(Pc)), h - 1.4, h, 0, shade); m.prism(list(reversed(Pc)), 4.5, 5.6, 0, shade)
        for c in range(7):                                                                      # colonnade on the sea face
            a = a0 + (a1 - a0) * (c + 0.5) / 7; x, y = (r0 - 2.2) * math.cos(a), cy + (r0 - 2.2) * math.sin(a)
            m.prism(_octo(x, y, 0.9, 8), 0, 4.5, 0, white, top=False)
        for zz in range(6, int(h) - 2, 7):                                                      # window bands on the sea face
            p0, p1 = (r0 - 0.2) * math.cos(a0), (r0 - 0.2) * math.sin(a0); q0, q1 = (r0 - 0.2) * math.cos(a1), (r0 - 0.2) * math.sin(a1)
            m.quad([(p0, cy + p1, zz), (q0, cy + q1, zz), (q0, cy + q1, zz + 1.2), (p0, cy + p1, zz + 1.2)], 1, white)
        am = (a0 + a1) / 2; xm, ym = (r0 + r1) / 2 * math.cos(am), cy + (r0 + r1) / 2 * math.sin(am)
        if k % 3 == 0:
            m.prism(_octo(xm, ym, 22, 16), h, h + 8, 0, shade); dome_at(m, xm, ym, h + 8, 21, white, 16, 5)
            spire(m, xm, ym, h + 29, 3.5, 70 + 40 * rng.random(), white)
        elif k % 3 == 1:
            spire(m, xm, ym, h, 2.4, 30 + 20 * rng.random(), ivory)
    for k in range(48):                                                                     # sailboats
        a, rr = rng.uniform(0, 2 * math.pi), rng.uniform(25, Rin - 18); x, y = rr * math.cos(a), cy + rr * math.sin(a); ang = rng.uniform(0, math.pi)
        dx, dy = math.cos(ang), math.sin(ang); L2, W2 = 7 + 5 * rng.random(), 1.6
        m.prism([(x - dx * L2, y - dy * L2), (x + dy * W2, y - dx * W2), (x + dx * L2 * 1.2, y + dy * L2 * 1.2), (x - dy * W2, y + dx * W2)][::-1], 0.3, 1.6, 0, white)
        m.quad([(x - dx * L2 * 0.6, y - dy * L2 * 0.6, 1.6), (x + dx * L2 * 0.7, y + dy * L2 * 0.7, 1.6), (x, y, 1.6 + L2 * 1.6)], 0, white)
        m.quad([(x + dx * L2 * 0.7, y + dy * L2 * 0.7, 1.6), (x - dx * L2 * 0.6, y - dy * L2 * 0.6, 1.6), (x, y, 1.6 + L2 * 1.6)], 0, white)
    m.box(-9, L, -1.6, 9, cy - Rin + 30, 0.4, col=ivory)                                     # quay pier through the gap
    m.box(-0.3, L, 0.4, 0.3, cy - Rin + 30, 0.55, mat=1)
    cloud_collar(m, rng, 0, cy, R, -6, 150, cl_t, cl_b, size=(18, 50))
    spire(m, 0, cy + R + 160, -120, 6, 520, white)                                             # far beacon needle (ref: the sky tether)
    return _finish(m, name, coll, eid, 34)


# ---------------------------------------------------------------- ASCENSION ARCH
def build_edge_arch():
    eid = "arch"; name, coll, m, rng = _start(eid); L = EDGE[eid]["causeway"]
    white, pale, steel, glassb, rock, under = _s(0xeef3f8), _s(0xd5e2ee), _s(0x9fb2c6), _s(0x6f8fb0), _s(0xdde6f0), _s(0x5d6f86)
    cl_t, cl_b = _s(0xffffff), _s(0xbccbe0)
    causeway(m, L, pale, white, steel); sealed_gate(m, 34, white)
    y0, y1, W = L, L + 700, 46.0
    m.box(-W / 2, y0, -6, W / 2, y1, 0, col=pale)                                             # promenade
    m.box(-W / 2 - 1, y0, -40, W / 2 + 1, y1, -6, col=steel, top=False)
    for sx in (-1, 1): m.box(sx * W / 2 - 0.5, y0, 0, sx * W / 2 + 0.5, y1, 1.1, col=white); m.box(sx * W / 2 - 0.12, y0, 1.1, sx * W / 2 + 0.12, y1, 1.25, mat=1)
    for i, y in enumerate(range(int(y0) + 40, int(y1) - 20, 70)):                             # rotunda towers both sides
        for sx in (-1, 1):
            x, h = sx * (W / 2 + 24), 30 + 18 * ((i * 7 + (sx > 0) * 3) % 4)
            m.prism(_octo(x, y, 21, 18), -60, 0, 0, steel, top=False)
            for k, (r0, z0, z1) in enumerate(((19, 0, h * 0.45), (16, h * 0.45, h * 0.8), (13, h * 0.8, h))):
                m.prism(_octo(x, y, r0, 18), z0, z1, 0, white if k != 1 else glassb, ao="bot")
                m.prism(_octo(x, y, r0 + 0.4, 18), z1 - 0.8, z1, 1, top=False)
            dome_at(m, x, y, h, 13, white, 18, 5); spire(m, x, y, h + 13, 1.2, 12, white, 6)
    for sx in (-1, 1):                                                                        # receding lower terraces of domes
        for j in range(2):
            for i in range(12):
                x, y, r = sx * (W / 2 + 70 + j * 46), y0 + 60 + i * 52 + j * 20, 14 - j * 2
                m.prism(_octo(x, y, r, 14), -30 - j * 14, -12 - j * 14, 0, white); dome_at(m, x, y, -12 - j * 14, r, pale, 14, 4)
    Ra, th, yA, zc = 300.0, 46.0, L + 520, -60.0                                             # the colossal arch (ribbed, coffered)
    seg = 36
    for k in range(seg):
        a0, a1 = math.pi * k / seg, math.pi * (k + 1) / seg
        for r_in, r_out, d0, d1, col, mi in ((Ra, Ra + th, yA - 40, yA + 40, white, 0), (Ra + th, Ra + th + 3, yA - 30, yA + 30, steel, 0)):
            p = lambda r, a: (r * math.cos(a), zc + r * math.sin(a))
            A0, A1, B0, B1 = p(r_in, a0), p(r_in, a1), p(r_out, a0), p(r_out, a1)
            m.quad([(A0[0], d0, A0[1]), (A1[0], d0, A1[1]), (B1[0], d0, B1[1]), (B0[0], d0, B0[1])][::-1], mi, col)   # front face
            m.quad([(A0[0], d1, A0[1]), (A1[0], d1, A1[1]), (B1[0], d1, B1[1]), (B0[0], d1, B0[1])], mi, col)         # back face
            m.quad([(A0[0], d0, A0[1]), (A1[0], d0, A1[1]), (A1[0], d1, A1[1]), (A0[0], d1, A0[1])], mi, pale)         # intrados
            m.quad([(B0[0], d0, B0[1]), (B0[0], d1, B0[1]), (B1[0], d1, B1[1]), (B1[0], d0, B1[1])], mi, col)          # extrados
        if k % 2 == 0:                                                                        # coffer glow line on the intrados
            am = (a0 + a1) / 2; x, z = (Ra - 0.3) * math.cos(am), zc + (Ra - 0.3) * math.sin(am)
            m.box(x - 1.2, yA - 38, z - 1.2, x + 1.2, yA + 38, z + 1.2, mat=1)
    for sx in (-1, 1): cloud_collar(m, rng, sx * (Ra + th / 2), yA, 70, zc, 40, cl_t, cl_b, spread=(0.3, 1.4), size=(20, 46))
    for sx in (-1, 1): cloud_collar(m, rng, sx * 130, (y0 + y1) / 2, 330, -26, 70, cl_t, cl_b, spread=(0.2, 1.0), size=(22, 55))
    return _finish(m, name, coll, eid, 34)


# ---------------------------------------------------------------- SCRIPTURE VEIL (ribbons = child mesh with UVs)
def _ribbons(coll, cx, cy, z0, rng, parent):
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    specs = [(-1, 95, 520, 0.55), (0.2, 120, 580, -0.35), (1.1, 85, 480, 0.4), (-0.4, 60, 420, -0.6), (0.7, 45, 360, 0.7)]
    for (side, w, h, twist) in specs:
        n, prev, acc = 44, None, 0.0
        for i in range(n + 1):
            t = i / n
            x = cx + side * 130 * (1 - t) + math.sin(t * 2.6 + side) * 160 * t
            y = cy + 120 + 90 * t + math.cos(t * 3.1 + side) * 30
            z = z0 + h * (t ** 1.15)
            a = twist * t * math.pi + side * 0.4; hw = w / 2 * (1 - 0.35 * t)
            L_ = Vector((x - hw * math.cos(a), y + hw * math.sin(a) * 0.4, z)); R_ = Vector((x + hw * math.cos(a), y - hw * math.sin(a) * 0.4, z))
            if prev is not None:
                acc += (L_ - prev[0]).length / w
                for flip in (False, True):
                    vs = [prev[0], prev[1], R_, L_]; uvs = [(0, prev[2]), (1, prev[2]), (1, acc), (0, acc)]
                    if flip: vs, uvs = vs[::-1], uvs[::-1]
                    f = bm.faces.new([bm.verts.new(v) for v in vs])
                    for l, u in zip(f.loops, uvs): l[uv].uv = u
            prev = (L_, R_, acc)
    me = bpy.data.meshes.new("edge_script_mesh"); bm.to_mesh(me); bm.free()
    me.materials.append(mat_named("edge_script", _s(0xffb347), 3.0))
    ob = bpy.data.objects.new("edge_script", me); coll.objects.link(ob); ob.parent = parent
    return ob


def build_edge_veil():
    eid = "veil"; name, coll, m, rng = _start(eid); L = EDGE[eid]["causeway"]
    sand, gold, dark, rock, under, cl_t, cl_b = _s(0x6b4a2c), _s(0xc89a52), _s(0x2a1a14), _s(0x7a5434), _s(0x2e1d18), _s(0xf2d9c2), _s(0x8a5a6a)
    causeway(m, L, sand, gold, dark); sealed_gate(m, 34, gold)
    cy, R = L + 190, 190.0
    float_island(m, 0, cy, R, 0, 260, rock, dark, under)
    for k in range(9):                                                                      # stepped dais (ref: layered terraces)
        r, z0 = 150 - k * 14, k * 2.6
        m.prism(_octo(0, cy, r, 40), z0, z0 + 2.6, 0, sand if k % 2 else rock, ao="bot")
        m.prism(_octo(0, cy, r + 0.25, 40), z0 + 2.3, z0 + 2.6, 1, top=False)
    m.box(-7, L, -1.6, 7, cy - 150, 0.1, col=sand)
    zt = 9 * 2.6
    m.prism(_octo(0, cy, 6, 8), zt, zt + 7, 0, dark); m.prism(_octo(0, cy, 2.6, 8), zt + 7, zt + 12, 1, bottom=True)   # glowing lectern stone
    for k in range(10):                                                                     # thin light threads swirling round the dais
        a0 = rng.uniform(0, 2 * math.pi); r = rng.uniform(150, 210); prev = None
        for i in range(25):
            a = a0 + i * 0.09; p = (r * math.cos(a), cy + r * math.sin(a), 4 + 20 * math.sin(i * 0.3 + k))
            if prev: m.quad([prev, p, (p[0], p[1], p[2] + 0.5), (prev[0], prev[1], prev[2] + 0.5)], 1, gold)
            prev = p
    cloud_collar(m, rng, 0, cy, R, -10, 120, cl_t, cl_b, size=(16, 44))
    ob = _finish(m, name, coll, eid, 34); _ribbons(coll, 0, cy, zt, rng, ob)
    return ob


# ---------------------------------------------------------------- RINGWORLD RISE
def build_edge_rise():
    eid = "rise"; name, coll, m, rng = _start(eid); L = EDGE[eid]["causeway"]
    white, warm, blue, glass, dark, rock, under = _s(0xf6f1e6), _s(0xe9d6b4), _s(0x2f6fd8), _s(0x1f4fb0), _s(0x1c2433), _s(0xe4dccd), _s(0x5a6478)
    sea, cl_t, cl_b = _s(0x16408e), _s(0xffffff), _s(0xb7c4da)
    causeway(m, L, warm, white, dark); sealed_gate(m, 34, white)
    cy, R = L + 230, 230.0
    float_island(m, 0, cy, R, 0, 220, rock, white, under)
    m.prism(_octo(40, cy + 40, 120, 24), -0.5, 0.3, 0, sea)                                      # the bay
    for k in range(70):                                                                       # white harbor town, blue domes
        a, rr = rng.uniform(0, 2 * math.pi), rng.uniform(20, R - 18); x, y = rr * math.cos(a), cy + rr * math.sin(a)
        if math.hypot(x - 40, y - cy - 40) < 128 or (abs(x) < 10 and y < cy - R * 0.4): continue
        w, d, h = rng.uniform(9, 22), rng.uniform(9, 20), rng.uniform(6, 22)
        m.box(x - w / 2, y - d / 2, 0, x + w / 2, y + d / 2, h, col=white if k % 3 else warm, ao="bot")
        m.box(x - w / 2 - 0.05, y - d / 2 - 0.05, h * 0.55, x + w / 2 + 0.05, y + d / 2 + 0.05, h * 0.55 + 0.7, mat=1)
        if k % 4 == 0: dome_at(m, x, y, h, min(w, d) * 0.38, blue, 12, 4)
    m.box(-7, L, -1.6, 7, cy - R + 20, 0.2, col=warm)
    # THE RING (owner refs 13fe1a08 + Dogan Ural ring-city): a colossal arched band standing over the cloud sea, plane XZ across
    # the approach, so the causeway walks toward it and the city sees it as a ring on the horizon. Dark hull, city decks on both
    # faces, sparse ember window lights (glow slot). P(t, s, lift): angle t (0..pi, feet in the clouds), s across the band (y).
    Rr, ycR, zcR, hw, th, nt = 700.0, L + 2 * R + 120, -170.0, 120.0, 46.0, 96
    RW = 16.0                                                                                   # ring road half-width
    hull, deck2, lit = _s(0x161b24), _s(0x2a3240), _s(0x3a4252)
    def P(t, s, lift=0.0):
        rr = Rr - lift; return Vector((rr * math.cos(t), ycR + s, zcR + rr * math.sin(t)))
    T0, T1 = -0.06, math.pi + 0.06
    for i in range(nt):
        t0, t1 = T0 + (T1 - T0) * i / nt, T0 + (T1 - T0) * (i + 1) / nt
        m.quad([P(t0, -hw), P(t1, -hw), P(t1, hw), P(t0, hw)], 0, deck2)                         # intrados (faces the ring centre)
        m.quad([P(t0, hw, -th), P(t1, hw, -th), P(t1, -hw, -th), P(t0, -hw, -th)], 0, hull)      # extrados
        m.quad([P(t0, -hw, -th), P(t1, -hw, -th), P(t1, -hw), P(t0, -hw)], 0, hull)              # front face (towards the rim)
        m.quad([P(t0, hw), P(t1, hw), P(t1, hw, -th), P(t0, hw, -th)], 0, hull)                  # back face
        if i % 3 == 0:                                                                          # light bands on the front face
            for f_ in (0.3, 0.62):
                a, b = P(t0, -hw - 0.3, -th * f_), P(t1, -hw - 0.3, -th * f_); c, d = P(t1, -hw - 0.3, -th * f_ - 1.4), P(t0, -hw - 0.3, -th * f_ - 1.4)
                m.quad([d, c, b, a], 1, lit)
        for c in range(7):                                                                      # stacked blocks hanging on both faces
            if rng.random() < 0.25: continue
            sa, sb = -hw + 6 + c * (2 * hw - 12) / 7 + 2, -hw + 6 + (c + 1) * (2 * hw - 12) / 7 - 2
            ta, tb = t0 + 0.0015, t1 - 0.0015; hgt = rng.uniform(6, 34)
            col = hull if rng.random() < 0.55 else (deck2 if rng.random() < 0.6 else glass)
            c0, c1, c2, c3 = P(ta, sa), P(ta, sb), P(tb, sb), P(tb, sa); u0, u1, u2, u3 = P(ta, sa, hgt), P(ta, sb, hgt), P(tb, sb, hgt), P(tb, sa, hgt)
            m.quad([u0, u1, u2, u3], 0, col); m.quad([c0, c1, u1, u0], 0, col); m.quad([c2, c3, u3, u2], 0, col)
            m.quad([c1, c2, u2, u1], 0, col); m.quad([c3, c0, u0, u3], 0, col)
            if rng.random() < 0.45:                                                             # ember windows
                g = hgt * rng.uniform(0.3, 0.8); a, b = P(ta - 0.0002, sa + 1, g), P(ta - 0.0002, sb - 1, g); cc, d = P(ta - 0.0002, sb - 1, g + 1.6), P(ta - 0.0002, sa + 1, g + 1.6)
                m.quad([a, b, cc, d], 1, lit)
        # RING ROAD (owner 2026-10-23: "add a road in the middle of the ring arch buildings that you can via ring car"): a deck along
        # the crest of the extrados, buildings stacked on both flanks, lane lights; world-edge-realms.js runs ring cars along it.
        m.quad([P(t0, RW, -th - 0.6), P(t1, RW, -th - 0.6), P(t1, -RW, -th - 0.6), P(t0, -RW, -th - 0.6)], 0, deck2)
        for s_ in (-RW + 0.8, RW - 0.8):
            m.quad([P(t0, s_ + 0.3, -th - 0.7), P(t1, s_ + 0.3, -th - 0.7), P(t1, s_ - 0.3, -th - 0.7), P(t0, s_ - 0.3, -th - 0.7)], 1, lit)
        if i % 2 == 0: m.quad([P(t0, 0.25, -th - 0.7), P(t0 + (t1 - t0) * 0.5, 0.25, -th - 0.7), P(t0 + (t1 - t0) * 0.5, -0.25, -th - 0.7), P(t0, -0.25, -th - 0.7)], 1, lit)
        for side in (-1, 1):
            for c in range(3):
                if rng.random() < 0.3: continue
                sa, sb = sorted((side * (RW + 4 + c * 30), side * (RW + 30 + c * 30)))
                if max(abs(sa), abs(sb)) > hw: continue
                ta, tb = t0 + 0.0015, t1 - 0.0015; hgt = rng.uniform(8, 40) * (1.0 - 0.25 * c); col = hull if rng.random() < 0.5 else deck2
                c0, c1, c2, c3 = P(ta, sa, -th), P(ta, sb, -th), P(tb, sb, -th), P(tb, sa, -th); u0, u1, u2, u3 = P(ta, sa, -th - hgt), P(ta, sb, -th - hgt), P(tb, sb, -th - hgt), P(tb, sa, -th - hgt)
                m.quad([u3, u2, u1, u0], 0, col); m.quad([u0, u1, c1, c0], 0, col); m.quad([u2, u3, c3, c2], 0, col)
                m.quad([u1, u2, c2, c1], 0, col); m.quad([u3, u0, c0, c3], 0, col)
                if rng.random() < 0.5:
                    g = hgt * rng.uniform(0.3, 0.8); sn = sa if side > 0 else sb
                    a, b, cc, d = P(ta, sn, -th - g), P(tb, sn, -th - g), P(tb, sn, -th - g - 1.6), P(ta, sn, -th - g - 1.6)
                    m.quad([a, b, cc, d] if side > 0 else [d, cc, b, a], 1, lit)
    for sx in (-1, 1): cloud_collar(m, rng, sx * Rr, ycR, 150, zcR + 40, 55, cl_t, cl_b, spread=(0.1, 1.2), size=(30, 70))
    car = MB()                                                                                  # the RING CAR (one pod; runtime clones)
    car.prism([(-5.5, -1.6), (5.5, -1.6), (6.8, 0), (5.5, 1.6), (-5.5, 1.6), (-6.8, 0)], 0.4, 2.6, 0, warm, top=True, bottom=True)
    car.prism([(-4, -1.3), (4, -1.3), (4.8, 0), (4, 1.3), (-4, 1.3), (-4.8, 0)], 2.6, 3.6, 0, glass, top=True)
    car.box(-5.6, -1.65, 1.2, 5.6, 1.65, 1.5, mat=1); car.box(6.6, -0.6, 1.0, 6.9, 0.6, 1.8, mat=1)
    carob = car.finish("ring_car", [mat_body(), mat_named("em_edge_rise", _s(EDGE["rise"]["glow"]), 4.0)], coll); fix_vertex_colors(carob)
    cloud_collar(m, rng, 0, cy, R, -8, 110, cl_t, cl_b, size=(16, 46))
    ob = _finish(m, name, coll, eid, 34, dict(ring_r=Rr, ring_cy=ycR, ring_cz=zcR, ring_th=th, ring_road_w=RW * 2))
    carob.parent = ob; carob.location = (0, 0, -2000)                                          # parked out of sight; runtime clones it
    return ob


# ---------------------------------------------------------------- CLOUD SEA RING (origin = island centre, z = 0 at cloud_sea_m)
def build_edge_cloudsea(r0=4780.0, r1=6300.0, nr=16, na=360, amp=60.0):   # owner 2026-10-23: 1/4 the depth (was to 8600 m); softer billows
    name = "shaddai_edge_cloudsea"; coll = _coll("K31_edge_realms"); _clear(name); m = MB()
    top, mid, low = _s(0xeef2f8), _s(0xbfcbe0), _s(0x6f81a6)
    # owner 2026-10-23 (x2): "extend the clouds more" - a cloud bank under the whole east sky cluster (axis compass 97 = Blender angle -7 deg):
    # the ring reaches up to +2600 m further out there (to ~8.9 km, past Ringworld Rise) and billows 1.7x higher, fading over ~30 deg each side.
    def bank(a):
        d = math.degrees(math.atan2(math.sin(a - math.radians(-7)), math.cos(a - math.radians(-7))))
        return math.exp(-(d / 30.0) ** 2)
    def rad(k, a): return r0 + (r1 + 2600.0 * bank(a) - r0) * (k / nr) ** 1.35
    def H(a, r):
        x, y = r * math.cos(a), r * math.sin(a)
        n1 = noise.noise(Vector((x / 520.0, y / 520.0, 0.3))); n2 = noise.noise(Vector((x / 140.0, y / 140.0, 1.7)))
        bill = abs(n1) ** 0.6                                                                   # billowed cumulus tops
        return amp * (1 + 0.7 * bank(a)) * (bill + 0.35 * n2) * min(1.0, (r - r0) / 160.0 + 0.25)
    A = [2 * math.pi * j / na for j in range(na)]
    G = [[(rad(k, A[j]) * math.cos(A[j]), rad(k, A[j]) * math.sin(A[j]), H(A[j], rad(k, A[j]))) for j in range(na)] for k in range(nr + 1)]
    for k in range(nr):
        for j in range(na):
            jj = (j + 1) % na; zs = (G[k][j][2] + G[k][jj][2] + G[k + 1][j][2] + G[k + 1][jj][2]) / 4
            col = top if zs > amp * 0.55 else (mid if zs > amp * 0.2 else low)
            m.quad([G[k][j], G[k + 1][j], G[k + 1][jj], G[k][jj]], 0, col)
    # WORLD-EDGE CURTAIN (owner ref: city ending in a wall of colossal dark monoliths): glass slabs standing in the cloud sea at
    # 7.4-8.4 km, facing the island; only seen from near the rim (far plane ~4 km), so the edge reads as an end, not a void.
    rng = random.Random(3131); navy, glassd, rimc = _s(0x34445f), _s(0x46597a), _s(0x7d97bd)   # pale: the fog swallows them into silhouettes
    for k in range(0):   # owner 2026-10-23: the edge slabs read as odd poles - removed; the cloud ring alone is the world edge
        a = 2 * math.pi * (k + rng.uniform(-0.3, 0.3)) / 64; r = rng.uniform(8150, 8550); w, d, h = rng.uniform(120, 300), rng.uniform(40, 70), rng.uniform(1400, 3000)
        cx, cy = r * math.cos(a), r * math.sin(a); tx, ty = -math.sin(a), math.cos(a); nx, ny = math.cos(a), math.sin(a)
        P4 = [(cx + tx * sw * w / 2 + nx * sd * d / 2, cy + ty * sw * w / 2 + ny * sd * d / 2) for sw, sd in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        m.prism(P4, -320, h, 0, glassd if k % 3 else navy, top=True)
        for f in (0.2, 0.45, 0.7, 0.92):                                                          # faint mullion lines on the inner face
            x0, y0 = cx + tx * w * (f - 0.5) - nx * (d / 2 + 0.5), cy + ty * w * (f - 0.5) - ny * (d / 2 + 0.5)
            m.quad([(x0 - tx * 2, y0 - ty * 2, -100), (x0 + tx * 2, y0 + ty * 2, -100), (x0 + tx * 2, y0 + ty * 2, h), (x0 - tx * 2, y0 - ty * 2, h)][::-1], 0, rimc)
    ob = m.finish(name, [mat_body()], coll); fix_vertex_colors(ob)
    for p in ob.data.polygons: p.use_smooth = True
    ob["edge_id"] = "cloudsea"; return ob


# ---------------------------------------------------------------- GRID PORTAL (owner 2026-10-23: "that portal door ... in shaddai tower
# but it's above the platform in the shaddai grid and floating with a big portal but it's closed"). Origin = foot of the floating stair
# on the Sky Nexus deck; stair rises along +Y to a floating island 26 m up; a 22 m portal ring stands on it facing the stair; sealed veil.
def build_edge_portal():
    eid = "portal"; name = "shaddai_edge_portal"; coll = _coll("K31_edge_realms"); _clear(name); m = MB(); rng = random.Random(77)
    gold, ivory, dark, glassc = _s(0xe8c45c), _s(0xf4f0e6), _s(0x1a1c26), _s(0x2a3a5a)
    H, Y0, R_i = 26.0, 46.0, 34.0                                                              # island height, island centre, island radius
    for k in range(22):                                                                         # floating light-steps
        y, z = 2 + k * 1.75, (k + 1) * (H / 22)
        m.box(-3.2, y, z - 0.35, 3.2, y + 1.5, z, col=ivory); m.box(-3.25, y + 1.38, z - 0.36, 3.25, y + 1.52, z - 0.2, mat=1)
    float_island(m, 0, Y0, R_i, H, 46, ivory, gold, dark, n=32)
    m.prism(_octo(0, Y0, R_i + 0.4, 32), H - 0.5, H + 0.25, 1, top=False)                    # rim glow
    for k in range(3):                                                                          # inlaid rings on the island floor
        m.prism(_octo(0, Y0, 10 + k * 7, 32), H + 0.02, H + 0.08, 1, top=True)
        m.prism(_octo(0, Y0, 9.4 + k * 7, 32)[::-1], H + 0.02, H + 0.08, 0, ivory, top=False)
    Rp, sec, seg, zc = 22.0, 2.6, 56, H + 23.5                                                  # the portal ring (plane XZ at y = Y0)
    def rp(a, r, y): return (r * math.cos(a), y, zc + r * math.sin(a))
    for k in range(seg):
        a0, a1 = 2 * math.pi * k / seg, 2 * math.pi * (k + 1) / seg
        for (ra, rb, ya, yb, col, mi) in ((Rp, Rp + sec, Y0 - sec / 2, Y0 - sec / 2, gold, 0), (Rp + sec, Rp + sec, Y0 - sec / 2, Y0 + sec / 2, gold, 0),
                                          (Rp + sec, Rp, Y0 + sec / 2, Y0 + sec / 2, gold, 0)):
            m.quad([rp(a0, ra, ya), rp(a1, ra, ya), rp(a1, rb, yb), rp(a0, rb, yb)][::-1], mi, col)
        m.quad([rp(a0, Rp, Y0 + sec / 2), rp(a1, Rp, Y0 + sec / 2), rp(a1, Rp, Y0 - sec / 2), rp(a0, Rp, Y0 - sec / 2)][::-1], 1, gold)   # inner glow lip
        if k % 7 == 0:                                                                          # rune blocks around the ring
            am = (a0 + a1) / 2; x, z = (Rp + sec + 1.2) * math.cos(am), zc + (Rp + sec + 1.2) * math.sin(am)
            m.box(x - 1.1, Y0 - 2.2, z - 1.1, x + 1.1, Y0 + 2.2, z + 1.1, col=dark); m.box(x - 0.5, Y0 - 2.3, z - 0.5, x + 0.5, Y0 - 2.2, z + 0.5, mat=1)
    for sx in (-1, 1):                                                                          # cradle pylons holding the ring
        m.prism(_octo(sx * 17, Y0, 2.6, 10), H, zc - 16, 0, gold); m.prism(_octo(sx * 17, Y0, 3.0, 10), H, H + 1.4, 1, top=False)
    vs = [rp(2 * math.pi * k / 48, Rp - 0.05, Y0) for k in range(48)]                            # sealed veil (both faces)
    m.quad(vs, 2, gold); m.quad(vs[::-1], 2, gold)
    cloud_collar(m, rng, 0, Y0, R_i, H - 22, 26, _s(0xffffff), _s(0xc8d0e0), spread=(0.6, 1.05), size=(7, 15))
    mats = [mat_body(), mat_named("em_edge_portal", _s(0x27e0ff), 4.0), mat_named("edge_veil", _s(0x9fe4ff), 2.0)]
    ob = m.finish(name, mats, coll); fix_vertex_colors(ob)
    ob["edge_id"], ob["label"], ob["cosmetic"] = "portal", "The Skyward Portal", "skyward-pilgrim-veil"
    hk = bpy.data.objects.new("hook_gate", None); coll.objects.link(hk); hk.parent = ob; hk.location = (0, Y0, H)
    hk["cosmetic"], hk["foot_only"] = "skyward-pilgrim-veil", 1
    return ob


# ---------------------------------------------------------------- AURELIA SKY CITY (owner 2026-10-23: "build a better sky city for the outer realm";
# emerald sparkle water ref): a floating archipelago - 7 islands, tapered white/gold/glass towers, domes, gardens, emerald pools whose waterfalls
# pour off the island edges into the cloud sea, glowing sky bridges, and a central halo spire. Water faces use material slot 3 "edge_water".
def _sky_tower(m, rng, x, y, z, h, w, white, glass, gold):
    segs = max(3, int(h / 18)); r = w
    for k in range(segs):
        z0, z1 = z + k * h / segs, z + (k + 1) * h / segs; r1 = r * (1 - 0.06 * (k + 1))
        m.prism(_octo(x, y, r, 10), z0, z1, 0, glass if k % 2 else white, top=False)
        m.prism(_octo(x, y, r + 0.25, 10), z1 - 0.7, z1, 1, top=False)
        if k % 3 == 2: m.prism(_octo(x, y, r + 1.4, 10), z1 - 0.4, z1, 0, gold)
        r = r1
    dome_at(m, x, y, z + h, r * 1.05, gold if rng.random() < 0.5 else white, 10, 4)
    spire(m, x, y, z + h + r, max(0.6, r * 0.18), h * 0.18, gold, 6)


def build_edge_skycity():
    eid = "skycity"; name, coll, m, rng = _start(eid); L = EDGE[eid]["causeway"]
    white, ivory, gold, glass, rock, under, leaf, leaf2 = _s(0xf6f7fb), _s(0xece6d8), _s(0xe2b85a), _s(0x2a5d7a), _s(0xe8e4dc), _s(0x5d6878), _s(0x3f9a5a), _s(0x2c7a48)
    water, cl_t, cl_b = _s(0x0f8f74), _s(0xffffff), _s(0xbfd0e4)
    causeway(m, L, ivory, white, _s(0x9fb0c6)); sealed_gate(m, 34, white)
    ISL = [(0, L + 300, 70, 150, 230)]
    for k, d in enumerate((200, 250, 300, 340, 20, 70)):
        a = math.radians(d); ISL.append((math.cos(a) * 270, L + 300 + math.sin(a) * 270, 30 + 60 * ((k * 37) % 5) / 4, 55 + 20 * (k % 3), 120))
    for i, (x, y, z, R, depth) in enumerate(ISL):
        float_island(m, x, y, R, z, depth, rock, white, under, n=28)
        m.prism(_octo(x, y, R * 0.62, 24), z + 0.02, z + 0.12, 0, leaf2, top=True)
        m.prism(_octo(x, y, R + 0.6, 28), z - 1.2, z + 0.25, 1, top=False)
        px, py, pr = x + R * 0.45, y - R * 0.2, R * 0.22
        m.prism(_octo(px, py, pr + 0.8, 18), z, z + 0.8, 0, white, top=False); m.prism(_octo(px, py, pr, 18), z + 0.5, z + 0.55, 3, top=True)
        ex, ey = x + R, y - R * 0.2; ch = 5.0 + R * 0.04
        m.box(px, py - 1.5, z + 0.5, ex, py + 1.5, z + 0.55, mat=3)
        for k in range(10):
            z0, z1 = z - k * (depth * 1.6) / 10, z - (k + 1) * (depth * 1.6) / 10; w0, w1 = ch * (1 + k * 0.25), ch * (1 + (k + 1) * 0.25)
            q = [(ex + 0.5 + k * 0.6, ey - w0, z0), (ex + 0.5 + k * 0.6, ey + w0, z0), (ex + 1.1 + k * 0.6, ey + w1, z1), (ex + 1.1 + k * 0.6, ey - w1, z1)]
            m.quad(q, 3, water); m.quad(q[::-1], 3, water)
        nt = 9 if i == 0 else 4
        for t in range(nt):
            a = 2 * math.pi * t / nt + rng.random() * 0.4; rr = R * (0.35 + 0.35 * rng.random()) if i == 0 else R * 0.4 * rng.random()
            _sky_tower(m, rng, x + rr * math.cos(a), y + rr * math.sin(a), z, (90 if i == 0 else 45) + rng.random() * (110 if i == 0 else 50), 5 + rng.random() * 5, white, glass, gold)
        for t in range(8):
            a = rng.uniform(0, 2 * math.pi); rr = R * rng.uniform(0.2, 0.6); tx, ty = x + rr * math.cos(a), y + rr * math.sin(a)
            m.prism(_octo(tx, ty, 0.4, 6), z, z + 4, 0, _s(0x6b5a44), top=False); dome_at(m, tx, ty, z + 3.5, 2.6, leaf, 8, 3)
        cloud_collar(m, rng, x, y, R, z - depth * 0.5, 18 if i == 0 else 9, cl_t, cl_b, spread=(0.7, 1.1), size=(14, 34))
    cx, cy, cz = ISL[0][0], ISL[0][1], ISL[0][2]
    m.prism(_octo(cx, cy, 9, 14), cz, cz + 240, 0, white, top=False)
    for (rr, zz) in ((48, cz + 150), (36, cz + 190), (24, cz + 225)):
        for j in range(48):
            a0, a1 = 2 * math.pi * j / 48, 2 * math.pi * (j + 1) / 48
            m.quad([(cx + rr * math.cos(a0), cy + rr * math.sin(a0), zz), (cx + (rr + 3) * math.cos(a0), cy + (rr + 3) * math.sin(a0), zz), (cx + (rr + 3) * math.cos(a1), cy + (rr + 3) * math.sin(a1), zz), (cx + rr * math.cos(a1), cy + rr * math.sin(a1), zz)], 1, gold)
    spire(m, cx, cy, cz + 240, 4, 60, gold, 8)
    for (x, y, z, R, d) in ISL[1:]:
        dx, dy = x - cx, y - cy; dist = math.hypot(dx, dy); ux, uy = dx / dist, dy / dist; nx, ny = -uy, ux
        sx, sy, ex2, ey2 = cx + ux * ISL[0][3], cy + uy * ISL[0][3], x - ux * R, y - uy * R; za, zb = cz, z
        def P(t, off): return (sx + (ex2 - sx) * t + nx * off, sy + (ey2 - sy) * t + ny * off, za + (zb - za) * t + 18 * math.sin(math.pi * t))
        for k in range(16):
            t0, t1 = k / 16, (k + 1) / 16
            m.quad([P(t0, -3), P(t1, -3), P(t1, 3), P(t0, 3)], 0, ivory); m.quad([P(t0, 3), P(t1, 3), P(t1, -3), P(t0, -3)], 0, under)
            for off in (-3.1, 3.1):
                a_, b_ = P(t0, off), P(t1, off); m.quad([a_, b_, (b_[0], b_[1], b_[2] + 1.1), (a_[0], a_[1], a_[2] + 1.1)], 1, white)
    for k in range(10):
        a = rng.uniform(0, 2 * math.pi); rr = rng.uniform(120, 420); x, y, z = cx + rr * math.cos(a), cy + rr * math.sin(a), cz + rng.uniform(20, 160)
        m.prism([(x - 6, y - 1.6), (x + 6, y - 1.6), (x + 8, y), (x + 6, y + 1.6), (x - 6, y + 1.6)], z, z + 2.2, 0, white, top=True, bottom=True); m.box(x - 6, y - 1.7, z + 0.8, x + 6, y + 1.7, z + 1.1, mat=1)
    E = EDGE[eid]
    mats = [mat_body(), mat_named("em_edge_" + eid, _s(E["glow"]), 4.0), mat_named("edge_veil", _s(E["glow"]), 2.0), mat_named("edge_water", _s(0x22e0b0), 1.5)]
    ob = m.finish(name, mats, coll); fix_vertex_colors(ob)
    ob["edge_id"], ob["label"], ob["causeway_len"], ob["causeway_w"], ob["cosmetic"] = eid, E["label"], float(E["causeway"]), CW, E["cosmetic"]
    hk = bpy.data.objects.new("hook_gate", None); coll.objects.link(hk); hk.parent = ob; hk.location = (0, 34, 0); hk["cosmetic"], hk["foot_only"] = E["cosmetic"], 1
    return ob


EDGE_BUILDERS = dict(skycity=build_edge_skycity, portal=build_edge_portal,harbor=build_edge_harbor, arch=build_edge_arch, veil=build_edge_veil, rise=build_edge_rise, cloudsea=build_edge_cloudsea)
