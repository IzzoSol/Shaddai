# SHADDAI Kit 13a - Colosseum grand lobby. Run inside Blender 5.x after k1_tower.py AND k6_race.py are exec'd
# into the same namespace (reuses MB, mat_body, mat_emit, PAL, ccw, chamfer_rect, poly, band, offset_path).
# Contract = Shaddai-3d colosseum-dims.json: LOBBY_W 60, LOBBY_D 32, LOBBY_H 26, TUNNEL_HALF 4; lobby floor height 0
# (walkable, collision stays in code). Origin = back-wall centre on the ground (code LOBBY_Z0 line); the lobby extends
# toward the city along Blender -Y (= three.js +z, the 'front'). Metro pad at local (24, 14) -> Blender (24, -14).
import bpy, math

LOBBY_DEFAULTS = dict(W=60.0, D=32.0, H=26.0, spring=16.0, wall=1.2, tunnel_half=4.0, tunnel_h=10.0,
                      door_c=(5.0, 15.0), door_s=(4.0, 12.0, 17.0), ribs=9, cols=7)
CRIMSON = (1.0, 0.23, 0.36)


def build_lobby(seed=0, **over):
    P = dict(LOBBY_DEFAULTS); P.update(over)
    W2, D, H, Hs, t = P["W"] / 2, P["D"], P["H"], P["spring"], P["wall"]
    coll = bpy.data.collections.get("K13_shaddai_colosseum_lobby") or bpy.data.collections.new("K13_shaddai_colosseum_lobby")
    if coll.name not in bpy.context.scene.collection.children: bpy.context.scene.collection.children.link(coll)
    for o in list(coll.objects): bpy.data.objects.remove(o, do_unlink=True)
    root = bpy.data.objects.new("shaddai_colosseum_lobby", None); coll.objects.link(root)
    body = mat_body(); em_r = mat_emit("crimson", CRIMSON, 3.5); em_y = mat_emit("gold", PAL["gold"], 10)
    gold = (0.66, 0.53, 0.17); dglass = (0.03, 0.07, 0.08)
    yF = -D                                                     # front face plane
    cw, ch = P["door_c"]; sw, sh, sx_ = P["door_s"]
    parts = {}

    # ---------------- shell: floor, walls with 3 front portals + rear tunnel, front pylons, crimson door frames
    m = MB()
    m.box(-W2 - 2, yF - 6, -0.3, W2 + 2, 0, 0, col="obsidian")                                  # floor + forecourt lip
    for x0, x1 in ((-W2, -sx_ - sw), (-sx_ + sw, -cw), (cw, sx_ - sw), (sx_ + sw, W2)):            # front piers
        m.box(x0, yF, 0, x1, yF + t, Hs, col="graphite")
    m.box(-cw, yF, ch, cw, yF + t, Hs, col="graphite")                                              # centre lintel
    for sx in (-1, 1):
        m.box(sx * sx_ - sw, yF, sh, sx * sx_ + sw, yF + t, Hs, col="graphite")                     # side lintels
        m.box(min(sx * W2, sx * (W2 - t)), yF, 0, max(sx * W2, sx * (W2 - t)), 0, Hs, col="graphite")   # side walls
    m.box(-W2, -t, P["tunnel_h"], W2, 0, Hs, col="graphite")                                         # back wall over tunnel
    m.box(-W2, -t, 0, -P["tunnel_half"], 0, P["tunnel_h"], col="graphite")
    m.box(P["tunnel_half"], -t, 0, W2, 0, P["tunnel_h"], col="graphite")
    # crimson portal frames (front face) + tunnel frame (inside face)
    def frame(xc, hw_, h_, y, inward):
        dy = 0.06 if inward else -0.06
        ya, yb = min(y, y + dy), max(y, y + dy)
        m.box(xc - hw_ - 0.45, ya, 0, xc - hw_ - 0.15, yb, h_ + 0.3, mat=1)
        m.box(xc + hw_ + 0.15, ya, 0, xc + hw_ + 0.45, yb, h_ + 0.3, mat=1)
        m.box(xc - hw_ - 0.45, ya, h_ + 0.15, xc + hw_ + 0.45, yb, h_ + 0.45, mat=1)
    frame(0, cw, ch, yF, False); frame(-sx_, sw, sh, yF, False); frame(sx_, sw, sh, yF, False)
    frame(0, P["tunnel_half"], P["tunnel_h"], -t, False)
    # front pylons: chamfered towers proud of the facade, gold caps, crimson spines
    for px in (-21.5, -9.5, 9.5, 21.5):
        m.prism([(px + a, yF - 1.2 + b) for a, b in chamfer_rect(3.2, 2.8, 0.7)], 0, Hs + 6, col="graphite", bottom=False)
        m.prism([(px + a, yF - 1.2 + b) for a, b in chamfer_rect(3.6, 3.2, 0.8)], Hs + 6, Hs + 7.2, col=gold, bottom=True)
        m.prism([(px + a, yF - 1.2 + b) for a, b in chamfer_rect(2.0, 1.8, 0.5)], Hs + 7.2, Hs + 9.0, col="obsidian")
        m.box(px - 0.12, yF - 2.66, 1.0, px + 0.12, yF - 2.6, Hs + 5.2, mat=1)
    # forecourt inlay: gold rule lines leading to the doors (albedo, not emissive)
    for gx in (-sx_, 0, sx_):
        m.box(gx - 0.08, yF - 6, 0, gx + 0.08, yF, 0.015, col=gold, bottom=False)
    parts["shell"] = m.finish("lobby_shell", [body, em_r], coll)

    # ---------------- vault: barrel over the 60 m span, skin + gold ribs with glowing inner edges + gold skylight
    m = MB(); n = 24
    arc = [(W2 * math.cos(math.pi * k / n), Hs + (H - Hs) * math.sin(math.pi * k / n)) for k in range(n + 1)]
    band(m, arc, 0.35, yF + 0.2, -0.2, 0, dglass)                                                 # skin
    for i in range(P["ribs"]):
        y = yF + 0.6 + i * (D - 1.2) / (P["ribs"] - 1)
        band(m, arc, 1.3, y - 0.35, y + 0.35, 0, gold)                                             # rib
        band(m, offset_path(arc, -0.72), 0.12, y - 0.12, y + 0.12, 1)                             # glow edge (inside)
    m.box(-0.7, yF + 0.6, H - 0.85, 0.7, -0.6, H - 0.6, mat=1)                                     # skylight spine
    # lunettes: front = dark glass with gold mullions, back = solid
    m.profile_y(ccw([(x * 0.985, z) for x, z in arc]), yF + 0.4, yF + 0.6, 0, dglass)
    m.profile_y(ccw([(x * 0.985, z) for x, z in arc]), -0.8, -0.2, 0, "graphite")
    for k in range(-3, 4):
        x = k * 7.0; ztop = Hs + (H - Hs) * math.sqrt(max(0, 1 - (x / W2) ** 2))
        m.box(x - 0.18, yF + 0.3, Hs, x + 0.18, yF + 0.7, ztop - 0.3, col=gold)
    parts["vault"] = m.finish("lobby_vault", [body, em_y], coll)

    # ---------------- props: colonnades, ticket counters, banners
    m = MB()
    for sx in (-1, 1):
        for i in range(P["cols"]):
            y = yF + 4 + i * (D - 8) / (P["cols"] - 1); x = sx * (W2 - 6)
            ring = [(x + a, y + b) for a, b in poly(1.8, 1.8, 0.53)]
            m.prism(ring, 0, Hs - 1.2, col="graphite", bottom=False)
            m.prism([(x + a, y + b) for a, b in poly(2.6, 2.6, 0.76)], Hs - 1.2, Hs, col=gold, bottom=True)
            m.prism([(x + a, y + b) for a, b in poly(1.9, 1.9, 0.56)], 3.0, 3.25, 1, bottom=True)   # crimson ring
        cx = sx * 15
        m.box(cx - 3.5, yF + 7, 0, cx + 3.5, yF + 9, 1.1, col="graphite")                           # ticket counter
        m.box(cx - 3.6, yF + 6.9, 1.1, cx + 3.6, yF + 9.1, 1.2, col=gold)
        m.box(cx - 3.4, yF + 6.86, 0.55, cx + 3.4, yF + 6.9, 0.7, mat=1)
        for bx in (10, 18):                                                                          # banners
            m.box(sx * bx - 0.7, -t - 0.08, 4, sx * bx + 0.7, -t - 0.02, 14, mat=1)
            m.box(sx * bx - 0.85, -t - 0.12, 14, sx * bx + 0.85, -t - 0.02, 14.4, col=gold)
    # floor emblem: crimson octagon ring + gold inner ring
    for r_, mat_, col_ in ((7.0, 1, "obsidian"), (5.6, 0, gold)):
        pts_o = [(r_ * math.cos(math.pi / 8 + k * math.pi / 4), -D / 2 + r_ * math.sin(math.pi / 8 + k * math.pi / 4)) for k in range(8)]
        pts_i = [(px * (r_ - 0.3) / r_, -D / 2 + (py + D / 2) * (r_ - 0.3) / r_) for px, py in pts_o]
        for k in range(8):
            j = (k + 1) % 8
            m.prism(ccw([pts_o[k], pts_o[j], pts_i[j], pts_i[k]]), 0, 0.02, mat_, col_)
    parts["props"] = m.finish("lobby_props", [body, em_r], coll)

    for o in parts.values(): o.parent = root
    hooks = {"door_main": (0, yF - 1, 0), "door_left": (-sx_, yF - 1, 0), "door_right": (sx_, yF - 1, 0),
             "tunnel_arena": (0, -t, 0), "hook_metro_pad": (24, -14, 0), "slot_holo_crown": (0, yF - 3, Hs + 7),
             "slot_sign_colosseum": (0, yF - 0.1, ch + 1.0), "hook_ticket_l": (-15, yF + 6, 0), "hook_ticket_r": (15, yF + 6, 0)}
    for nm, loc in hooks.items():
        e = bpy.data.objects.new(nm, None); coll.objects.link(e); e.parent = root; e.location = loc; e.empty_display_size = 1.5
    return root, coll, parts, P
