# SHADDAI Kit 6b - race track extras: gate tower, boost pad, jump ramp, grandstand, pit garage, holo billboard.
# Run inside Blender 5.x after k1_tower.py AND k6_race.py are exec'd (reuses MB, mat_body, mat_emit, PAL, ccw, band,
# offset_path, chamfer_rect, poly). Same frame as K6: x = track side, deck top z 0, racers travel toward Blender -Y
# (glTF +Z = code tangent T); racer-facing details face +Y. Gate tower matches world-race-track.js GATE TOWERS
# (GTH 62 m, slabs at x = +-(8.45 + 13)); jump ramp = owner's secret shortcut (3 stacked boosts), code does the physics.
import bpy, math

RX = dict(edge=8.45, gt_h=62.0, gt_x=21.45, pad=(12.0, 14.0), ramp_len=22.0, ramp_h=4.2, stand_len=30.0, rows=10,
          bay_w=12.0, bays=3)
CRIMSON = (1.0, 0.23, 0.36)


def build_race_extras(seed=0, **over):
    P = dict(RX); P.update(over); E = P["edge"]
    coll = bpy.data.collections.get("K6b_shaddai_race_extras") or bpy.data.collections.new("K6b_shaddai_race_extras")
    if coll.name not in bpy.context.scene.collection.children: bpy.context.scene.collection.children.link(coll)
    for o in list(coll.objects): bpy.data.objects.remove(o, do_unlink=True)
    root = bpy.data.objects.new("shaddai_race_extras", None); coll.objects.link(root)
    body = mat_body(); em_g = mat_emit("emerald", PAL["emerald"]); em_y = mat_emit("gold", PAL["gold"], 10); em_c = mat_emit("cyan", PAL["cyan"])
    gold = (0.66, 0.53, 0.17); parts = {}

    # ---------------- gate tower: twin chamfered towers + sky bridge lintel; deck threads between them
    m = MB(); H, X = P["gt_h"], P["gt_x"]
    for sx in (-1, 1):
        cx = sx * X
        m.prism([(cx + a, b) for a, b in chamfer_rect(9, 12, 2.2)], -30, H - 8, 0, "graphite", bottom=False)    # shaft runs below deck to ground
        m.prism([(cx + a, b) for a, b in chamfer_rect(7, 10, 1.8)], H - 8, H + 6, 0, "obsidian")                # crown step
        m.prism([(cx + a, b) for a, b in chamfer_rect(9.1, 12.1, 2.2)], H - 8.4, H - 8.0, 1, bottom=True)       # emerald collar
        for zf in range(0, int(H - 10), 6):                                                                      # floor lines facing the deck
            m.box(cx - sx * 4.52 - 0.04, -4.0, zf + 1.0, cx - sx * 4.52 + 0.04, 4.0, zf + 1.18, mat=1)
        m.box(cx - 0.15, -6.06, 2, cx + 0.15, -6.0, H - 9, mat=1)                                               # vertical spine (approach face... -Y)
        m.box(cx - 0.15, 6.0, 2, cx + 0.15, 6.06, H - 9, mat=1)                                                 # spine on the racer-facing +Y face
    m.box(-X + 4.5, -4.5, H - 14, X - 4.5, 4.5, H - 8, col="graphite")                                          # sky bridge
    m.box(-X + 4.5, 4.5, H - 13.4, X - 4.5, 4.56, H - 12.9, mat=1)
    m.box(-X + 4.5, -4.56, H - 13.4, X - 4.5, -4.5, H - 12.9, mat=1)
    m.box(-X + 5, -4.0, H - 14.2, X - 5, 4.0, H - 14.0, col=gold)                                               # gold soffit
    parts["gate_tower"] = m.finish("race_gate_tower", [body, em_g], coll)

    # ---------------- boost pad: chevron inlay on the deck (points along travel, -Y)
    m = MB(); pw, pl = P["pad"]
    m.box(-pw / 2, -pl / 2, 0.0, pw / 2, pl / 2, 0.03, col="obsidian", bottom=False)
    for k in range(4):
        y = pl / 2 - 2.0 - k * 3.2
        for sx in (-1, 1):                                           # one arm of the chevron (slanted quad strip)
            a = [(0, y - 1.2), (sx * pw * 0.42, y + 0.6), (sx * pw * 0.42, y + 1.4), (0, y - 0.4)]
            m.prism(ccw(a), 0.03, 0.06, 1, bottom=False)
    parts["boost_pad"] = m.finish("race_boost_pad", [body, em_g], coll)

    # ---------------- jump ramp: kicker across the deck rising toward -Y, chevrons + gold lip; origin at ramp foot
    m = MB(); L, Hh = P["ramp_len"], P["ramp_h"]; w = E - 0.4
    prof = [(0, 0), (-L, 0), (-L, Hh), (-L * 0.7, Hh * 0.62), (-L * 0.35, Hh * 0.22)]      # (y, z) curved kicker
    prof = [(y, z) for y, z in prof]
    n = len(prof)
    def slab_x(pr, x0, x1, mat, col):
        m.quad([(x1, y, z) for y, z in pr], mat, col); m.quad([(x0, y, z) for y, z in reversed(pr)], mat, col)
        for i in range(len(pr)):
            (ay, az), (by, bz) = pr[i], pr[(i + 1) % len(pr)]
            m.quad([(x0, ay, az), (x0, by, bz), (x1, by, bz), (x1, ay, az)], mat, col)
    pr = prof if sum(prof[i][0] * prof[(i + 1) % n][1] - prof[(i + 1) % n][0] * prof[i][1] for i in range(n)) > 0 else prof[::-1]
    slab_x(pr, -w, w, 0, "graphite")
    m.box(-w, -L - 0.6, Hh - 0.25, w, -L, Hh, col=gold)                                    # gold lip
    for k, (y, z) in enumerate([(-L * 0.25, Hh * 0.12), (-L * 0.5, Hh * 0.36), (-L * 0.75, Hh * 0.68)]):
        m.box(-w * 0.6, y - 0.3, z + 0.02, w * 0.6, y + 0.3, z + 0.3, mat=1)               # glow bars climbing the face
    for sx in (-1, 1):
        m.box(sx * w - (0.25 if sx > 0 else 0), -L, 0, sx * w + (0 if sx > 0 else 0.25), 0, 0.12, mat=1)
    parts["jump_ramp"] = m.finish("race_jump_ramp", [body, em_g], coll)
    e = bpy.data.objects.new("hook_jump_lip", None); coll.objects.link(e); e.parent = parts["jump_ramp"]; e.location = (0, -L, Hh)

    # ---------------- grandstand: tiered seats facing the track (-X side faces +X toward the deck), roof canopy
    m = MB(); SL = P["stand_len"] / 2; rows = P["rows"]; tr, rs = 0.85, 0.5
    for r in range(rows):
        x0 = -r * tr
        m.box(x0 - tr, -SL, 0, x0, SL, (r + 1) * rs, col="graphite" if r % 2 == 0 else "obsidian", bottom=(r == 0))
        m.box(x0 - tr * 0.5, -SL, (r + 1) * rs, x0 - tr * 0.2, SL, (r + 1) * rs + 0.42, col=gold if r % 3 == 0 else "stone", bottom=False)  # seat backs
    back = -rows * tr
    m.box(back - 0.6, -SL, 0, back, SL, rows * rs + 7.0, col="graphite")                   # back wall
    for y in (-SL, -SL / 3, SL / 3, SL):                                                    # roof masts + cantilever
        m.box(back - 0.5, y - 0.3, rows * rs, back + 0.1, y + 0.3, rows * rs + 9, col="graphite")
    m.prism(ccw([(back - 0.6, -SL - 1), (back - 0.6, SL + 1), (1.5, SL + 1), (1.5, -SL - 1)]), rows * rs + 7.6, rows * rs + 8.0, 0, "graphite", bottom=True)
    m.box(1.3, -SL - 1, rows * rs + 7.4, 1.5, SL + 1, rows * rs + 7.6, mat=1)                # canopy edge glow
    parts["grandstand"] = m.finish("race_grandstand", [body, em_c], coll)

    # ---------------- pit garage: row of bays (doors face +X toward the pit lane), crimson-lit bay numbers slot
    m = MB(); bw, nb = P["bay_w"], P["bays"]; Lr = bw * nb / 2; d, hgt = 14.0, 7.0
    m.box(-d, -Lr, 0, 0, Lr, 0.2, col="obsidian")                                           # floor
    m.box(-d - 0.6, -Lr, 0, -d, Lr, hgt, col="graphite")                                    # back wall
    for k in range(nb + 1):
        y = -Lr + k * bw
        m.box(-d, y - 0.4, 0, 0.4, y + 0.4, hgt, col="graphite")                           # bay dividers / front piers
    m.box(-d - 0.6, -Lr - 0.4, hgt, 1.2, Lr + 0.4, hgt + 1.0, col="graphite")             # roof slab
    m.box(1.0, -Lr - 0.4, hgt - 0.1, 1.2, Lr + 0.4, hgt + 0.4, mat=1)                      # fascia glow
    for k in range(nb):
        y0 = -Lr + k * bw + 0.4; y1 = y0 + bw - 0.8
        m.box(-0.3, y0, hgt - 2.0, -0.1, y1, hgt - 0.05, col="stone")                       # rolled-up door
        m.box(-0.34, y0 + 0.3, hgt - 1.7, -0.3, y1 - 0.3, hgt - 1.5, mat=1)
    parts["pit_garage"] = m.finish("race_pit_garage", [body, em_c], coll)
    for k in range(nb):
        e = bpy.data.objects.new(f"hook_pit_bay_{k}", None); coll.objects.link(e); e.parent = parts["pit_garage"]
        e.location = (-d / 2, -Lr + (k + 0.5) * bw, 0.2)

    # ---------------- holo billboard: twin-post frame, empty panel slot (code texture)
    m = MB(); bw2, bh = 16.0, 7.0; post = 10.0
    for sx in (-1, 1):
        m.prism([(sx * bw2 * 0.35 + a, b) for a, b in poly(0.9, 0.9, 0.26)], 0, post + bh + 0.6, 0, "graphite", bottom=False)
    m.box(-bw2 / 2 - 0.4, -0.4, post - 0.4, bw2 / 2 + 0.4, 0.4, post, col="graphite")
    m.box(-bw2 / 2 - 0.4, -0.4, post + bh, bw2 / 2 + 0.4, 0.4, post + bh + 0.4, col="graphite")
    for sx in (-1, 1):
        m.box(sx * (bw2 / 2) - 0.2 if sx > 0 else -bw2 / 2 - 0.4, -0.4, post, sx * (bw2 / 2) + 0.4 if sx > 0 else -bw2 / 2 + 0.2, 0.4, post + bh, col="graphite")
    m.box(-bw2 / 2, 0.42, post - 0.06, bw2 / 2, 0.48, post + 0.02, mat=1)
    m.box(-bw2 / 2, 0.42, post + bh - 0.02, bw2 / 2, 0.48, post + bh + 0.06, mat=1)
    parts["billboard"] = m.finish("race_holo_billboard", [body, em_c], coll)
    e = bpy.data.objects.new("slot_billboard", None); coll.objects.link(e); e.parent = parts["billboard"]; e.location = (0, 0.5, post + bh / 2)

    for o in parts.values(): o.parent = root
    return root, coll, parts, P
