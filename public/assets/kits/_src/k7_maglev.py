# SHADDAI Kit 7 - maglev viaduct kit. Run inside Blender 5.x after k1_tower.py AND k6_race.py are exec'd
# into the same namespace (reuses MB, mat_body, mat_emit, PAL, ccw, chamfer_rect, poly, band, offset_path).
# Contract = Shaddai-3d world-transit.js (metres; code multiplies by PM): deck 10 m wide, 1.4 m thick, parapet 1.1 m,
# two tracks at x = +-2.4 with rails at +-0.72, pylons every 18 m (tapered r 1.7 -> 1.2, gold collar under the deck),
# straddle bents = twin columns at x = +-7 + crossbeam, stations 40 m with a r 9 m canopy.
# Frame: x across the deck, deck runs along Blender Y (either direction), deck top = z 0 unless noted.
import bpy, math

MAG_DEFAULTS = dict(deck_w=10.0, deck_t=1.4, parapet=1.1, tracks=(-2.4, 2.4), rail=0.72, seg=18.0,
                    r_bot=1.7, r_top=1.2, bent_x=7.0, station_len=40.0, canopy_r=9.0, plat_w=4.0, plat_h=1.0)


def build_maglev(seed=0, **over):
    P = dict(MAG_DEFAULTS); P.update(over)
    W, T, PH = P["deck_w"] / 2, P["deck_t"], P["parapet"]
    coll = bpy.data.collections.get("K7_shaddai_maglev_kit") or bpy.data.collections.new("K7_shaddai_maglev_kit")
    if coll.name not in bpy.context.scene.collection.children: bpy.context.scene.collection.children.link(coll)
    for o in list(coll.objects): bpy.data.objects.remove(o, do_unlink=True)
    root = bpy.data.objects.new("shaddai_maglev_kit", None); coll.objects.link(root)
    body = mat_body(); em_c = mat_emit("cyan", PAL["cyan"]); em_y = mat_emit("gold", PAL["gold"], 10)
    em_g = mat_emit("emerald", PAL["emerald"])
    gold_alb = (0.66, 0.53, 0.17)
    parts = {}
    oct_ = lambda r: poly(2 * r, 2 * r, 2 * r * 0.2929)

    # --- pylon shaft: UNIT height tapered octagon (taper survives z-scale), cyan seams front/back
    m = MB(); a, b = oct_(P["r_bot"]), oct_(P["r_top"])
    for i in range(8):
        j = (i + 1) % 8
        m.quad([(a[i][0], a[i][1], 0), (a[j][0], a[j][1], 0), (b[j][0], b[j][1], 1), (b[i][0], b[i][1], 1)], 0, "graphite")
    for sy in (-1, 1):                                     # seams ride the flat front/back faces
        y0, y1 = sy * P["r_bot"], sy * P["r_top"]
        q = [(-0.08, y0, 0), (0.08, y0, 0), (0.08, y1, 1), (-0.08, y1, 1)]
        q = [(x, y + sy * 0.03, z) for x, y, z in q]
        m.quad(q if sy < 0 else q[::-1], 1, "obsidian")
    parts["pylon_shaft"] = m.finish("maglev_pylon_shaft", [body, em_c], coll)

    # --- pylon cap: hammerhead under the deck + gold collar; origin = deck underside centre (z 0)
    m = MB(); hw = W - 0.4
    m.profile_y([(-1.5, -3.4), (1.5, -3.4), (hw, -1.0), (hw, 0), (-hw, 0), (-hw, -1.0)], -1.4, 1.4, 0, "graphite")
    m.prism(oct_(1.95), -3.9, -3.35, 0, gold_alb, bottom=True)                    # gold collar
    m.prism(oct_(1.99), -3.72, -3.56, 1, bottom=True)                             # collar glow line
    for sx in (-1, 1):                                                             # bearing pads under each track
        x = sx * 2.4
        m.box(x - 0.9, -1.0, -0.25, x + 0.9, 1.0, 0, col="stone", top=False)
    parts["pylon_cap"] = m.finish("maglev_pylon_cap", [body, em_y], coll)

    # --- pylon foot (origin ground centre)
    m = MB()
    m.prism(chamfer_rect(5.2, 5.2, 1.1), 0, 1.4, col="graphite", bottom=True)
    m.prism(chamfer_rect(4.0, 4.0, 0.8), 1.4, 1.8, col="obsidian")
    m.prism(chamfer_rect(5.26, 5.26, 1.1), 1.0, 1.16, 1, bottom=True)
    parts["pylon_foot"] = m.finish("maglev_pylon_foot", [body, em_c], coll)

    # --- straddle bent crossbeam (spokes over roads): origin deck underside; columns = 2 shafts at x +-bent_x
    m = MB(); bx = P["bent_x"]
    m.profile_y([(-bx - 1.6, -2.2), (bx + 1.6, -2.2), (bx + 1.6, -0.6), (W, 0), (-W, 0), (-bx - 1.6, -0.6)], -1.2, 1.2, 0, "graphite")
    for sx in (-1, 1):
        m.prism([(sx * bx + px, py) for px, py in oct_(1.5)], -2.9, -2.2, 0, gold_alb, bottom=True)
    m.box(-bx - 1.4, -1.24, -1.6, bx + 1.4, -1.2, -1.42, mat=1)
    m.box(-bx - 1.4, 1.2, -1.6, bx + 1.4, 1.24, -1.42, mat=1)
    parts["bent_beam"] = m.finish("maglev_bent_beam", [body, em_y], coll)

    # --- straight deck segment (spokes / straights), tileable along Y; origin deck top centre
    m = MB(); L2 = P["seg"] / 2
    m.box(-W, -L2, -T, W, L2, 0, col="graphite")
    for sx in (-1, 1):
        x0 = sx * W
        m.box(min(x0, x0 - sx * 0.35), -L2, 0, max(x0, x0 - sx * 0.35), L2, PH, col="stone", bottom=False)       # parapet
        m.box(min(x0, x0 - sx * 0.45), -L2, PH, max(x0, x0 - sx * 0.45), L2, PH + 0.18, col=gold_alb, bottom=False)
        m.box(min(x0, x0 + sx * 0.05), -L2, PH - 0.35, max(x0, x0 + sx * 0.05), L2, PH - 0.2, mat=1)              # outer gold line
    for tx in P["tracks"]:
        m.box(tx - 0.35, -L2, 0, tx + 0.35, L2, 0.32, col="obsidian", bottom=False)                              # guide beam
        for rx in (-P["rail"], P["rail"]):
            m.box(tx + rx - 0.13, -L2, 0, tx + rx + 0.13, L2, 0.2, col="stone", bottom=False)
    parts["deck_seg"] = m.finish("maglev_deck_18m", [body, em_y], coll)
    # rails glow cyan in the game; the deck mesh keeps 2 mats, so the rails get their own node
    m = MB()
    for tx in P["tracks"]:
        for rx in (-P["rail"], P["rail"]):
            m.box(tx + rx - 0.13, -L2, 0.2, tx + rx + 0.13, L2, 0.26, mat=1, bottom=False)
    rails = m.finish("maglev_deck_18m_rails", [body, em_c], coll); rails.parent = parts["deck_seg"]

    # --- station: twin side platforms + gold-ribbed canopy arch, emerald spine; origin deck top centre
    m = MB(); SL = P["station_len"] / 2; R = P["canopy_r"]; pw, ph_ = P["plat_w"], P["plat_h"]
    for sx in (-1, 1):
        xa, xb = sx * W, sx * (W + pw)
        m.box(min(xa, xb), -SL, -T, max(xa, xb), SL, ph_, col="graphite")                           # platform slab
        e0 = sx * (W + 0.05)
        m.box(min(e0, e0 + sx * 0.35), -SL, ph_, max(e0, e0 + sx * 0.35), SL, ph_ + 0.02, col=gold_alb, bottom=False)   # tactile gold edge
        for k in range(4):                                                                          # benches
            y = -SL + 6 + k * 9.3
            m.box(sx * (W + pw - 1.2) - 0.3, y - 1.1, ph_, sx * (W + pw - 1.2) + 0.3, y + 1.1, ph_ + 0.45, col="stone")
    nr = 9
    arc = [(R * math.cos(math.pi * (1 - t / 16)), ph_ + 0.2 + R * 0.62 * math.sin(math.pi * t / 16)) for t in range(17)]
    for k in range(nr):                                                                             # gold ribs
        y = -SL + k * (2 * SL / (nr - 1))
        band(m, arc, 0.35, y - 0.18, y + 0.18, 0, gold_alb)
    ridge = ph_ + 0.2 + R * 0.62
    m.box(-0.35, -SL, ridge - 0.2, 0.35, SL, ridge + 0.25, col="graphite")                           # spine beam
    for side_x in (-R * 0.72, R * 0.72):                                                            # purlins
        z = ph_ + 0.2 + R * 0.62 * math.sin(math.acos(side_x / R))
        m.box(side_x - 0.15, -SL, z - 0.12, side_x + 0.15, SL, z + 0.12, col="stone")
    m.box(-0.2, -SL, ridge - 0.34, 0.2, SL, ridge - 0.2, mat=1)                                      # emerald spine light
    for sx in (-1, 1):
        m.box(sx * (W + pw) - 0.12 if sx > 0 else -(W + pw), -SL, ph_ + 2.8, sx * (W + pw) if sx > 0 else -(W + pw) + 0.12, SL, ph_ + 2.95, mat=1)
    parts["station"] = m.finish("maglev_station_40m", [body, em_g], coll)
    for i, sx in enumerate((-1, 1)):
        e = bpy.data.objects.new(f"slot_station_sign_{i}", None); coll.objects.link(e); e.parent = parts["station"]
        e.location = (sx * (W + pw * 0.5), 0, ridge * 0.72); e.empty_display_size = 2   # K2 sign mounts here
    e = bpy.data.objects.new("hook_platform", None); coll.objects.link(e); e.parent = parts["station"]
    e.location = (W + pw / 2, 0, ph_); e.empty_display_size = 1

    for o in parts.values(): o.parent = root
    return root, coll, parts, P
