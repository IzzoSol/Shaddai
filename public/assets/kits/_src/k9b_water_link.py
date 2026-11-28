# SHADDAI Kit 9b - water line link (owner ref: train in arched glass tubes over the reef). Route:
# Harbor Line Station (maglev, deck 9 m) -> coastal ramp descending into the sea wall -> SHORE PORTAL (tube mouth in
# the wall, half under water) -> glass_tube_18m tiles (K9) along the seabed -> REEF DOCK bell at the Reef Station.
# Run after k1_tower.py, k6_race.py, k9_transit.py are exec'd (reuses MB, band, offset_path, ccw, mat_glass, _rails).
# Frame: line runs along Blender Y toward -Y = out to sea; z 0 = sea level unless noted.
import bpy, math

WL = dict(tube_r=4.2, wall_h=6.0, sea_depth=12.0, ramp_len=72.0, deck_h=9.0, dock_r=9.0)


def build_water_link(seed=0, **over):
    P = dict(WL); P.update(over); R = P["tube_r"]
    coll = bpy.data.collections.get("K9b_shaddai_water_link") or bpy.data.collections.new("K9b_shaddai_water_link")
    if coll.name not in bpy.context.scene.collection.children: bpy.context.scene.collection.children.link(coll)
    for o in list(coll.objects): bpy.data.objects.remove(o, do_unlink=True)
    root = bpy.data.objects.new("shaddai_water_link", None); coll.objects.link(root)
    body = mat_body(); em_c = mat_emit("cyan", PAL["cyan"]); em_y = mat_emit("gold", PAL["gold"], 10)
    gold = (0.66, 0.53, 0.17); parts = {}

    # ---------------- shore portal: sea wall (seabed to wall top) with the tube mouth; tube floor at the seabed
    m = MB(); D = P["sea_depth"]; Wt = P["wall_h"]; half = 20.0; T = 4.0
    tz = -D                                                # tube floor level
    ring_c = (0.0, tz + R - 0.6)
    n = 20
    hole = [(ring_c[0] + (R + 0.4) * math.cos(2 * math.pi * k / n), ring_c[1] + (R + 0.4) * math.sin(2 * math.pi * k / n)) for k in range(n)]
    # wall as slabs left/right/above the hole (in xz), extruded along Y (wall thickness T)
    xl = min(p[0] for p in hole); xr = max(p[0] for p in hole); zt = max(p[1] for p in hole)
    m.profile_y([(-half, -D - 1), (xl, -D - 1), (xl, Wt), (-half, Wt)], 0, T, 0, "graphite")
    m.profile_y([(xr, -D - 1), (half, -D - 1), (half, Wt), (xr, Wt)], 0, T, 0, "graphite")
    m.profile_y([(xl, zt), (xr, zt), (xr, Wt), (xl, Wt)], 0, T, 0, "graphite")
    band(m, [(p[0], p[1]) for p in hole], 0.9, -0.3, T + 0.3, 0, gold, closed=True)        # gold portal collar
    band(m, [(p[0] * 0.93, ring_c[1] + (p[1] - ring_c[1]) * 0.93) for p in hole], 0.12, -0.35, -0.25, 1, closed=True)
    m.box(-half, -0.06, -0.25, half, 0.0, 0.05, mat=1)                                    # waterline glow on the sea face
    m.box(-half - 0.4, -0.4, Wt, half + 0.4, T + 0.4, Wt + 0.6, col=gold)                  # coping
    parts["shore_portal"] = m.finish("shore_portal", [body, em_c], coll)

    # ---------------- coastal ramp: maglev deck (10 m) descending from deck_h to the portal's rail level over ramp_len
    m = MB(); L = P["ramp_len"]; z0, z1 = P["deck_h"], tz + 0.2 + 0.0
    steps = 12
    for i in range(steps):
        ya, yb = T + L * i / steps, T + L * (i + 1) / steps                              # inland of the wall (+Y)
        za = z1 + (z0 - z1) * (i / steps); zb = z1 + (z0 - z1) * ((i + 1) / steps)
        prof = [(ya, za - 1.2), (yb, zb - 1.2), (yb, zb), (ya, za)]
        prof = prof if sum(prof[k][0] * prof[(k + 1) % 4][1] - prof[(k + 1) % 4][0] * prof[k][1] for k in range(4)) > 0 else prof[::-1]
        for xa, xb, col in ((-5.0, 5.0, "graphite"),):
            m.quad([(xb, y, z) for y, z in prof], 0, col); m.quad([(xa, y, z) for y, z in reversed(prof)], 0, col)
            for k in range(4):
                (ay, az), (by, bz) = prof[k], prof[(k + 1) % 4]
                m.quad([(xa, ay, az), (xa, by, bz), (xb, by, bz), (xb, ay, az)], 0, col)
        for sx in (-1, 1):                                                                  # side walls (trench below sea level)
            wp = [(ya, za), (yb, zb), (yb, max(zb, 0) + 1.2), (ya, max(za, 0) + 1.2)]
            wp = wp if sum(wp[k][0] * wp[(k + 1) % 4][1] - wp[(k + 1) % 4][0] * wp[k][1] for k in range(4)) > 0 else wp[::-1]
            xa, xb = (5.0, 5.8) if sx > 0 else (-5.8, -5.0)
            m.quad([(xb, y, z) for y, z in wp], 0, "stone"); m.quad([(xa, y, z) for y, z in reversed(wp)], 0, "stone")
            for k in range(4):
                (ay, az), (by, bz) = wp[k], wp[(k + 1) % 4]
                m.quad([(xa, ay, az), (xa, by, bz), (xb, by, bz), (xb, ay, az)], 0, "stone")
    for i in range(steps):                                                                  # single track glow rails
        ya, yb = T + L * i / steps, T + L * (i + 1) / steps
        za = z1 + (z0 - z1) * (i / steps) + 0.02; zb = z1 + (z0 - z1) * ((i + 1) / steps) + 0.02
        for rx in (-0.72, 0.72):
            q = [(rx - 0.13, ya, za), (rx + 0.13, ya, za), (rx + 0.13, yb, zb), (rx - 0.13, yb, zb)]
            m.quad(q, 1, "obsidian")
    parts["coastal_ramp"] = m.finish("coastal_ramp", [body, em_c], coll)

    # ---------------- reef dock: glass bell over the tube end, gold ring base, airlock frame; origin seabed centre
    m = MB(); Rd = P["dock_r"]
    base = [(Rd * math.cos(2 * math.pi * k / 24), Rd * math.sin(2 * math.pi * k / 24)) for k in range(24)]
    m.prism(base, 0, 1.2, 0, "graphite", bottom=True)
    m.prism([(x * 1.03, y * 1.03) for x, y in base], 1.0, 1.25, 1, bottom=True)
    for k in range(8):                                                                      # gold ribs over the dome
        a = 2 * math.pi * k / 8
        arc = [(Rd * math.cos(t * math.pi / 2), 1.2 + Rd * 0.8 * math.sin(t * math.pi / 2)) for t in [i / 8 for i in range(9)]]
        pts = [(r_ * math.cos(a), r_ * math.sin(a), z) for r_, z in arc]
        for i in range(len(pts) - 1):
            (x0, y0, z0_), (x1, y1, z1_) = pts[i], pts[i + 1]
            nx, ny = -math.sin(a) * 0.18, math.cos(a) * 0.18
            m.quad([(x0 - nx, y0 - ny, z0_), (x1 - nx, y1 - ny, z1_), (x1 + nx, y1 + ny, z1_), (x0 + nx, y0 + ny, z0_)], 0, gold)
            m.quad([(x0 + nx, y0 + ny, z0_), (x1 + nx, y1 + ny, z1_), (x1 - nx, y1 - ny, z1_), (x0 - nx, y0 - ny, z0_)], 0, gold)
    hole2 = [((R + 0.5) * math.cos(2 * math.pi * k / n), 0.4 + R - 0.6 + (R + 0.5) * math.sin(2 * math.pi * k / n)) for k in range(n)]   # same axis as glass_tube_18m on the seabed
    band(m, hole2, 0.8, Rd - 1.0, Rd + 0.6, 0, gold, closed=True)                          # airlock collar where the tube docks (+Y)
    dock = m.finish("reef_dock", [body, em_c], coll); parts["reef_dock"] = dock
    g = MB(); rings = []
    for t in range(7):
        ph = t / 6 * math.pi / 2; r_ = Rd * math.cos(ph); z = 1.2 + Rd * 0.8 * math.sin(ph)
        rings.append([(r_ * math.cos(2 * math.pi * k / 24), r_ * math.sin(2 * math.pi * k / 24), z) for k in range(24)])
    for t in range(6):
        A, B = rings[t], rings[t + 1]
        for k in range(24):
            j = (k + 1) % 24
            g.quad([A[k], A[j], B[j], B[k]], 0, (0.5, 0.8, 0.9))
    dome = g.finish("reef_dock_dome", [mat_glass()], coll); dome.parent = dock
    for o in parts.values(): o.parent = root
    for nm, (par, loc) in {"hook_tube_joint_shore": (parts["shore_portal"], (0, -0.3, tz)),
                           "hook_ramp_top": (parts["coastal_ramp"], (0, T + L, P["deck_h"])),
                           "hook_tube_joint_reef": (dock, (0, Rd + 0.6, 0.4)), "hook_reef_platform": (dock, (0, 0, 1.2))}.items():
        e = bpy.data.objects.new(nm, None); coll.objects.link(e); e.parent = par; e.location = loc
    return root, coll, parts, P
