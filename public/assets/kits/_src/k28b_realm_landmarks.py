# SHADDAI Kit 28b - realm LANDMARKS group A (2026-10-22): DESERT TERMINAL, ARCTIC VAULT, VOID STATION, HARBOR LINE.
# Run after k1_tower.py, k6_race.py, k8_realm_stations.py and k28_realm_landmarks.py (reuses MB, REALMS, _s, _octo, _coll,
# _clear, fix_vertex_colors, mat_body, mat_emit, DOOR_W, DOOR_H, export_landmark). Every landmark carries ONE walk-in
# building (owner: "functional with insides so we don't have to later"): K10 door contract + a hook_interior_* with an
# interior_recipe that world-realm-dress.js hands to world-interiors-v3 via world-realm-interiors.js.
import bpy, math


def walkin_hall(m, cx, cy, w, d, h, body, rib, slits=True, canopy=True):
    """Hollow shell centred at (cx, cy) with the 3.0 x 3.4 m door on the FRONT (-Y = three +z) wall, glowing frame, cornice."""
    W2, D2, t = w / 2, d / 2, 0.5
    m.box(cx - W2, cy + D2 - t, 0.12, cx + W2, cy + D2, h, col=body)
    for sx in (-1, 1): m.box(cx + min(sx * W2, sx * (W2 - t)), cy - D2, 0.12, cx + max(sx * W2, sx * (W2 - t)), cy + D2, h, col=body)
    m.box(cx - W2, cy - D2, 0.12, cx - DOOR_W / 2, cy - D2 + t, h, col=body)
    m.box(cx + DOOR_W / 2, cy - D2, 0.12, cx + W2, cy - D2 + t, h, col=body)
    m.box(cx - DOOR_W / 2, cy - D2, DOOR_H, cx + DOOR_W / 2, cy - D2 + t, h, col=body)
    for x0 in (-DOOR_W / 2 - 0.25, DOOR_W / 2 + 0.08): m.box(cx + x0, cy - D2 - 0.06, 0.12, cx + x0 + 0.17, cy - D2, DOOR_H + 0.2, mat=1)
    m.box(cx - DOOR_W / 2 - 0.25, cy - D2 - 0.06, DOOR_H + 0.05, cx + DOOR_W / 2 + 0.25, cy - D2, DOOR_H + 0.22, mat=1)
    if canopy: m.box(cx - DOOR_W / 2 - 1.6, cy - D2 - 2.4, DOOR_H + 0.5, cx + DOOR_W / 2 + 1.6, cy - D2, DOOR_H + 0.85, col=rib)
    if slits:
        for x in (-W2 * 0.62, -W2 * 0.3, W2 * 0.3, W2 * 0.62):
            if abs(x) > DOOR_W / 2 + 1.2: m.box(cx + x - 0.3, cy - D2 - 0.05, 1.4, cx + x + 0.3, cy - D2, h - 1.2, mat=1)
    m.box(cx - W2 - 0.2, cy - D2 - 0.2, h - 0.4, cx + W2 + 0.2, cy + D2 + 0.2, h, col=rib)                 # cornice
    m.box(cx - W2 + t, cy - D2 + t, h - 0.45, cx + W2 - t, cy + D2 - t, h - 0.4, col=rib)                   # roof deck
    return D2


def walkin_hooks(coll, ob, tag, cx, cy, D2, recipe, w, d, rh=4.5):
    for nm, loc in {"door_" + tag: (cx, cy - D2 - 0.5, 0.12), "slot_sign_" + tag: (cx, cy - D2 - 0.1, DOOR_H + 1.6),
                    "hook_interior_" + tag: (cx, cy, 0.12)}.items():
        e = bpy.data.objects.new(nm, None); coll.objects.link(e); e.parent = ob; e.location = loc
        if nm.startswith("hook_interior_"):
            e["interior_recipe"] = recipe; e["interior_w"] = w - 1.0; e["interior_d"] = d - 1.0; e["interior_h"] = rh


def _start(realm, key):
    name = "shaddai_landmark_%s_%s" % (realm, key); coll = _coll("K28_realm_landmarks"); _clear(name)
    return name, coll, MB()


def _done(m, name, coll, em):
    ob = m.finish(name, [mat_body(), em], coll); fix_vertex_colors(ob); return ob


def _dome(m, x, y, r, col, n=12, rings=4):
    for k in range(rings):
        z0, z1 = r * math.sin(k * math.pi / (2 * rings)), r * math.sin((k + 1) * math.pi / (2 * rings))
        ra, rb = r * math.cos(k * math.pi / (2 * rings)), max(0.3, r * math.cos((k + 1) * math.pi / (2 * rings)))
        A, B = _octo(x, y, ra, n), _octo(x, y, rb, n)
        for i in range(n):
            j = (i + 1) % n
            m.quad([(A[i][0], A[i][1], z0), (A[j][0], A[j][1], z0), (B[j][0], B[j][1], z1), (B[i][0], B[i][1], z1)], 0, col)


# ---------------------------------------------------------------- DESERT TERMINAL: walled compound, comms mast, shade-sail stalls
def build_desert_terminal(seed=0):
    Z = REALMS["desert"]; name, coll, m = _start("desert", "terminal")
    body, rib, plat = _s(Z["body"]), _s(Z["rib"]), _s(Z["plat"]); steel, cloth, dark = _s(0x6b6258), _s(0xe8dcc4), _s(0x3a2f24)
    em = mat_emit("k28_desert", _s(0xff8a2a), 2.5)
    m.box(-30, -22, -0.3, 30, 24, 0.12, col=plat)
    for (x0, y0, x1, y1) in ((-30, 22, 30, 24), (-30, -22, -28, 24), (28, -22, 30, 24), (-30, -22, -5, -20), (5, -22, 30, -20)):
        m.box(x0, y0, 0.12, x1, y1, 3.2, col=body, ao="bot"); m.box(x0 - 0.15, y0 - 0.15, 3.2, x1 + 0.15, y1 + 0.15, 3.5, col=rib)
    for sx in (-1, 1):                                                                                     # gate pylons + beacons
        m.box(sx * 5 - 1.0, -22.5, 0.12, sx * 5 + 1.0, -19.5, 6.5, col=rib, ao="bot")
        m.box(sx * 5 - 0.4, -22.6, 6.5, sx * 5 + 0.4, -22.0, 7.0, mat=1)
    D2 = walkin_hall(m, 0, 8, 22, 14, 9, body, rib)                                                      # terminal hall (walk-in)
    for k in range(5): m.box(-10 + k * 5 - 1.6, 1.2, 9.0, -10 + k * 5 + 1.6, 14.8, 9.6 + (k % 2) * 0.6, col=rib)   # roof louvres
    mx, my, mh = -21.0, 14.0, 34.0                                                                         # lattice comms mast
    for k in range(8):
        z0, z1 = k * mh / 8, (k + 1) * mh / 8; r0, r1 = 2.2 - k * 0.22, 2.2 - (k + 1) * 0.22
        for sx in (-1, 1):
            for sy in (-1, 1): m.box(mx + sx * r0 - 0.15, my + sy * r0 - 0.15, z0, mx + sx * r0 + 0.15, my + sy * r0 + 0.15, z1, col=steel)
        m.box(mx - r1, my - r1, z1 - 0.15, mx + r1, my + r1, z1, col=steel)
    for k, zz in enumerate((mh * 0.55, mh * 0.8)): m.prism(_octo(mx + 1.8, my - 1.0, 1.3 - k * 0.3), zz, zz + 0.4, 0, cloth)   # dishes
    m.prism(_octo(mx, my, 0.45), mh, mh + 1.2, 1, bottom=True)                                             # beacon
    for (sx, sy) in ((-15, -10), (15, -10), (15, 0)):                                                      # stalls with shade sails
        for px in (-3, 3):
            for py in (-2.5, 2.5): m.box(sx + px - 0.12, sy + py - 0.12, 0.12, sx + px + 0.12, sy + py + 0.12, 3.6 + (px > 0) * 0.8, col=steel)
        m.quad([(sx - 3.3, sy - 2.8, 3.6), (sx + 3.3, sy - 2.8, 4.4), (sx + 3.3, sy + 2.8, 4.4), (sx - 3.3, sy + 2.8, 3.6)], 0, cloth)
        m.box(sx - 2.4, sy - 1.0, 0.12, sx + 2.4, sy + 1.0, 1.0, col=dark)
    for i, (cx, cy, yy) in enumerate(((20, 14, 0), (20, 18.4, 0), (24.5, 14, 2.7))):                      # cargo containers
        m.box(cx - 2.2, cy - 1.1, 0.12 + yy, cx + 2.2, cy + 1.1, 2.7 + yy, col=(rib if i % 2 else steel), ao="bot")
    m.prism(_octo(-22, -12, 2.6, 10), 0.12, 0.8, 0, rib); m.prism(_octo(-22, -12, 2.4, 10), 0.8, 6.0, 0, steel)   # water tank
    m.prism(_octo(-22, -12, 2.6, 10), 6.0, 6.4, 0, rib)
    ob = _done(m, name, coll, em); walkin_hooks(coll, ob, "desert_terminal", 0, 8, D2, "market", 22, 14)
    return ob, dict(footprint=[60, 46], height=mh + 1.2)


# ---------------------------------------------------------------- ARCTIC VAULT: blast door in an ice cliff, habitat domes, antenna
def build_arctic_vault(seed=0):
    Z = REALMS["arctic"]; name, coll, m = _start("arctic", "vault")
    body, rib, plat = _s(Z["body"]), _s(0x7c97ad), _s(Z["plat"]); ice, steel, dark = _s(0xcfe6f5), _s(0x5d6b78), _s(0x1c2630)
    em = mat_emit("k28_arctic", _s(0x8fd8ff), 2.5)
    m.box(-34, -26, -0.3, 34, 18, 0.12, col=plat)
    m.prism([(-34, 6), (-20, 4), (-8, 5), (8, 5), (20, 3.5), (34, 6), (34, 18), (-34, 18)], 0.12, 22, 0, ice)   # ice cliff behind
    for k, (x, y, hh) in enumerate(((-28, 8, 30), (-14, 9, 26), (16, 9, 28), (29, 8, 24))):               # crystal crowns
        m.prism(_octo(x, y + 3, 3.2, 6, k), 22, hh, 0, body)
    D2 = walkin_hall(m, 0, -4, 20, 14, 12, steel, rib, slits=False, canopy=False)                         # vault lobby (walk-in)
    for (x0, x1) in ((-9.0, -DOOR_W / 2 - 0.4), (DOOR_W / 2 + 0.4, 9.0)):                                 # blast door leaves (open centre)
        m.box(x0, -11.6, 0.12, x1, -11.0, 11.5, col=dark)
    for sx in (-1, 1): m.box(sx * 9 - 0.4, -11.9, 0.12, sx * 9 + 0.4, -11.0, 11.8, mat=1)                # glowing frame
    m.box(-9.4, -11.9, 11.4, 9.4, -11.0, 11.9, mat=1)
    for x in (-7.6, -5.2, 5.2, 7.6): m.box(x - 0.5, -11.75, 4.0, x + 0.5, -11.6, 10.5, col=steel)        # door ribs
    for (x, y, r) in ((-22, -10, 6.0), (22, -10, 5.0)):                                                   # habitat domes + airlocks
        _dome(m, x, y, r, body)
        m.box(x - 1.2, y - r - 1.4, 0.12, x + 1.2, y - r + 0.6, 2.6, col=rib); m.box(x - 0.8, y - r - 1.45, 0.5, x + 0.8, y - r - 1.4, 2.2, mat=1)
    m.box(25, 2, 22, 25.4, 2.4, 40, col=steel); m.prism(_octo(25.2, 2.2, 0.35), 40, 41, 1, bottom=True)    # antenna on the cliff
    for k in range(9):                                                                                     # path lights
        x = -16 + k * 4; m.box(x - 0.2, -24, 0.12, x + 0.2, -23.6, 1.1, col=steel); m.box(x - 0.25, -24.05, 1.1, x + 0.25, -23.55, 1.35, mat=1)
    ob = _done(m, name, coll, em); walkin_hooks(coll, ob, "arctic_vault", 0, -4, D2, "bank", 20, 14)
    return ob, dict(footprint=[68, 44], height=41)


# ---------------------------------------------------------------- VOID STATION: monolith over a glowing rift, bridge, ringed observatory
def build_void_station(seed=0):
    Z = REALMS["void"]; name, coll, m = _start("void", "station")
    body, rib, plat = _s(Z["body"]), _s(Z["rib"]), _s(Z["plat"]); obs, steel = _s(0x0b0710), _s(0x3a3046)
    em = mat_emit("k28_void", _s(0xa66bff), 2.8)
    m.box(-32, -24, -0.3, 32, 22, 0.12, col=plat)
    for (x0, y0, x1, y1) in ((-32, -2.5, -3.6, 0.5), (3.6, -1.5, 32, 1.2), (-12, 0.5, -9, 14), (14, -18, 16.5, -1.5)):   # rift fissures
        m.box(x0, y0, 0.12, x1, y1, 0.16, mat=1)
    m.box(-3.5, -4.5, 0.12, 3.5, 4.5, 1.6, col=steel); m.box(-3.2, -4.6, 1.6, 3.2, 4.6, 1.8, col=rib)      # bridge over the rift
    for sx in (-1, 1): m.box(sx * 3.3 - 0.1, -4.5, 1.8, sx * 3.3 + 0.1, 4.5, 2.8, mat=1)
    mx, my = -18.0, 12.0                                                                                   # the MONOLITH
    m.prism([(mx - 3.0, my - 2.0), (mx + 3.0, my - 2.0), (mx + 2.4, my + 2.0), (mx - 2.4, my + 2.0)], 0.12, 46, 0, obs, ao="bot")
    for zz in (8, 18, 30, 40): m.box(mx - 3.05, my - 2.06, zz, mx + 3.05, my - 1.98, zz + 0.3, mat=1)     # glow seams
    m.box(mx - 0.15, my - 2.06, 2, mx + 0.15, my - 1.98, 44, mat=1)
    m.prism([(mx - 1.2, my - 0.8), (mx + 1.2, my - 0.8), (mx, my + 1.0)], 46, 52, 0, obs)
    D2 = walkin_hall(m, 12, 10, 20, 14, 8, body, rib)                                                     # research hall (walk-in)
    ox, oy = 20.0, -12.0                                                                                   # observatory + halo ring
    m.prism(_octo(ox, oy, 3.0), 0.12, 20, 0, body, ao="bot"); m.prism(_octo(ox, oy, 4.2), 20, 24, 0, rib)
    for k in range(16):
        a = k * math.pi / 8
        m.box(ox + 7 * math.cos(a) - 0.3, oy + 7 * math.sin(a) - 0.3, 25.5, ox + 7 * math.cos(a) + 0.3, oy + 7 * math.sin(a) + 0.3, 26.2, mat=1)
    for k in range(4):
        a = k * math.pi / 2; c, s = math.cos(a), math.sin(a)
        m.box(ox + min(4 * c, 6.8 * c) - 0.12, oy + min(4 * s, 6.8 * s) - 0.12, 24, ox + max(4 * c, 6.8 * c) + 0.12, oy + max(4 * s, 6.8 * s) + 0.12, 25.6, col=steel)
    ob = _done(m, name, coll, em); walkin_hooks(coll, ob, "void_station", 12, 10, D2, "techlab", 20, 14)
    return ob, dict(footprint=[64, 46], height=52)


# ---------------------------------------------------------------- HARBOR LINE: piers on stilts, harbour house, dock crane, lighthouse
def build_harbor_line(seed=0):
    Z = REALMS["ocean"]; name, coll, m = _start("ocean", "harbor")
    body, rib, plat = _s(Z["body"]), _s(Z["rib"]), _s(Z["plat"]); wood, steel, roof = _s(0x7a5a3c), _s(0x6a7a86), _s(0x2f4a5c)
    em = mat_emit("k28_ocean", _s(0x6fe6ff), 2.4)
    m.box(-28, -6, -0.3, 28, 16, 0.12, col=plat)                                                           # quay
    for (x0, x1, y0, y1) in ((-24, -18, -40, -6), (-4, 4, -46, -6), (18, 24, -36, -6)):                  # piers on stilts
        m.box(x0, y0, 0.4, x1, y1, 0.8, col=wood)
        for y in range(int(y0) + 2, int(y1), 5):
            for x in (x0 + 0.5, x1 - 0.5): m.box(x - 0.3, y - 0.3, -3.0, x + 0.3, y + 0.3, 0.4, col=wood)
        for y in range(int(y0) + 4, int(y1), 8): m.box(x1 - 0.5, y - 0.25, 0.8, x1 - 0.1, y + 0.25, 1.5, col=steel)   # bollards
    D2 = walkin_hall(m, 0, 6, 20, 12, 7, body, rib)                                                       # harbour house (walk-in)
    m.quad([(-10.6, -0.6, 7), (10.6, -0.6, 7), (10.6, 6, 10.5), (-10.6, 6, 10.5)], 0, roof)               # pitched sail roof
    m.quad([(-10.6, 6, 10.5), (10.6, 6, 10.5), (10.6, 12.6, 7), (-10.6, 12.6, 7)], 0, roof)
    m.quad([(10.6, -0.6, 7), (10.6, 12.6, 7), (10.6, 6, 10.5)], 0, rib)                                   # gable +X
    m.quad([(-10.6, 12.6, 7), (-10.6, -0.6, 7), (-10.6, 6, 10.5)], 0, rib)                                # gable -X
    lx, ly = 25.0, 12.0                                                                                    # lighthouse
    for k in range(6): r = 2.6 - k * 0.25; m.prism(_octo(lx, ly, r), k * 4 + 0.12, (k + 1) * 4 + 0.12, 0, (body if k % 2 == 0 else rib), ao="bot")
    m.prism(_octo(lx, ly, 1.8), 24.12, 27, 1, bottom=True); m.prism(_octo(lx, ly, 2.2), 27, 28, 0, roof); m.prism(_octo(lx, ly, 0.6), 28, 30, 0, steel)
    cx, cy = -21.0, -20.0                                                                                  # dock crane on the west pier
    for sx in (-1.6, 1.6):
        for sy in (-1.6, 1.6): m.box(cx + sx - 0.25, cy + sy - 0.25, 0.8, cx + sx + 0.25, cy + sy + 0.25, 14, col=steel)
    m.box(cx - 2, cy - 2, 14, cx + 2, cy + 2, 16, col=steel); m.box(cx - 0.5, cy - 14, 15.4, cx + 0.5, cy + 4, 16.4, col=rib)
    m.box(cx - 0.6, cy - 12.6, 13.6, cx + 0.6, cy - 11.4, 15.4, col=steel); m.box(cx - 0.3, cy - 12.3, 13.4, cx + 0.3, cy - 11.7, 13.6, mat=1)
    for k in range(8):                                                                                     # quay lamps
        x = -26 + k * 7.4; m.box(x - 0.15, -5.6, 0.12, x + 0.15, -5.3, 3.4, col=steel); m.box(x - 0.3, -5.7, 3.4, x + 0.3, -5.2, 3.7, mat=1)
    ob = _done(m, name, coll, em); walkin_hooks(coll, ob, "ocean_harbor", 0, 6, D2, "storefront-l", 20, 12)
    return ob, dict(footprint=[56, 62], height=30)


GROUP_A = {"desert": build_desert_terminal, "arctic": build_arctic_vault, "void": build_void_station, "ocean": build_harbor_line}
