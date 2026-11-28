# SHADDAI Kit 9 - transit connectors: under-colosseum metro hall, tunnel portal + tile, sea pier, underwater glass tube.
# Run inside Blender 5.x after k1_tower.py AND k6_race.py are exec'd (reuses MB, mat_body, mat_emit, PAL, ccw, band, poly).
# Metro contract = world-colosseum-metro.js / world-colosseum.js METRO: hall 100 x 24 m, ceiling 8, platform strip 9 m
# (walkable, floor 0) on the arena side (z0), trench beyond (bed -1.1), pillars every 14 m in the trench zone.
# Hall origin = hall centre on the platform floor; arena-local x = Blender x, arena z0 side = Blender +Y.
# Track pieces share the K7 maglev frame (tracks x +-2.4, rails +-0.72, track runs along Blender Y).
import bpy, math

TR = dict(hall_w=100.0, hall_d=24.0, hall_h=8.0, platform=9.0, trench=1.1, pillar_every=14.0,
          tun_w=12.0, tun_h=7.5, seg=18.0, tube_r=4.2, water=0.0, pier_h=9.0)


def _coll(name):
    c = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    if c.name not in bpy.context.scene.collection.children: bpy.context.scene.collection.children.link(c)
    for o in list(c.objects): bpy.data.objects.remove(o, do_unlink=True)
    return c


def mat_glass():
    m = bpy.data.materials.get("glass_tube")
    if m: return m
    m = bpy.data.materials.new("glass_tube"); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (0.55, 0.85, 0.95, 1); b.inputs["Roughness"].default_value = 0.05
    b.inputs["Alpha"].default_value = 0.22
    try: m.surface_render_method = "BLENDED"
    except Exception: pass
    try: m.blend_method = "BLEND"
    except Exception: pass
    m.use_backface_culling = False                      # glTF doubleSided: seen from inside and outside
    return m


def _rails(m, L2, z=0.0):
    for tx in (-2.4, 2.4):
        m.box(tx - 0.35, -L2, z, tx + 0.35, L2, z + 0.32, col="obsidian", bottom=False)
        for rx in (-0.72, 0.72):
            m.box(tx + rx - 0.13, -L2, z, tx + rx + 0.13, L2, z + 0.22, mat=1, bottom=False)


def build_transit(seed=0, **over):
    P = dict(TR); P.update(over)
    coll = _coll("K9_shaddai_transit_kit")
    root = bpy.data.objects.new("shaddai_transit_kit", None); coll.objects.link(root)
    body = mat_body(); em_c = mat_emit("cyan", PAL["cyan"]); em_g = mat_emit("emerald", PAL["emerald"]); em_y = mat_emit("gold", PAL["gold"], 10)
    gold = (0.66, 0.53, 0.17); parts = {}

    # ---------------- metro hall (100 x 24 x 8): platform strip at +Y, trench at -Y, tunnel mouths at both ends (x)
    m = MB(); W2, D2, Hh, pf = P["hall_w"] / 2, P["hall_d"] / 2, P["hall_h"], P["platform"]
    yP = D2 - pf                                                   # platform edge line
    m.box(-W2, yP, -0.4, W2, D2, 0, col="graphite")               # platform slab
    m.box(-W2, -D2, -P["trench"] - 0.3, W2, yP, -P["trench"], col="obsidian")   # trench bed
    m.box(-W2, yP - 0.35, -P["trench"], W2, yP, 0, col="graphite", top=False)   # platform face
    m.box(-W2, yP - 0.02, -0.12, W2, yP + 0.45, 0.02, col=gold, bottom=False)   # gold safety edge
    for sy, y0, y1 in ((1, D2, D2 + 0.8), (-1, -D2 - 0.8, -D2)):  # long walls
        m.box(-W2, y0, -P["trench"] - 0.3, W2, y1, Hh, col="graphite")
    m.box(-W2, -D2 - 0.8, Hh, W2, D2 + 0.8, Hh + 0.6, col="graphite")            # ceiling slab
    for x0, x1 in ((-W2 - 0.8, -W2), (W2, W2 + 0.8)):              # end walls with tunnel mouths over the trench
        m.box(x0, yP, -0.4, x1, D2, Hh, col="graphite")                           # behind platform
        m.box(x0, -D2, P["tun_h"] - P["trench"], x1, yP, Hh, col="graphite")      # lintel over the mouth
        m.box(x0 + (0.0 if x0 < 0 else -0.06), -D2 + 0.4, P["tun_h"] - P["trench"] - 0.2, x1 + (0.06 if x0 < 0 else 0.0), yP - 0.4, P["tun_h"] - P["trench"], mat=1)
    for k in range(int(P["hall_w"] / P["pillar_every"]) + 1):     # trench-zone pillars (between the tracks)
        x = -W2 + 8 + k * P["pillar_every"]
        if x > W2 - 6: break
        yc = (yP + -D2) / 2
        m.prism([(x + a, yc + b) for a, b in poly(1.0, 1.0, 0.3)], -P["trench"], Hh, 0, "graphite", bottom=False)
        m.prism([(x + a, yc + b) for a, b in poly(1.15, 1.15, 0.34)], 2.4 - P["trench"], 2.6 - P["trench"], 1, bottom=True)
    for y in (D2 - 0.4, -D2 + 0.4):                                # cove lights along both walls
        m.box(-W2 + 1, y - 0.2, Hh - 0.25, W2 - 1, y + 0.2, Hh - 0.1, mat=1)
    for k in range(6):                                             # ad / arrivals panel frames on the platform wall
        x = -W2 + 10 + k * 16
        m.box(x - 3.2, D2 - 0.06, 2.0, x + 3.2, D2, 5.4, col="obsidian", bottom=False)
        m.box(x - 3.35, D2 - 0.1, 1.85, x + 3.35, D2 - 0.06, 2.0, col=gold)
    hall = m.finish("metro_hall_100m", [body, em_c], coll); parts["metro_hall"] = hall
    mr = MB(); _rails(mr, W2, -P["trench"]); rr = mr.finish("metro_hall_rails", [body, em_c], coll); rr.parent = hall
    rr.rotation_euler = (0, 0, math.pi / 2); rr.location = (0, (yP - D2) / 2, 0)   # 2026-10-15 fix: rails ran ACROSS the hall (helper builds along Y); now along the 100 m hall over the trench
    for nm, loc in {"hook_metro_pad": (-W2 + 6, D2 - 4, 0), "hook_board_point": (0, yP + 3, 0),
                    "slot_arrivals_0": (-W2 + 10, D2 - 0.1, 3.7), "hook_tunnel_w": (-W2, (yP - D2) / 2, -P["trench"]),
                    "hook_tunnel_e": (W2, (yP - D2) / 2, -P["trench"])}.items():
        e = bpy.data.objects.new(nm, None); coll.objects.link(e); e.parent = hall; e.location = loc

    # ---------------- tunnel portal: where the line dives underground (origin = rail level at the portal face)
    m = MB(); tw, th, L = P["tun_w"] / 2, P["tun_h"], 24.0
    for sx in (-1, 1):                                             # retaining walls stepping down to the portal
        prof = [(0, -0.5), (-L, -0.5), (-L, 1.0), (0, th + 1.5)]    # (y, z), approach along -Y descending into +Y
        x0, x1 = sx * tw, sx * (tw + 1.2)
        xa, xb = min(x0, x1), max(x0, x1)
        m.quad([(xb, y, z) for y, z in prof], 0, "graphite"); m.quad([(xa, y, z) for y, z in reversed(prof)], 0, "graphite")
        for i in range(4):
            (ay, az), (by, bz) = prof[i], prof[(i + 1) % 4]
            m.quad([(xa, ay, az), (xa, by, bz), (xb, by, bz), (xb, ay, az)], 0, "graphite")
    arch = [(-tw - 1.6, -0.5), (-tw, -0.5), (-tw, th - 1.6), (-tw + 1.6, th), (tw - 1.6, th), (tw, th - 1.6),
            (tw, -0.5), (tw + 1.6, -0.5), (tw + 1.6, th + 0.4), (tw - 0.6, th + 2.6), (-tw + 0.6, th + 2.6), (-tw - 1.6, th + 0.4)]
    m.profile_y(arch, 0, 2.0, 0, "graphite")                       # portal ring (thick)
    inner = [(-tw - 0.05, 0), (-tw - 0.05, th - 1.6), (-tw + 1.6, th + 0.05), (tw - 1.6, th + 0.05), (tw + 0.05, th - 1.6), (tw + 0.05, 0)]
    band(m, offset_path(inner, -0.3), 0.22, -0.12, 0.0, 1)         # emerald outline on the approach face
    m.box(-tw - 1.6, -0.1, th + 2.6, tw + 1.6, 2.0, th + 3.0, col=gold)               # gold crown
    portal = m.finish("tunnel_portal", [body, em_g], coll); parts["tunnel_portal"] = portal
    e = bpy.data.objects.new("slot_portal_name", None); coll.objects.link(e); e.parent = portal; e.location = (0, -0.2, th + 1.3)

    # ---------------- tunnel tile 18 m (tileable along Y): box tunnel, strip lights, rails (origin rail level centre)
    m = MB(); L2 = P["seg"] / 2
    m.box(-tw - 0.8, -L2, -0.8, tw + 0.8, L2, -0.4, col="obsidian")
    for sx in (-1, 1):
        m.box(min(sx * tw, sx * (tw + 0.8)), -L2, -0.4, max(sx * tw, sx * (tw + 0.8)), L2, th, col="graphite")
        m.box(sx * (tw - 0.05) - (0.1 if sx > 0 else 0), -L2, th - 1.4, sx * (tw - 0.05) + (0 if sx > 0 else 0.1), L2, th - 1.25, mat=1)
    m.box(-tw - 0.8, -L2, th, tw + 0.8, L2, th + 0.6, col="graphite")
    for y in (-L2 + 1, 0, L2 - 1):                                 # rib frames
        m.box(-tw, y - 0.3, th - 0.6, tw, y + 0.3, th, col="stone")
    _rails(m, L2, -0.4)
    parts["tunnel_tile"] = m.finish("tunnel_tile_18m", [body, em_c], coll)

    # ---------------- sea pier: cutwater pier for the viaduct over water (origin seabed; waterline at pier_h - 4)
    m = MB(); ph = P["pier_h"]
    cut = [(0, -4.2), (2.2, -2.6), (2.2, 2.6), (0, 4.2), (-2.2, 2.6), (-2.2, -2.6)]      # pointed fore/aft along the flow
    m.prism(cut, 0, ph - 3.4, 0, "graphite", bottom=True)
    m.prism([(x * 1.06, y * 1.06) for x, y in cut], ph - 3.6, ph - 3.4, 1, bottom=True)                # waterline glow
    m.prism([(x * 0.7, y * 0.7) for x, y in cut], ph - 3.4, ph, 0, "stone")
    parts["sea_pier"] = m.finish("sea_pier", [body, em_c], coll)

    # ---------------- underwater glass tube 18 m: gold ribs + floor deck + rails + transparent skin (own material)
    m = MB(); R = P["tube_r"]; n = 20
    ring = lambda r: [(r * math.cos(math.pi * 2 * k / n - math.pi / 2), r * math.sin(math.pi * 2 * k / n - math.pi / 2) + R - 0.6) for k in range(n)]
    for y in (-L2 + 0.4, -L2 / 2, 0, L2 / 2, L2 - 0.4):
        band(m, ring(R + 0.15), 0.35, y - 0.25, y + 0.25, 0, gold, closed=True)
        band(m, ring(R - 0.08), 0.06, y - 0.08, y + 0.08, 1, closed=True)
    m.box(-R * 0.85, -L2, -0.6, R * 0.85, L2, -0.4, col="graphite")                  # deck the rails sit on
    for tx in (0.0,):                                              # single track in the tube
        m.box(tx - 0.35, -L2, -0.4, tx + 0.35, L2, -0.08, col="obsidian", bottom=False)
        for rx in (-0.72, 0.72):
            m.box(tx + rx - 0.13, -L2, -0.4, tx + rx + 0.13, L2, -0.18, mat=1, bottom=False)
    tube = m.finish("glass_tube_18m", [body, em_c], coll); parts["glass_tube"] = tube
    g = MB(); rg = ring(R)
    for k in range(n):
        j = (k + 1) % n
        g.quad([(rg[k][0], -L2, rg[k][1]), (rg[j][0], -L2, rg[j][1]), (rg[j][0], L2, rg[j][1]), (rg[k][0], L2, rg[k][1])], 0, (0.5, 0.8, 0.9))
    skin = g.finish("glass_tube_18m_skin", [mat_glass()], coll); skin.parent = tube

    for o in parts.values(): o.parent = root
    return root, coll, parts, P
