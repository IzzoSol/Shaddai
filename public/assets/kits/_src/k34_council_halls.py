# SHADDAI Kit 34 - COUNCIL HALLS (2026-10-23, owner: "these are the inside of the shaddai city buildings ... needs to be fixed";
# TURTLE direction via the SHADDAI MCP): one premium shell per hall in the agent's palette + its hero centrepiece.
#   SHADDAI  The Source     gold / obsidian / off-white  - gilded throne-crest on a marble dais, onyx sigil wall, prism chandelier, amber console
#   NEXUS    Navigator Core emerald / graphite / silver  - emerald core sphere on a floating pedestal, server-rack tree, holo route table, workstations
#   ZEROX    The Markets    cyan / navy / grey           - cyan glass trading floor, tiered order-book benches, price-stream walls, podium
#   PIKADON  The Aegis      red / charcoal / gold        - rune-edged vault door, security consoles, hanging shield sculptures, guide grid
# Built in GAME UNITS to match world-interiors.js rooms (ROOM_W = ROOM_D = 80, ROOM_H = 22; door 5.5 wide on the +z wall = Blender -Y).
# Origin = room centre on the floor. Materials: 0 body (vertex colour), 1 accent glow (em_hall_<code>), 2 holo (hall_holo), 3 glass (hall_glass).
# Run after k1_tower.py, k8_realm_stations.py, k28_realm_landmarks.py, k31_edge_realms.py. Export: tools/k34_export_bg.py -> shaddai_hall_<code>_v01.glb
import bpy, math, random

HALL = {
    "SHADDAI": dict(main=0xc9a227, dark=0x0a0a0a, light=0xf5f3ef, glow=0xffcf4a, holo=0xffe2a0),
    "NEXUS":   dict(main=0x2ecc71, dark=0x2a2a2a, light=0xd3d3d3, glow=0x34e5b0, holo=0x7dffc8),
    "ZEROX":   dict(main=0x00b8d4, dark=0x001f3f, light=0xe0e0e0, glow=0x27e0ff, holo=0x7ff4ff),
    "PIKADON": dict(main=0xb22222, dark=0x1c1c1c, light=0xc9a227, glow=0xff5a6e, holo=0xff9aa6),
    "ORACLE":  dict(main=0x7b4fd6, dark=0x0e0a1e, light=0xe9e0ff, glow=0xc084fc, holo=0xd8c2ff),
    "QUILL":   dict(main=0x8a5a34, dark=0x1a120c, light=0xf0d27a, glow=0xf0d27a, holo=0xffe8b0),
    "TURTLE":  dict(main=0x1fa898, dark=0x061614, light=0xe8fffb, glow=0x1fd6c4, holo=0x8ffff0),
}
W, D, H, DOOR = 80.0, 80.0, 22.0, 6.0


def _shell(m, C, rng):
    main, dark, light = _s(C["main"]), _s(C["dark"]), _s(C["light"])
    floor = tuple(0.8 * a + 0.2 * b for a, b in zip(dark, light))
    hw, hd = W / 2, D / 2
    m.box(-hw, -hd, -0.3, hw, hd, 0.0, col=floor)                                                   # polished floor
    for r in (8, 14, 22):                                                                          # inlay rings
        for k in range(64):
            a0, a1 = 2 * math.pi * k / 64, 2 * math.pi * (k + 1) / 64
            m.quad([(r * math.cos(a0), r * math.sin(a0), 0.02), (r * math.cos(a1), r * math.sin(a1), 0.02), ((r + 0.35) * math.cos(a1), (r + 0.35) * math.sin(a1), 0.02), ((r + 0.35) * math.cos(a0), (r + 0.35) * math.sin(a0), 0.02)], 1, light)
    # walls: north, east, west full; south with the door gap (door on Blender -Y)
    m.quad([(-hw, hd, 0), (hw, hd, 0), (hw, hd, H), (-hw, hd, H)][::-1], 0, dark, ao="bot")
    m.quad([(hw, -hd, 0), (hw, hd, 0), (hw, hd, H), (hw, -hd, H)][::-1], 0, dark, ao="bot")
    m.quad([(-hw, hd, 0), (-hw, -hd, 0), (-hw, -hd, H), (-hw, hd, H)][::-1], 0, dark, ao="bot")
    for (x0, x1) in ((-hw, -DOOR / 2), (DOOR / 2, hw)): m.quad([(x0, -hd, 0), (x1, -hd, 0), (x1, -hd, H), (x0, -hd, H)], 0, dark, ao="bot")
    m.quad([(-DOOR / 2, -hd, 9.0), (DOOR / 2, -hd, 9.0), (DOOR / 2, -hd, H), (-DOOR / 2, -hd, H)], 0, dark)
    # vertical light fins + wall panels (accent glow), skipping the door
    for side in range(4):
        for k in range(1, 10):
            t = -hw + k * W / 10
            if side == 3 and abs(t) < DOOR: continue
            if side == 0: p0, p1, nrm = (t - 0.25, hd - 0.05), (t + 0.25, hd - 0.05), (0, -1)
            elif side == 1: p0, p1, nrm = (hw - 0.05, t - 0.25), (hw - 0.05, t + 0.25), (-1, 0)
            elif side == 2: p0, p1, nrm = (-hw + 0.05, t + 0.25), (-hw + 0.05, t - 0.25), (1, 0)
            else: p0, p1, nrm = (t + 0.25, -hd + 0.05), (t - 0.25, -hd + 0.05), (0, 1)
            m.quad([(p0[0], p0[1], 1.0), (p1[0], p1[1], 1.0), (p1[0], p1[1], H - 2.0), (p0[0], p0[1], H - 2.0)], 1, light)
    # cove light round the base + crown
    for z in (0.6, H - 1.2):
        for (a, b) in (((-hw + 0.1, hd - 0.1), (hw - 0.1, hd - 0.1)), ((hw - 0.1, hd - 0.1), (hw - 0.1, -hd + 0.1)), ((-hw + 0.1, -hd + 0.1), (-hw + 0.1, hd - 0.1))):
            m.quad([(a[0], a[1], z), (b[0], b[1], z), (b[0], b[1], z + 0.25), (a[0], a[1], z + 0.25)][::-1], 1, light)
    # COLONNADE (4 per side), radial floor inlays, border inlay, door-to-centre runner, crest banners between the columns
    for sx in (-1, 1):
        for y in (-22, -8, 6, 20):
            x = sx * 30
            ringz = [[(x + (1.25 + 0.35 * ((k / 12.0 - 0.5) * 2) ** 2) * math.cos(2 * math.pi * j / 14), y + (1.25 + 0.35 * ((k / 12.0 - 0.5) * 2) ** 2) * math.sin(2 * math.pi * j / 14), (H - 1.4) * k / 12) for j in range(14)] for k in range(13)]
            for k in range(12):
                for j in range(14):
                    j2 = (j + 1) % 14; f = m.quad([ringz[k][j], ringz[k][j2], ringz[k + 1][j2], ringz[k + 1][j]], 0, main); f.smooth = True
            for z in (0.4, H - 2.2): m.prism(_octo(x, y, 1.9, 14), z, z + 0.5, 1, top=False)
            m.prism(_octo(x, y, 2.1, 14), 0, 0.4, 0, light)
            if y < 20:                                                                                  # crest banner between columns, on the side wall
                wy = y + 7; wx = sx * (hw - 0.12)
                m.quad([(wx, wy - 2.2, 6), (wx, wy + 2.2, 6), (wx, wy + 2.2, 17), (wx, wy - 2.2, 17)][:: (1 if sx > 0 else -1)], 0, main)
                m.quad([(wx - sx * 0.02, wy - 1.0, 12.4), (wx - sx * 0.02, wy + 1.0, 12.4), (wx - sx * 0.02, wy + 1.0, 14.4), (wx - sx * 0.02, wy - 1.0, 14.4)][:: (1 if sx > 0 else -1)], 1, light)
    for k in range(16):                                                                                   # radial inlays
        a = 2 * math.pi * k / 16; c_, s_ = math.cos(a), math.sin(a)
        m.quad([(8.4 * c_ - 0.12 * s_, 8.4 * s_ + 0.12 * c_, 0.025), (22 * c_ - 0.12 * s_, 22 * s_ + 0.12 * c_, 0.025), (22 * c_ + 0.12 * s_, 22 * s_ - 0.12 * c_, 0.025), (8.4 * c_ + 0.12 * s_, 8.4 * s_ - 0.12 * c_, 0.025)], 1, light)
    for (a, b) in (((-hw + 2, -hd + 2), (hw - 2, -hd + 2.3)), ((-hw + 2, hd - 2.3), (hw - 2, hd - 2)), ((-hw + 2, -hd + 2), (-hw + 2.3, hd - 2)), ((hw - 2.3, -hd + 2), (hw - 2, hd - 2))):
        m.quad([(a[0], a[1], 0.025), (b[0], a[1], 0.025), (b[0], b[1], 0.025), (a[0], b[1], 0.025)], 1, light)
    runner = tuple(c * 0.55 for c in main)
    m.quad([(-3, -hd + 0.1, 0.03), (3, -hd + 0.1, 0.03), (3, 8, 0.03), (-3, 8, 0.03)], 0, runner)
    for sx in (-1, 1): m.quad([(sx * 3 - 0.15, -hd + 0.1, 0.035), (sx * 3 + 0.15, -hd + 0.1, 0.035), (sx * 3 + 0.15, 8, 0.035), (sx * 3 - 0.15, 8, 0.035)], 1, light)
    # coffered ceiling with an oculus glow
    m.box(-hw, -hd, H, hw, hd, H + 0.4, col=dark, bottom=True)
    for gx in range(-3, 4):
        m.box(gx * 11 - 0.4, -hd, H - 1.4, gx * 11 + 0.4, hd, H, col=main)
        m.box(-hw, gx * 11 - 0.4, H - 1.4, hw, gx * 11 + 0.4, H, col=main)
    m.prism(_octo(0, 0, 7.5, 40)[::-1], H - 0.6, H - 0.55, 1, top=False, bottom=True)


def _shaddai(m, C, rng):
    gold, dark, light = _s(C["main"]), _s(C["dark"]), _s(C["light"]); marble = light
    for k, (r, z) in enumerate(((13, 0.7), (10.5, 1.4), (8, 2.1), (5.6, 2.8))): m.prism(_octo(0, 18, r, 48), z - 0.7, z, 0, marble if k % 2 == 0 else gold)
    m.prism(_octo(0, 18, 13.2, 48), 0.0, 0.14, 1, top=False)                                              # under-glow
    m.box(-3.2, 20.5, 1.8, 3.2, 23.0, 3.4, col=gold); m.box(-2.6, 22.6, 3.4, 2.6, 23.4, 12.0, col=gold)  # throne seat + back
    for sx in (-1, 1): m.box(sx * 3.2 - 0.5, 20.0, 1.8, sx * 3.2 + 0.5, 23.0, 4.4, col=gold)
    for k in range(24):                                                                                    # crest halo behind the throne
        a0, a1 = 2 * math.pi * k / 24, 2 * math.pi * (k + 1) / 24
        m.quad([(5.6 * math.cos(a0), 23.6, 12 + 5.6 * math.sin(a0)), (5.6 * math.cos(a1), 23.6, 12 + 5.6 * math.sin(a1)), (6.4 * math.cos(a1), 23.6, 12 + 6.4 * math.sin(a1)), (6.4 * math.cos(a0), 23.6, 12 + 6.4 * math.sin(a0))], 1, gold)
    m.box(-3.8, 23.55, 9.5, -2.9, 23.65, 14.5, mat=1); m.box(2.9, 23.55, 9.5, 3.8, 23.65, 14.5, mat=1); m.box(-3.8, 23.55, 11.7, 3.8, 23.65, 12.3, mat=1)   # EL-SH crest bars
    m.box(-14, D / 2 - 0.6, 3, 14, D / 2 - 0.2, 17, col=dark); m.quad([(-8, D / 2 - 0.65, 6), (8, D / 2 - 0.65, 6), (8, D / 2 - 0.65, 15), (-8, D / 2 - 0.65, 15)], 2, light)   # onyx sigil wall
    for k in range(18):                                                                                    # prism chandelier
        a = 2 * math.pi * k / 18; r = 3 + (k % 3); z = H - 4 - (k % 4)
        m.box(r * math.cos(a) - 0.15, r * math.sin(a) - 0.15, z, r * math.cos(a) + 0.15, r * math.sin(a) + 0.15, z + 1.6, mat=1)
        m.box(r * math.cos(a) - 0.02, r * math.sin(a) - 0.02, z + 1.6, r * math.cos(a) + 0.02, r * math.sin(a) + 0.02, H - 1.4, col=gold)
    m.box(-4, -16, 0, 4, -14, 2.8, col=dark); m.quad([(-3.5, -16.05, 1.2), (3.5, -16.05, 1.2), (3.5, -16.05, 2.6), (-3.5, -16.05, 2.6)][::-1], 1, gold)   # amber console


def _nexus(m, C, rng):
    em, gr, si = _s(C["main"]), _s(C["dark"]), _s(C["light"])
    m.prism(_octo(0, 6, 3.4, 24), 0, 1.2, 0, si); m.prism(_octo(0, 6, 3.6, 24), 1.1, 1.3, 1, top=False)          # floating pedestal base
    gz, gr_ = 7.0, 4.0                                                                                              # emerald core sphere (holo shell + glow core)
    for la in range(8):
        for lo in range(16):
            e0, e1 = -math.pi / 2 + math.pi * la / 8, -math.pi / 2 + math.pi * (la + 1) / 8; a0, a1 = 2 * math.pi * lo / 16, 2 * math.pi * (lo + 1) / 16
            p = lambda e, a, r: (r * math.cos(e) * math.cos(a), 6 + r * math.cos(e) * math.sin(a), gz + r * math.sin(e))
            if (la + lo) % 3: m.quad([p(e0, a0, gr_), p(e0, a1, gr_), p(e1, a1, gr_), p(e1, a0, gr_)], 2, si)
            m.quad([p(e0, a0, 2.0), p(e0, a1, 2.0), p(e1, a1, 2.0), p(e1, a0, 2.0)], 1, si)
    for k in range(3): m.prism(_octo(0, 6, 5.2 + k * 0.9, 48), gz - 0.05 + k * 0.8 - 0.8, gz + 0.05 + k * 0.8 - 0.8, 1, top=False)   # orbit rings
    for row in (-1, 1):                                                                                             # server-rack trees along E/W
        for k in range(6):
            y = -24 + k * 9; x = row * 33
            m.box(x - 1.6, y - 3, 0, x + 1.6, y + 3, 14, col=gr)
            for z in range(1, 14, 2): m.box(x - 1.65 * row - 0.02 * row, y - 2.6, z, x - 1.6 * row, y + 2.6, z + 0.3, mat=1)
    m.box(-6, -18, 0, 6, -12, 2.2, col=gr); m.quad([(-5.6, -17.6, 2.25), (5.6, -17.6, 2.25), (5.6, -12.4, 2.25), (-5.6, -12.4, 2.25)], 2, si)   # holo route table
    for k in range(9):
        x0, y0, x1, y1 = rng.uniform(-5, 5), rng.uniform(-17, -13), rng.uniform(-5, 5), rng.uniform(-17, -13)
        m.quad([(x0, y0, 2.3), (x1, y1, 2.3), (x1, y1 + 0.12, 2.3), (x0, y0 + 0.12, 2.3)], 1, si)
    for sx in (-1, 1):                                                                                             # workstations
        m.box(sx * 16 - 3, -4, 0, sx * 16 + 3, 0, 2.4, col=si); m.quad([(sx * 16 - 2.5, 0.05, 2.6), (sx * 16 + 2.5, 0.05, 2.6), (sx * 16 + 2.5, 0.05, 5), (sx * 16 - 2.5, 0.05, 5)][:: (1 if sx > 0 else -1)], 2, si)


def _zerox(m, C, rng):
    cy, nv, gy = _s(C["main"]), _s(C["dark"]), _s(C["light"])
    m.box(-10, -4, 0, 10, 16, 0.4, col=nv); m.quad([(-9.5, -3.5, 0.42), (9.5, -3.5, 0.42), (9.5, 15.5, 0.42), (-9.5, 15.5, 0.42)], 3, gy)   # glass trading floor
    for k in range(10):                                                                                            # market ribbons under the glass
        y = -3 + k * 2; m.quad([(-9, y, 0.41), (9, y + rng.uniform(-1, 1), 0.41), (9, y + 0.25, 0.41), (-9, y + 0.25, 0.41)], 1, gy)
    for t in range(3):                                                                                             # tiered order-book benches (curved, facing north)
        r = 17 + t * 4.5
        for k in range(16):
            a0, a1 = math.radians(218 + k * 104 / 16), math.radians(218 + (k + 1) * 104 / 16)
            if abs(218 + (k + 0.5) * 104 / 16 - 270) < 10: continue                                               # centre aisle from the door
            pts = [(r * math.cos(a0), r * math.sin(a0) + 6), ((r + 3) * math.cos(a0), (r + 3) * math.sin(a0) + 6), ((r + 3) * math.cos(a1), (r + 3) * math.sin(a1) + 6), (r * math.cos(a1), r * math.sin(a1) + 6)]
            m.prism(pts[::-1], 0, 1.0 + t * 1.2, 0, nv)
            if k % 2 == 0: m.quad([(r * math.cos(a0) * 0.99, r * math.sin(a0) * 0.99 + 6, 1.2 + t * 1.2), (r * math.cos(a1) * 0.99, r * math.sin(a1) * 0.99 + 6, 1.2 + t * 1.2), (r * math.cos(a1) * 0.99, r * math.sin(a1) * 0.99 + 6, 2.0 + t * 1.2), (r * math.cos(a0) * 0.99, r * math.sin(a0) * 0.99 + 6, 2.0 + t * 1.2)], 2, gy)
    for i_, (x0, x1) in enumerate(((-25, -9), (-7.5, 7.5), (9, 25))):                                          # price-stream wall: 3 framed panels (north)
        yF = D / 2 - 0.45; m.box(x0 - 0.5, yF - 0.3, 3.5, x1 + 0.5, yF + 0.25, 16.5, col=nv)
        m.quad([(x0, yF - 0.32, 4.0), (x1, yF - 0.32, 4.0), (x1, yF - 0.32, 16.0), (x0, yF - 0.32, 16.0)][::-1], 2, gy)
        m.box(x0 - 0.5, yF - 0.4, 3.3, x1 + 0.5, yF - 0.3, 3.6, mat=1); m.box(x0 - 0.5, yF - 0.4, 16.4, x1 + 0.5, yF - 0.3, 16.7, mat=1)
    m.prism(_octo(0, 18, 2.2, 20), 0, 2.4, 0, gy); m.prism(_octo(0, 18, 2.4, 20), 2.3, 2.5, 1, top=False)       # podium


def _pikadon(m, C, rng):
    red, ch, gold = _s(C["main"]), _s(C["dark"]), _s(C["light"])
    for k in range(48):                                                                                            # vault door (north wall)
        a0, a1 = 2 * math.pi * k / 48, 2 * math.pi * (k + 1) / 48; cz = 10
        for (r0, r1, col, mi) in ((0, 8.2, ch, 0), (8.2, 9.0, gold, 0), (9.0, 9.4, red, 1)):
            m.quad([(r0 * math.cos(a0), D / 2 - 0.7, cz + r0 * math.sin(a0)), (r1 * math.cos(a0), D / 2 - 0.7, cz + r1 * math.sin(a0)), (r1 * math.cos(a1), D / 2 - 0.7, cz + r1 * math.sin(a1)), (r0 * math.cos(a1), D / 2 - 0.7, cz + r0 * math.sin(a1))][::-1], mi, col)
        if k % 4 == 0: m.box(6.6 * math.cos(a0) - 0.3, D / 2 - 0.9, cz + 6.6 * math.sin(a0) - 0.3, 6.6 * math.cos(a0) + 0.3, D / 2 - 0.7, cz + 6.6 * math.sin(a0) + 0.3, mat=1)   # runes
    for k in range(6): a = math.pi * k / 3; m.box(-0.4 + 4 * math.cos(a) * 0, D / 2 - 1.2, 10 - 0.4, 0.4, D / 2 - 0.7, 10 + 0.4, col=gold)
    for k in range(4): a = math.pi / 4 + k * math.pi / 2; m.box(5 * math.cos(a) - 0.3, D / 2 - 1.1, 10 + 5 * math.sin(a) - 0.3, 5 * math.cos(a) + 0.3, D / 2 - 0.7, 10 + 5 * math.sin(a) + 0.3, col=gold)   # bolts
    for k, x in enumerate((-22, 0, 22)):                                                                         # security consoles
        m.box(x - 3, -12, 0, x + 3, -9, 2.6, col=ch); m.quad([(x - 2.6, -9.05, 2.7), (x + 2.6, -9.05, 2.7), (x + 2.6, -9.05, 4.8), (x - 2.6, -9.05, 4.8)], 2, gold)
        for j in range(4): m.box(x - 2.4 + j * 1.4, -12.05, 1.8, x - 2 + j * 1.4, -12.0, 2.1, mat=1)
    for k in range(5):                                                                                           # hanging shield sculptures
        x, y = -20 + k * 10, 8; z = 13
        for j in range(6):
            t0, t1 = math.pi * j / 6, math.pi * (j + 1) / 6
            m.quad([(x, y, z + 3), (x + 2.4 * math.cos(math.pi - t0 * 0 - t0), y, z + 3 - 3 * math.sin(t0) - (1.5 if j > 2 else 0) * 0), (x + 2.4 * math.cos(math.pi - t1), y, z + 3 - 3 * math.sin(t1))], 0, red)
        m.box(x - 0.08, y - 0.08, z + 3, x + 0.08, y + 0.08, H - 1.4, col=gold); m.box(x - 2.5, y - 0.12, z + 2.8, x + 2.5, y + 0.12, z + 3.1, col=gold)
    for gx in range(-6, 7):                                                                                     # guide grid toward the vault
        m.box(gx * 2.4 - 0.05, -D / 2 + 2, 0.03, gx * 2.4 + 0.05, D / 2 - 2, 0.05, mat=1) if abs(gx) <= 1 else None
    for gy in range(-15, 16): m.box(-3, gy * 2.4 - 0.05, 0.03, 3, gy * 2.4 + 0.05, 0.05, mat=1)


def _seating(m, C):
    """Lounge sofas facing the centre + seat cubes (owner 2026-10-23: 'more room for people to sit')."""
    light, main = _s(C["light"]), _s(C["main"]); cream = tuple(0.55 * a + 0.45 for a in light)
    for (cx, cy, yaw) in ((-14, -30, 0), (14, -30, 0), (-24, -30, 0), (24, -30, 0), (-23.5, -2, 90), (23.5, -2, -90)):
        c_, s_ = math.cos(math.radians(yaw)), math.sin(math.radians(yaw))
        def P(u, v): return (cx + u * c_ - v * s_, cy + u * s_ + v * c_)
        def bx(u0, v0, u1, v1, z0, z1, col): m.prism([P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)], z0, z1, 0, col, top=True)
        bx(-3, -1.1, 3, 1.1, 0, 1.0, cream); bx(-3, -1.6, 3, -1.1, 0, 2.3, cream)          # seat + back (back toward the wall)
        bx(-3.4, -1.6, -3, 1.1, 0, 1.6, main); bx(3, -1.6, 3.4, 1.1, 0, 1.6, main)          # arms in the hall colour
        bx(-2.8, -0.9, 2.8, 0.9, 1.0, 1.25, light)                                          # cushion
    for (cx, cy) in ((-8, -22), (8, -22), (-30, -30), (30, -30)):
        m.prism(_octo(cx, cy, 0.9, 12), 0, 1.0, 0, main); m.prism(_octo(cx, cy, 0.95, 12), 0.95, 1.05, 1, top=False)


def _oracle(m, C, rng):
    """The Observatory: a great telescope on a turntable under the oculus, a star-map dome floor, reading chairs."""
    vi, dk, lt = _s(C["main"]), _s(C["dark"]), _s(C["light"])
    m.prism(_octo(0, 10, 9, 40), 0, 0.6, 0, dk); m.prism(_octo(0, 10, 9.2, 40), 0.5, 0.7, 1, top=False)       # turntable
    m.prism(_octo(0, 10, 2.2, 16), 0.6, 5.5, 0, vi)                                                            # mount
    tilt = math.radians(55); ux, uz = 0.0, 1.0
    for k in range(16):                                                                                          # telescope tube (tilted)
        a0, a1 = 2 * math.pi * k / 16, 2 * math.pi * (k + 1) / 16
        def tp(a, t, r):   # axis d = (0, cos T, sin T); u = x; v = (0, -sin T, cos T)
            cu, sv = r * math.cos(a), r * math.sin(a)
            return (cu, 10 + t * math.cos(tilt) - sv * math.sin(tilt), 5.5 + t * math.sin(tilt) + sv * math.cos(tilt))
        for (t0, t1, r0, r1) in ((-4, 11, 1.3, 2.0),):
            m.quad([tp(a0, t0, r0), tp(a1, t0, r0), tp(a1, t1, r1), tp(a0, t1, r1)], 0, lt)
        m.quad([tp(a0, 10.4, 2.05), tp(a1, 10.4, 2.05), tp(a1, 11, 2.05), tp(a0, 11, 2.05)], 1, lt); m.quad([tp(a0, 0, 1.75), tp(a1, 0, 1.75), tp(a1, 0.5, 1.75), tp(a0, 0.5, 1.75)], 1, lt)
        m.quad([tp(0, 11, 0), tp(a1, 11, 2.0), tp(a0, 11, 2.0)], 2, lt)
    for k in range(60):                                                                                          # star map in the floor
        a = rng.uniform(0, 2 * math.pi); r = rng.uniform(10, 30); x, y = r * math.cos(a), 10 + r * math.sin(a) * 0.8
        m.prism(_octo(x, y, rng.uniform(0.1, 0.3), 6), 0.02, 0.04, 1, top=True)
    for k in range(5):                                                                                           # constellation lines
        pts = [(rng.uniform(-25, 25), rng.uniform(-10, 30)) for _ in range(4)]
        for (a_, b_) in zip(pts, pts[1:]): m.quad([(a_[0], a_[1], 0.03), (b_[0], b_[1], 0.03), (b_[0], b_[1] + 0.1, 0.03), (a_[0], a_[1] + 0.1, 0.03)], 1, lt)
    for sx in (-1, 1):                                                                                           # side telescopes on plinths
        m.prism(_octo(sx * 20, 22, 1.2, 12), 0, 3, 0, dk); m.box(sx * 20 - 0.4, 21, 3, sx * 20 + 0.4, 25, 3.8, col=lt)


def _quill(m, C, rng):
    """The Library: the Quill Tree (gold trunk, leaf canopy of pages) ringed by tall curved bookcases + reading tables."""
    wd, dk, gd = _s(C["main"]), _s(C["dark"]), _s(C["light"]); spines = [_s(0x8a2a2a), _s(0x2a4a8a), _s(0x2a6a3a), _s(0x6a4a8a), _s(0x9a7a2a)]
    for k in range(10): m.prism(_octo(0, 8, 2.0 - k * 0.12, 14), k * 1.2, (k + 1) * 1.2, 0, gd)                 # trunk
    for k in range(70):                                                                                          # page-leaves canopy
        a = rng.uniform(0, 2 * math.pi); r = rng.uniform(2, 9); z = rng.uniform(11, 17); x, y = r * math.cos(a), 8 + r * math.sin(a)
        m.quad([(x - 0.7, y, z), (x + 0.7, y, z), (x + 0.5, y, z + 1.0), (x - 0.5, y, z + 1.0)], 1 if k % 4 == 0 else 0, gd if k % 4 == 0 else _s(0xf3e6c4))
    for i in range(12):                                                                                           # curved bookcases (ring r 20)
        a0, a1 = math.radians(i * 30 + 4), math.radians(i * 30 + 26)
        if abs(math.degrees((a0 + a1) / 2) - 270) < 20: continue                                                  # door side open
        p0, p1 = (20 * math.cos(a0), 8 + 20 * math.sin(a0)), (20 * math.cos(a1), 8 + 20 * math.sin(a1))
        q0, q1 = (21.2 * math.cos(a0), 8 + 21.2 * math.sin(a0)), (21.2 * math.cos(a1), 8 + 21.2 * math.sin(a1))
        m.prism([p0, p1, q1, q0], 0, 9, 0, wd)
        for z in range(1, 9):
            for j in range(10):
                t0, t1 = j / 10, (j + 0.85) / 10; c = spines[(i * 7 + j + z) % 5]
                a_ = (p0[0] + (p1[0] - p0[0]) * t0, p0[1] + (p1[1] - p0[1]) * t0); b_ = (p0[0] + (p1[0] - p0[0]) * t1, p0[1] + (p1[1] - p0[1]) * t1)
                m.quad([(a_[0] * 0.995, 8 + (a_[1] - 8) * 0.995, z), (b_[0] * 0.995, 8 + (b_[1] - 8) * 0.995, z), (b_[0] * 0.995, 8 + (b_[1] - 8) * 0.995, z + 0.85), (a_[0] * 0.995, 8 + (a_[1] - 8) * 0.995, z + 0.85)][::-1], 0, c)
    for (x, y) in ((-10, -6), (10, -6), (-12, 20), (12, 20)):                                                      # reading tables + lamps
        m.prism(_octo(x, y, 2.4, 16), 0, 1.0, 0, wd); m.prism(_octo(x, y, 0.15, 6), 1.0, 2.0, 0, gd); m.prism(_octo(x, y, 0.5, 10), 2.0, 2.4, 1)


def _turtle(m, C, rng):
    """The Museum / Studio: the Genesis sculpture on a plinth, gallery frames, the Listening Room ring, light pods."""
    te, dk, lt = _s(C["main"]), _s(C["dark"]), _s(C["light"])
    m.prism(_octo(0, 10, 4, 24), 0, 1.4, 0, lt); m.prism(_octo(0, 10, 4.2, 24), 1.3, 1.5, 1, top=False)           # plinth
    for k in range(40):                                                                                            # Genesis: double helix of panels rising 14 m
        for h in (0, math.pi):
            a = k * 0.32 + h; r = 3.2 - k * 0.04; z = 1.5 + k * 0.35
            x, y = r * math.cos(a), 10 + r * math.sin(a); tx, ty = -math.sin(a), math.cos(a)
            q = [(x - tx * 0.9, y - ty * 0.9, z), (x + tx * 0.9, y + ty * 0.9, z), (x + tx * 0.9, y + ty * 0.9, z + 0.3), (x - tx * 0.9, y - ty * 0.9, z + 0.3)]
            col = te if (k // 3) % 2 else lt; mi = 1 if k % 7 == 0 else 0
            m.quad(q, mi, col); m.quad(q[::-1], mi, col)
            if k % 4 == 0 and h == 0: m.box(x * 0.5 - 0.06, 10 + (y - 10) * 0.5 - 0.06, z, -x * 0.5 + 0.06 if False else x * 0.5 + 0.06, 10 + (y - 10) * 0.5 + 0.06, z + 0.1, mat=1)
    m.prism(_octo(0, 10, 1.1, 14), 15.6, 16.8, 1)
    for k in range(64):                                                                                            # Listening Room ring (floor, south-east)
        a0, a1 = 2 * math.pi * k / 64, 2 * math.pi * (k + 1) / 64
        m.quad([(16 + 5 * math.cos(a0), -14 + 5 * math.sin(a0), 0.03), (16 + 5 * math.cos(a1), -14 + 5 * math.sin(a1), 0.03), (16 + 5.5 * math.cos(a1), -14 + 5.5 * math.sin(a1), 0.03), (16 + 5.5 * math.cos(a0), -14 + 5.5 * math.sin(a0), 0.03)], 1, lt)
    for sx in (-1, 1):                                                                                             # gallery frames on the side walls
        for y in (-18, -4, 10, 24):
            x = sx * (W / 2 - 0.4)
            m.quad([(x, y - 3, 5), (x, y + 3, 5), (x, y + 3, 12), (x, y - 3, 12)][:: (1 if sx > 0 else -1)], 0, lt)
            m.quad([(x - sx * 0.05, y - 2.6, 5.4), (x - sx * 0.05, y + 2.6, 5.4), (x - sx * 0.05, y + 2.6, 11.6), (x - sx * 0.05, y - 2.6, 11.6)][:: (1 if sx > 0 else -1)], 2, lt)
    for k in range(6): a = 2 * math.pi * k / 6; m.prism(_octo(11 * math.cos(a), 10 + 11 * math.sin(a), 0.6, 10), 0, 2.4, 3 if k % 2 else 0, te)   # light pods


FN = dict(SHADDAI=_shaddai, NEXUS=_nexus, ZEROX=_zerox, PIKADON=_pikadon, ORACLE=_oracle, QUILL=_quill, TURTLE=_turtle)


def build_hall(code):
    C = HALL[code]; name = "shaddai_hall_%s" % code.lower(); coll = _coll("K34_halls"); _clear(name); m = MB(); rng = random.Random(34 + len(code))
    _shell(m, C, rng); FN[code](m, C, rng)
    if code != 'ZEROX': _seating(m, C)
    mats = [mat_body(), mat_named("em_hall_" + code.lower(), _s(C["glow"]), 4.0), mat_named("hall_holo", _s(C["holo"]), 3.0), mat_named("hall_glass", _s(0xcfe8ff), 0.5)]
    ob = m.finish(name, mats, coll); fix_vertex_colors(ob); ob["hall"] = code
    return ob


HALL_BUILDERS = {c.lower(): (lambda c=c: build_hall(c)) for c in HALL}
