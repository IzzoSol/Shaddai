# SHADDAI Kit 15 - Athenaeum rotunda interior (owner ref: multi-level atrium, glass balconies, central holo-map table
# ringed by screen desks, grand stair to an emblem wall, full-height windows). Run inside Blender 5.x after k1_tower.py
# AND k6_race.py are exec'd (reuses MB, mat_body, mat_emit, PAL, ccw, band, poly).
# Contract = Shaddai-3d athenaeum-layout.js: R 34, ROTUNDA_H 30, doorways half 7 (h 12) at the six wing angles
# (30..330 step 60), the apse (0 deg, half 6) and the gate (180 deg); balconies at 9 and 17 m (world-athenaeum.js).
# Angles follow polar(deg) = three (sin, -cos) -> Blender (sin, +cos): apse = +Y (north), gate = -Y (front).
# Origin = rotunda centre on the floor. Floor stays the walkable plane in code; stairs/balconies need heightAt work.
import bpy, math

ATH = dict(R=34.0, H=30.0, wall=1.2, door_half=7.0, apse_half=6.0, door_h=12.0, balc=(9.0, 17.0), balc_in=26.0,
           cols=16, col_r=25.4, segs=48, rise=0.18, tread=0.30, stair_w=4.0, stair_x=10.5, table_r=(9.0, 11.0), holo_r=6.5)
DOORS = [30, 90, 150, 210, 270, 330, 0, 180]


def _ang_dist(a, b):
    d = (a - b + 180) % 360 - 180
    return abs(d)


def build_athenaeum(seed=0, **over):
    P = dict(ATH); P.update(over)
    R, H, t, n = P["R"], P["H"], P["wall"], P["segs"]
    coll = bpy.data.collections.get("K15_shaddai_athenaeum") or bpy.data.collections.new("K15_shaddai_athenaeum")
    if coll.name not in bpy.context.scene.collection.children: bpy.context.scene.collection.children.link(coll)
    for o in list(coll.objects): bpy.data.objects.remove(o, do_unlink=True)
    root = bpy.data.objects.new("shaddai_athenaeum_rotunda", None); coll.objects.link(root)
    body = mat_body(); em_g = mat_emit("emerald", PAL["emerald"]); em_c = mat_emit("cyan", PAL["cyan"])
    gold, glass, rail_glass = (0.66, 0.53, 0.17), (0.02, 0.05, 0.06), (0.06, 0.16, 0.17)
    def pol(deg, r): a = math.radians(deg); return (math.sin(a) * r, math.cos(a) * r)
    def door_half_deg(deg, r):
        half = P["apse_half"] if deg == 0 else P["door_half"]
        return math.degrees(half / r)
    def in_door(deg_mid, r):
        return any(_ang_dist(deg_mid, d) < door_half_deg(d, r) for d in DOORS)

    # ---------------- shell: floor, drum (piers + window bays + door openings), balconies, columns
    m = MB()
    floor = [pol(360 * k / n, R + 0.5) for k in range(n)]
    m.prism(ccw(floor), -0.3, 0, 0, "obsidian", bottom=True)
    for rr, w_ in ((R - 2.5, 0.25), (P["table_r"][1] + 2.5, 0.2)):                    # gold floor inlay rings
        ring = [pol(360 * k / n, rr) for k in range(n)]
        for k in range(n):
            j = (k + 1) % n; a, b = ring[k], ring[j]
            ai, bi = [(x * (rr - w_) / rr, y * (rr - w_) / rr) for x, y in (a, b)]
            m.prism(ccw([a, b, bi, ai]), 0, 0.012, 0, gold)
    for k in range(n):
        d0, d1 = 360 * k / n, 360 * (k + 1) / n; dm = (d0 + d1) / 2
        q = [pol(d0, R), pol(d1, R), pol(d1, R + t), pol(d0, R + t)]
        window = (k % 3 == 1)
        z0 = P["door_h"] if in_door(dm, R) else 0.0
        if window and z0 == 0:
            m.prism(ccw(q), 0, 1.2, 0, "graphite", bottom=True)                       # sill
            m.prism(ccw(q), 1.2, H - 1.5, 0, glass)                                    # full-height window bay
            m.prism(ccw(q), H - 1.5, H, 0, "graphite")
        else:
            m.prism(ccw(q), z0, H, 0, "graphite", bottom=(z0 > 0))
            if z0 > 0:                                                                  # glowing lintel underside
                qi = [pol(d0, R - 0.05), pol(d1, R - 0.05), pol(d1, R + 0.25), pol(d0, R + 0.25)]
                m.prism(ccw(qi), z0 - 0.12, z0, 1, bottom=True)
    for zb in P["balc"]:                                                               # balconies (skip door arcs)
        ri = P["balc_in"]
        for k in range(n):
            d0, d1 = 360 * k / n, 360 * (k + 1) / n
            if in_door((d0 + d1) / 2, ri + 2): continue
            slab = [pol(d0, ri), pol(d1, ri), pol(d1, R), pol(d0, R)]
            m.prism(ccw(slab), zb - 0.6, zb, 0, "graphite", bottom=True)
            edge = [pol(d0, ri - 0.06), pol(d1, ri - 0.06), pol(d1, ri + 0.12), pol(d0, ri + 0.12)]
            m.prism(ccw(edge), zb - 0.45, zb - 0.25, 1, bottom=True)                   # emerald fascia
            rail = [pol(d0, ri + 0.05), pol(d1, ri + 0.05), pol(d1, ri + 0.13), pol(d0, ri + 0.13)]
            m.prism(ccw(rail), zb, zb + 1.05, 0, rail_glass, bottom=False)             # glass railing
            hand = [pol(d0, ri), pol(d1, ri), pol(d1, ri + 0.18), pol(d0, ri + 0.18)]
            m.prism(ccw(hand), zb + 1.05, zb + 1.13, 0, gold, bottom=True)             # gold handrail
    for k in range(P["cols"]):                                                         # colonnade under the balconies
        deg = 360 * (k + 0.5) / P["cols"]
        if in_door(deg, P["col_r"]): continue
        cx, cy = pol(deg, P["col_r"])
        m.prism([(cx + px, cy + py) for px, py in poly(1.4, 1.4, 0.41)], 0, P["balc"][1] + 6, 0, "graphite", bottom=False)
        m.prism([(cx + px, cy + py) for px, py in poly(1.9, 1.9, 0.56)], P["balc"][1] + 6, P["balc"][1] + 6.6, 0, gold, bottom=True)
        m.prism([(cx + px, cy + py) for px, py in poly(1.5, 1.5, 0.44)], 2.6, 2.8, 1, bottom=True)
    # ring beam + oculus glow at the dome springing
    for k in range(n):
        d0, d1 = 360 * k / n, 360 * (k + 1) / n
        m.prism(ccw([pol(d0, R - 2.2), pol(d1, R - 2.2), pol(d1, R), pol(d0, R)]), H - 1.6, H, 0, gold, bottom=True)
        m.prism(ccw([pol(d0, R - 2.3), pol(d1, R - 2.3), pol(d1, R - 2.1), pol(d0, R - 2.1)]), H - 1.75, H - 1.6, 1, bottom=True)
    # twin grand stairs flanking the apse door: rise/tread at human scale, up to balcony 1
    z_top = P["balc"][0]; steps = int(round(z_top / P["rise"])); rise = z_top / steps; run = steps * P["tread"]
    y_end = P["balc_in"] + 0.2; y0 = y_end - run
    for sx in (-1, 1):
        x0, x1 = sx * P["stair_x"] - P["stair_w"] / 2, sx * P["stair_x"] + P["stair_w"] / 2
        for s_ in range(steps):
            ya = y0 + s_ * P["tread"]
            m.box(x0, ya, 0 if s_ == 0 else (s_) * rise - 0.4, x1, ya + P["tread"] + 0.02, (s_ + 1) * rise, col="obsidian", bottom=(s_ == 0))
        for xe in (x0 - 0.25, x1):                                                     # stringers with emerald glow line
            prof = [(y0, 0), (y_end, z_top - 0.3), (y_end, z_top + 0.95), (y0, 0.95 + 0.1)]
            n_ = len(prof); xa, xb = xe, xe + 0.25
            m.quad([(xb, y, z) for y, z in prof], 0, "graphite"); m.quad([(xa, y, z) for y, z in reversed(prof)], 0, "graphite")
            for i in range(n_):
                (ay, az), (by, bz) = prof[i], prof[(i + 1) % n_]
                m.quad([(xa, ay, az), (xa, by, bz), (xb, by, bz), (xb, ay, az)], 0, "graphite")
            gl = [(y0, 0.9), (y_end, z_top + 0.85), (y_end, z_top + 0.98), (y0, 1.03)]
            m.quad([(xb + 0.004, y, z) for y, z in gl], 1, "obsidian"); m.quad([(xa - 0.004, y, z) for y, z in reversed(gl)], 1, "obsidian")
        m.box(x0, y_end - 0.2, z_top - 0.6, x1, P["R"], z_top, col="graphite")            # landing joins balcony
    shell = m.finish("athenaeum_shell", [body, em_g], coll); shell.parent = root

    # ---------------- props: holo-map table, screen desk ring, emblem
    m = MB(); ri, ro = P["table_r"]; hr = P["holo_r"]
    holo = [(hr * math.cos(2 * math.pi * k / 40), hr * math.sin(2 * math.pi * k / 40)) for k in range(40)]
    m.prism(holo, 0, 0.9, 0, "obsidian", bottom=True)                                  # plinth
    m.prism([(x * 1.04, y * 1.04) for x, y in holo], 0.9, 1.0, 0, gold, bottom=True)  # gold rim
    m.prism([(x * 0.96, y * 0.96) for x, y in holo], 1.0, 1.04, 1)                     # holo map surface (slot)
    for k in range(40):                                                                # desk ring, open toward the gate (-Y)
        d0, d1 = 360 * k / 40, 360 * (k + 1) / 40
        if _ang_dist((d0 + d1) / 2, 180) < 22: continue
        q = [pol(d0, ri), pol(d1, ri), pol(d1, ro), pol(d0, ro)]
        m.prism(ccw(q), 0, 1.05, 0, "graphite", bottom=True)
        m.prism(ccw([pol(d0, ri - 0.05), pol(d1, ri - 0.05), pol(d1, ri + 0.5), pol(d0, ri + 0.5)]), 1.05, 1.12, 0, gold, bottom=True)
        if k % 2 == 0:                                                                 # angled screens facing the map
            dm = (d0 + d1) / 2; a0, a1 = pol(dm - 3.2, ro - 0.35), pol(dm + 3.2, ro - 0.35)
            b0, b1 = pol(dm - 3.2, ro - 0.75), pol(dm + 3.2, ro - 0.75)
            scr = [(a0[0], a0[1], 1.15), (a1[0], a1[1], 1.15), (b1[0], b1[1], 1.95), (b0[0], b0[1], 1.95)]
            m.quad(scr, 1, "obsidian"); m.quad(scr[::-1], 0, "graphite")
    ex, ey = 0, R - 0.25                                                               # emblem over the apse door
    ring = [(ex + 3.6 * math.cos(2 * math.pi * k / 24), 21 + 3.6 * math.sin(2 * math.pi * k / 24)) for k in range(24)]
    for k in range(24):
        j = (k + 1) % 24; a, b = ring[k], ring[j]
        ai = (ex + (a[0] - ex) * 0.84, 21 + (a[1] - 21) * 0.84); bi = (ex + (b[0] - ex) * 0.84, 21 + (b[1] - 21) * 0.84)
        m.profile_y(ccw([a, b, bi, ai]), ey - 0.3, ey, 0, gold)
    tri = [(ex, 21 + 2.4), (ex - 2.1, 21 - 1.3), (ex + 2.1, 21 - 1.3)]
    m.profile_y(ccw(tri), ey - 0.35, ey - 0.25, 1)
    props = m.finish("athenaeum_props", [body, mat_emit("holo", (0.30, 0.80, 1.0), 1.6)], coll)   # soft holo: big emissive areas blow out at 6; props.parent = root

    hooks = {"slot_holomap": (0, 0, 1.06), "slot_emblem": (0, R - 0.4, 21), "hook_stair_l_base": (-P["stair_x"], y0, 0),
             "hook_stair_r_base": (P["stair_x"], y0, 0), "hook_balcony_1": (0, P["balc_in"] + 4, P["balc"][0]),
             "hook_balcony_2": (0, P["balc_in"] + 4, P["balc"][1]), "slot_windows_city": (0, -R, H / 2)}
    for nm, loc in hooks.items():
        e = bpy.data.objects.new(nm, None); coll.objects.link(e); e.parent = root; e.location = loc
    return root, coll, dict(P, steps=steps, rise=round(rise, 4), run=round(run, 2))
