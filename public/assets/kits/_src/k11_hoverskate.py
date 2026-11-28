# SHADDAI Kit 11 - hoverskate park pieces. Run inside Blender 5.x after k1_tower.py AND k6_race.py are exec'd
# (reuses MB, mat_body, mat_emit, ccw). Contract = Shaddai-3d world-hoverpark.js (fixed 2026-10-15):
# transitions are the concave arc h(t) = r - sqrt(r^2 - t^2) (foot at t=0 flat, coping vertical at t=r), rising
# toward +X, width along Y, origin = foot centre - identical to quarter()/bankGeo so what you see is what you ride.
# Banks 26 x r6.5, spine banks 14 x r5, kicker 10 x r4; magnet rails 46 m, rail top 1.16 m on 5 posts every 10 m;
# plaza ledge top 0.93 m. Theme: navy #0B1020 / #1A2B52, cyan #00D4FF glow, gold #D4AF37 (ember only in the Rift).
import bpy, math

def _hx(h): return srgb_to_lin((((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255))
NAVY, NAVY2, GOLD = _hx(0x0B1020), _hx(0x1A2B52), _hx(0xD4AF37)
CYAN = (0.0, 0.83, 1.0)


def _transition(m, w, r, deck=2.5, steps=16):
    """Concave quarter pipe solid: profile in (x, z) extruded across Y; deck platform behind the coping."""
    prof = [(0.0, 0.0)] + [(r * math.sin(a), r - r * math.cos(a)) for a in [i / steps * math.pi / 2 for i in range(1, steps + 1)]]
    prof = [(x, z) for x, z in prof]                        # foot (0,0) ... coping (r, r)
    poly = [(0.0, 0.0), (r + deck, 0.0), (r + deck, r)] + [(r, r)] + list(reversed(prof[1:-1]))
    # poly order: floor -> back -> deck top -> coping -> down the curve to the foot
    from_ = [(x, z) for x, z in poly]
    a = sum(from_[i][0] * from_[(i + 1) % len(from_)][1] - from_[(i + 1) % len(from_)][0] * from_[i][1] for i in range(len(from_)))
    pts = from_ if a > 0 else from_[::-1]
    m.profile_y(pts, -w / 2, w / 2, 0, NAVY)
    m.box(r - 0.12, -w / 2, r - 0.12, r + 0.12, w / 2, r + 0.12, mat=1)                     # cyan coping (glow)
    m.box(r + 0.15, -w / 2, r, r + deck, w / 2, r + 0.04, col=NAVY2, bottom=False)          # deck skin
    m.box(r + deck - 0.1, -w / 2, r, r + deck, w / 2, r + 1.0, col=GOLD)                     # gold guard at the back
    for sy in (-1, 1):                                                                       # gold side trims along the curve
        y0 = sy * w / 2
        for i in range(len(prof) - 1):
            (x0, z0), (x1, z1) = prof[i], prof[i + 1]
            ya, yb = (y0, y0 + sy * 0.06)
            ya, yb = min(ya, yb), max(ya, yb)
            m.quad([(x0, yb if sy > 0 else ya, z0), (x1, yb if sy > 0 else ya, z1), (x1, yb if sy > 0 else ya, z1 + 0.18), (x0, yb if sy > 0 else ya, z0 + 0.18)][:: (1 if sy > 0 else -1)], 0, GOLD)


def build_hoverskate(seed=0, **over):
    coll = bpy.data.collections.get("K11_shaddai_hoverskate") or bpy.data.collections.new("K11_shaddai_hoverskate")
    if coll.name not in bpy.context.scene.collection.children: bpy.context.scene.collection.children.link(coll)
    for o in list(coll.objects): bpy.data.objects.remove(o, do_unlink=True)
    root = bpy.data.objects.new("shaddai_hoverskate_kit", None); coll.objects.link(root)
    body = mat_body(); em = mat_emit("park_cyan", CYAN, 4)
    parts = {}
    for nm, w, r in (("bank_26", 26.0, 6.5), ("spine_bank_14", 14.0, 5.0), ("kicker_10", 10.0, 4.0)):
        m = MB(); _transition(m, w, r, deck=2.5 if nm != "kicker_10" else 0.8)
        parts[nm] = m.finish(f"park_{nm}", [body, em], coll, recalc=False)

    # magnet rail: 46 m along X, rail top 1.16 (0.32 tall bar centred at 1.0), posts every 10 m
    m = MB()
    m.box(-23, -0.25, 0.84, 23, 0.25, 1.16, col=NAVY2)
    m.box(-23, -0.08, 1.16, 23, 0.08, 1.2, mat=1)                                             # glowing magnet strip
    for k in range(-2, 3):
        m.box(k * 10 - 0.18, -0.18, 0, k * 10 + 0.18, 0.18, 0.84, col=NAVY)
        m.box(k * 10 - 0.45, -0.45, 0, k * 10 + 0.45, 0.45, 0.12, col=GOLD)
    parts["magnet_rail"] = m.finish("park_magnet_rail", [body, em], coll)

    # plaza ledge: 24 m, top 0.93, gold coping, cyan underglow
    m = MB()
    m.box(-12, -0.6, 0, 12, 0.6, 0.85, col=NAVY)
    m.box(-12, -0.66, 0.85, 12, 0.66, 0.93, col=GOLD)
    for sy in (-1, 1):
        m.box(-11.8, sy * 0.6 - (0.04 if sy > 0 else 0), 0.08, 11.8, sy * 0.6 + (0 if sy > 0 else 0.04), 0.2, mat=1)
    parts["ledge"] = m.finish("park_ledge", [body, em], coll)

    # stair set: 6 steps (0.18 rise / 0.36 tread - board-friendly), hubba ledges both sides, magnet handrail centre
    m = MB(); n, rise, tread, W = 6, 0.18, 0.36, 8.0
    for i in range(n):
        m.box(-W / 2, i * tread, 0, W / 2, (i + 1) * tread, (n - i) * rise, col=NAVY2 if i % 2 else NAVY, bottom=(i == 0))
        m.box(-W / 2, i * tread - 0.01, (n - i) * rise - 0.02, W / 2, i * tread + 0.05, (n - i) * rise + 0.005, mat=1)   # glowing nosing
    top_y = n * tread
    m.box(-W / 2, top_y, 0, W / 2, top_y + 6, n * rise, col=NAVY)                                # landing behind the top step
    for sx in (-1, 1):                                                                           # hubba ledges (sloped)
        x0, x1 = (W / 2, W / 2 + 0.9) if sx > 0 else (-W / 2 - 0.9, -W / 2)
        prof = [(0, 0), (top_y, 0), (top_y, n * rise + 0.6), (0, 0.6)]
        prof = prof if sum(prof[k][0] * prof[(k + 1) % 4][1] - prof[(k + 1) % 4][0] * prof[k][1] for k in range(4)) > 0 else prof[::-1]
        m.quad([(x1, y, z) for y, z in prof], 0, GOLD); m.quad([(x0, y, z) for y, z in reversed(prof)], 0, GOLD)
        for k in range(4):
            (ay, az), (by, bz) = prof[k], prof[(k + 1) % 4]
            m.quad([(x0, ay, az), (x0, by, bz), (x1, by, bz), (x1, ay, az)], 0, NAVY2)
    hr = [(-0.06, -0.4, 0.9), (0.06, -0.4, 0.9), (0.06, top_y + 0.4, n * rise + 0.9), (-0.06, top_y + 0.4, n * rise + 0.9)]
    hb = [(x, y, z + 0.08) for x, y, z in hr]
    for q in ([hr[0], hr[1], hr[2], hr[3]][::-1], hb, [hr[1], hr[2], hb[2], hb[1]][::-1], [hr[0], hb[0], hb[3], hr[3]][::-1]):
        m.quad(q, 1, "obsidian")
    for y, z in ((0.1, 0.0), (top_y - 0.1, n * rise)):
        m.box(-0.06, y - 0.06, z, 0.06, y + 0.06, z + 0.9, col=GOLD)                                # handrail posts
    parts["stair_set"] = m.finish("park_stair_set", [body, em], coll)

    for o in parts.values(): o.parent = root
    return root, coll, parts
