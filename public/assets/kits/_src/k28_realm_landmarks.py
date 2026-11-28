# SHADDAI Kit 28 - realm LANDMARKS: one hero industrial/civic set per realm, matched to the owner's realm reference plates
# (2026-10-22: EMBERFALL FORGE STATION - smelter, stacks, ore rail, conveyor, lava channel). The K10 towns are generic shells;
# these give each realm its silhouette. Run inside Blender 5.x after k1_tower.py, k6_race.py and k8_realm_stations.py are
# exec'd (reuses MB, mat_body, mat_emit, REALMS, _s, _e). Contract = K10: origin = footprint centre on the ground, front = -Y
# (= three.js +z), walk-in doors 3.0 x 3.4 m with a door_* hook. Exported to public/assets/kits/shaddai_realm_landmarks_<realm>_v01.glb
# and placed in the world by public/world-realm-dress.js (Blender DRESS_<realm> -> realm-dress-v1.json). Fixes are param changes.
import bpy, math

DOOR_W, DOOR_H = 3.0, 3.4


def _octo(cx, cy, r, n=8, a0=math.pi / 8):
    return [(cx + r * math.cos(a0 + k * 2 * math.pi / n), cy + r * math.sin(a0 + k * 2 * math.pi / n)) for k in range(n)]


def fix_vertex_colors(ob):
    """MB.finish (k1_tower.py) writes LINEAR colours into a BYTE colour layer, which Blender stores as sRGB -> every value is
    linearized twice (measured 2026-10-22: wall albedo 0.10 linear landed at 0.004, ~25x too dark; shipped K10 GLBs show the same).
    Re-store each corner so the colour Blender reads (and the glTF exporter writes as linear COLOR_0) is the intended one."""
    a = ob.data.color_attributes.get("Col")
    if not a or a.data_type != "BYTE_COLOR": return 0
    for d in a.data: d.color = tuple(d.color_srgb)
    ca = ob.data.color_attributes; ca.active_color = a; ca.render_color_index = ca.find("Col")   # bm.to_mesh leaves no active layer -> the
    return len(a.data)                                                                           # body material (reads the active one) showed black


def _coll(name):
    c = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    if c.name not in bpy.context.scene.collection.children: bpy.context.scene.collection.children.link(c)
    return c


def _clear(name):
    old = bpy.data.objects.get(name)
    if old:
        for ch in list(old.children_recursive): bpy.data.objects.remove(ch, do_unlink=True)
        bpy.data.objects.remove(old, do_unlink=True)


def build_emberfall_forge(seed=0, smelter_w=24.0, smelter_d=18.0, smelter_h=14.0, stacks=(30.0, 36.0, 30.0)):
    """EMBERFALL FORGE STATION: smelter hall (walk-in), 3 stacks, hopper + conveyor, lava channel, ore rail + carts, ore mounds."""
    Z = REALMS["volcano"]; name = "shaddai_landmark_volcano_forge"; coll = _coll("K28_realm_landmarks"); _clear(name)
    # TURTLE pass 2026-10-22: body lifted to read against night lava, soot deepened for separation, one restrained ember glow
    body, rib, plat = _s(0x5a453b), _s(Z["rib"]), _s(Z["plat"])
    soot, steel, glass = _s(0x151110), _s(0x6e6a66), (0.012, 0.018, 0.022)
    em = mat_emit("k28_ember", _s(0xff6a30), 2.5)                   # LINEAR #FF6A30 (sRGB fed raw reads washed peach)
    m = MB(); W2, D2, t, H = smelter_w / 2, smelter_d / 2, 0.5, smelter_h

    # -- yard slab (keeps the complex reading as one built place on the lava ground)
    m.box(-34, -24, -0.3, 34, 16, 0.12, col=plat)
    # -- smelter hall: shell with a front door opening (same contract as K10)
    m.box(-W2, D2 - t, 0.12, W2, D2, H, col=body)
    for sx in (-1, 1): m.box(min(sx * W2, sx * (W2 - t)), -D2, 0.12, max(sx * W2, sx * (W2 - t)), D2, H, col=body)
    m.box(-W2, -D2, 0.12, -DOOR_W / 2, -D2 + t, H, col=body); m.box(DOOR_W / 2, -D2, 0.12, W2, -D2 + t, H, col=body)
    m.box(-DOOR_W / 2, -D2, DOOR_H, DOOR_W / 2, -D2 + t, H, col=body)
    for x0 in (-DOOR_W / 2 - 0.25, DOOR_W / 2 + 0.08): m.box(x0, -D2 - 0.06, 0.12, x0 + 0.17, -D2, DOOR_H + 0.2, mat=1)
    m.box(-DOOR_W / 2 - 0.25, -D2 - 0.06, DOOR_H + 0.05, DOOR_W / 2 + 0.25, -D2, DOOR_H + 0.22, mat=1)
    m.box(-DOOR_W / 2 - 2.0, -D2 - 3.0, DOOR_H + 0.6, DOOR_W / 2 + 2.0, -D2, DOOR_H + 1.0, col=rib)          # heavy canopy
    # buttress piers + lava-glow vent slots along both long sides (the "furnace is lit" read)
    for sx in (-1, 1):
        for k in range(4):
            y0 = -D2 + 2.4 + k * (smelter_d - 4.8) / 3
            xo = sx * (W2 + 0.04)
            m.box(min(xo, xo + sx * 0.06), y0 - 1.2, 1.6, max(xo, xo + sx * 0.06), y0 + 1.2, 2.4, mat=1)   # glowing vent slot
            m.box(min(xo, xo + sx * 0.9), y0 - 1.6, 2.4, max(xo, xo + sx * 0.9), y0 + 1.6, 2.7, col=rib)   # vent hood
        for k in range(6):                                                                             # buttress piers
            y = -D2 + 0.6 + k * (smelter_d - 1.2) / 5
            m.box(min(sx * W2, sx * (W2 + 1.0)), y - 0.5, 0.12, max(sx * W2, sx * (W2 + 1.0)), y + 0.5, H - 1.5, col=rib, ao="bot")
    # front facade: pilasters and tall glowing furnace slits either side of the door
    for x in (-W2 + 0.6, -7.0, 7.0, W2 - 0.6):
        m.box(x - 0.6, -D2 - 0.7, 0.12, x + 0.6, -D2, H - 0.4, col=rib, ao="bot")
    for x in (-10.0, -4.2, 4.2, 10.0):
        m.box(x - 0.35, -D2 - 0.05, 4.2, x + 0.35, -D2, H - 3.0, mat=1)
    # front glow: furnace light spilling over the door + a hot band under the cornice
    m.box(-W2 + 1, -D2 - 0.05, H - 2.2, W2 - 1, -D2, H - 1.8, mat=1)
    m.box(-W2 - 0.2, -D2 - 0.2, H - 0.4, W2 + 0.2, D2 + 0.2, H, col=rib)                                 # cornice
    # sawtooth roof: 4 teeth running across the hall, steep face glazed with furnace glow
    teeth = 4; tw = smelter_d / teeth
    for k in range(teeth):
        y0 = -D2 + k * tw; y1 = y0 + tw
        m.quad([(-W2, y0, H + 3.2), (W2, y0, H + 3.2), (W2, y1, H), (-W2, y1, H)], 0, soot)            # long slope, falls away from the town
        m.quad([(-W2, y0, H), (W2, y0, H), (W2, y0, H + 3.2), (-W2, y0, H + 3.2)], 0, glass)            # steep glazed face toward the town: dark glass
        m.box(-W2 + 0.4, y0 - 0.06, H + 0.15, W2 - 0.4, y0 - 0.01, H + 0.5, mat=1)                         # furnace light at the sill only
        m.quad([(-W2, y1, H), (-W2, y0, H), (-W2, y0, H + 3.2)], 0, rib)                                 # gable, faces -X
        m.quad([(W2, y0, H), (W2, y1, H), (W2, y0, H + 3.2)], 0, rib)                                    # gable, faces +X
    # -- stacks: octagonal chimneys behind the hall, ring bands + glowing lips
    for i, (sx, h) in enumerate(zip((-7.5, 0.0, 7.5), stacks)):
        r = 1.9 if i == 1 else 1.6; cy = D2 + 2.6
        m.prism(_octo(sx, cy, r + 0.6), 0.12, 3.0, 0, rib, ao="bot")                                     # plinth
        m.prism(_octo(sx, cy, r), 3.0, h, 0, soot, ao="bot")
        for zb in (h * 0.35, h * 0.7): m.prism(_octo(sx, cy, r + 0.18), zb, zb + 0.6, 0, steel)
        m.prism(_octo(sx, cy, r + 0.25), h - 0.6, h, 1, bottom=True)                                     # glowing lip
        m.box(sx - 0.25, cy - r - 0.3, h * 0.12, sx + 0.25, cy - r - 0.05, h * 0.9, col=steel)          # service ladder rail
    for sx in (-7.5, 0.0, 7.5):                                                                     # flue ducts, hall -> stacks
        r = 1.9 if sx == 0.0 else 1.6
        m.box(sx - 0.7, D2, 8.0, sx + 0.7, D2 + 2.6 - r, 9.6, col=steel)
        m.box(sx - 0.8, D2 + 2.6 - r - 0.3, 7.8, sx + 0.8, D2 + 2.6 - r, 9.8, col=rib)
    cx0 = -W2 - 3.2                                                                                  # catwalk along the left wall, z = 6
    m.box(cx0, -D2 + 1.0, 5.85, -W2, D2 - 1.0, 6.05, col=steel)
    for k in range(7):
        y = -D2 + 1.0 + k * (smelter_d - 2.0) / 6
        m.box(cx0 - 0.08, y - 0.08, 6.05, cx0 + 0.08, y + 0.08, 7.1, col=steel)                    # rail posts
        m.box(cx0 + 0.6 - 0.12, y - 0.12, 0.12, cx0 + 0.6 + 0.12, y + 0.12, 5.85, col=steel)       # supports
    m.box(cx0 - 0.06, -D2 + 1.0, 6.95, cx0 + 0.06, D2 - 1.0, 7.1, col=steel)                        # hand rail
    for k in range(12):                                                                              # stair up from the front
        z = 0.12 + k * 0.5; y = -D2 - 5.0 + k * 0.5
        m.box(cx0, y, z, cx0 + 2.4, y + 0.55, z + 0.18, col=steel)
    gy0, gy1 = -24.5, -17.5                                                                          # gantry crane over the ore rail
    for gx in (3.0, 18.5):
        for gy in (gy0, gy1): m.box(gx - 0.35, gy - 0.35, 0.12, gx + 0.35, gy + 0.35, 9.0, col=rib, ao="bot")
        m.box(gx - 0.45, gy0 - 0.45, 8.6, gx + 0.45, gy1 + 0.45, 9.4, col=rib)
    m.box(2.5, -21.6, 9.4, 19.0, -20.4, 10.4, col=steel)                                             # bridge beam
    m.box(10.2, -21.9, 8.2, 11.8, -20.1, 9.4, col=soot); m.box(10.6, -21.4, 8.0, 11.4, -20.6, 8.2, mat=1)   # hoist + work light
    for bx in (-33.4, 33.0): m.box(bx, -22.3, 0.12, bx + 0.4, -19.7, 1.2, col=rib)                   # buffer stops
    # -- hopper + conveyor (right front): ore goes up the belt into the furnace
    hx, hy = W2 + 7.0, -D2 + 4.0
    for sx in (-1, 1):
        for sy in (-1, 1): m.box(hx + sx * 2.6 - 0.25, hy + sy * 2.6 - 0.25, 0.12, hx + sx * 2.6 + 0.25, hy + sy * 2.6 + 0.25, 6.0, col=steel)
    top = [(hx - 3.2, hy - 3.2), (hx + 3.2, hy - 3.2), (hx + 3.2, hy + 3.2), (hx - 3.2, hy + 3.2)]
    bot = [(hx - 1.0, hy - 1.0), (hx + 1.0, hy - 1.0), (hx + 1.0, hy + 1.0), (hx - 1.0, hy + 1.0)]
    for k in range(4):
        j = (k + 1) % 4
        m.quad([(bot[k][0], bot[k][1], 6.0), (bot[j][0], bot[j][1], 6.0), (top[j][0], top[j][1], 9.5), (top[k][0], top[k][1], 9.5)], 0, rib)
    m.prism(top, 9.5, 9.9, 1, bottom=True)                                                                 # glowing ore surface
    # conveyor: inclined truss from a ground feeder (x = hx + 16) up to the hopper lip, then a chute into the hall wall
    x0, z0, x1, z1, n = hx + 16.0, 0.9, hx + 3.0, 10.2, 8
    for k in range(n):
        a, b = k / n, (k + 1) / n
        xa, xb, za, zb = x0 + (x1 - x0) * a, x0 + (x1 - x0) * b, z0 + (z1 - z0) * a, z0 + (z1 - z0) * b
        m.quad([(xa, hy - 0.9, za), (xb, hy - 0.9, zb), (xb, hy + 0.9, zb), (xa, hy + 0.9, za)], 0, soot)        # belt
        for sy in (-1, 1): m.quad([(xa, hy + sy * 1.0, za), (xb, hy + sy * 1.0, zb), (xb, hy + sy * 1.0, zb + 0.7), (xa, hy + sy * 1.0, za + 0.7)], 0, steel)  # side rails
        if k % 2 == 0:
            for sy in (-1, 1): m.box(xa - 0.2, hy + sy * 1.0 - 0.2, 0.12, xa + 0.2, hy + sy * 1.0 + 0.2, za, col=steel)  # legs
    m.box(x0 - 1.5, hy - 2.0, 0.12, x0 + 1.5, hy + 2.0, 1.4, col=rib)                                    # feeder pit
    m.box(W2, hy - 0.8, 7.0, hx - 3.2, hy + 0.8, 8.0, col=steel)                                           # chute into the hall
    # -- lava channel (left front): glowing trench in a dark curb, ending in a cooling pool by the hall
    for x0c, x1c in ((-33.0, -W2 - 1.0),):
        m.box(x0c, -D2 - 4.0, 0.12, x1c, -D2 - 1.6, 0.2, mat=1)                                     # sits ON the yard slab (top 0.12)
        for y in (-D2 - 4.4, -D2 - 1.6): m.box(x0c, y, 0.12, x1c, y + 0.4, 0.6, col=soot)
    m.prism(_octo(-W2 - 4.5, -D2 + 4.0, 3.6, 10), 0.12, 0.2, 1, top=True)
    m.prism(_octo(-W2 - 4.5, -D2 + 4.0, 4.0, 10), 0.12, 0.6, 0, soot, top=False)
    # -- ore rail along the front edge + two carts with glowing ore loads
    ry = -21.0
    for y in (ry - 0.75, ry + 0.75): m.box(-33, y - 0.08, 0.12, 33, y + 0.08, 0.32, col=steel)
    for k in range(34): x = -32.5 + k * 2.0; m.box(x - 0.2, ry - 1.2, 0.12, x + 0.2, ry + 1.2, 0.2, col=soot)
    for cx in (8.0, 13.5):
        m.box(cx - 2.0, ry - 1.1, 0.5, cx + 2.0, ry + 1.1, 2.0, col=rib, ao="bot")
        m.box(cx - 1.8, ry - 0.9, 2.0, cx + 1.8, ry + 0.9, 2.25, mat=1)
    # -- ore mounds by the feeder
    for (cx, cy, r, hh) in ((hx + 20.0, hy + 6.0, 3.2, 2.2), (hx + 23.0, hy - 1.0, 2.4, 1.6), (hx + 18.5, hy - 6.5, 2.0, 1.3)):
        ring = _octo(cx, cy, r, 9, seed * 0.3); tip = (cx, cy, 0.12 + hh)
        for k in range(9):
            j = (k + 1) % 9; m.quad([(ring[k][0], ring[k][1], 0.12), (ring[j][0], ring[j][1], 0.12), tip], 0, soot)
    ob = m.finish(name, [mat_body(), em], coll)
    fix_vertex_colors(ob)
    for nm, loc in {"door_volcano_forge": (0, -D2 - 0.5, 0.12), "slot_sign_volcano_forge": (0, -D2 - 0.1, DOOR_H + 1.6),
                    "hook_interior_volcano_forge": (0, 0, 0.12)}.items():
        e = bpy.data.objects.new(nm, None); coll.objects.link(e); e.parent = ob; e.location = loc
        if nm.startswith("hook_interior_"):                      # walk-in room for world-interiors-v3 (via world-realm-dress.js)
            e["interior_recipe"] = "forge"; e["interior_w"] = smelter_w - 1.0; e["interior_d"] = smelter_d - 1.0; e["interior_h"] = 6.0
    return ob, dict(footprint=[68, 40], height=max(stacks), door=[DOOR_W, DOOR_H])


def export_isolated(ob, path):
    """Export ONLY ob (+ its children) from a throwaway scene: selection/context-proof (2026-10-22: a stale selection in another
    scene leaked the void landmark into every district GLB when the window scene and the script context disagreed)."""
    tmp = bpy.data.scenes.new("_export_tmp")
    try:
        for o in [ob] + list(ob.children_recursive): tmp.collection.objects.link(o)
        ca = ob.data.color_attributes
        if ca.get("Col"): ca.active_color = ca["Col"]; ca.render_color_index = ca.find("Col")
        kw = dict(filepath=path, export_format="GLB", use_selection=False, export_yup=True, export_apply=True, export_extras=True, export_cameras=False, export_lights=False)
        with bpy.context.temp_override(scene=tmp, view_layer=tmp.view_layers[0]):
            try: bpy.ops.export_scene.gltf(export_vertex_color="ACTIVE", **kw)
            except TypeError: bpy.ops.export_scene.gltf(**kw)
    finally:
        bpy.data.scenes.remove(tmp)
    return path


def export_landmark(ob, realm, out_dir=r"C:/Users/Brittany/Shaddai-3d/public/assets/kits"):
    """Export one landmark (with its hooks) as shaddai_realm_landmarks_<realm>_v01.glb. Same exporter settings as K10b/K19.
    vc_linear_ok marks the colours as already correct, so public/kit-color-fix.js leaves this file alone."""
    ob["vc_linear_ok"] = 1
    return export_isolated(ob, out_dir + "/shaddai_realm_landmarks_%s_v01.glb" % realm)
