# SHADDAI Kit 10 - realm city buildings: shop / hall / tower per realm, hollow walk-in shells.
# Run inside Blender 5.x after k1_tower.py, k6_race.py AND k8_realm_stations.py are exec'd (reuses MB, mat_body,
# mat_emit, ccw, band, offset_path, REALMS, profile, _s, _e). Contract = world-interiors-v3.js: doorW 3.0, ground-floor
# ceiling 4.0 m; interiors v3 furnishes the room in code, so the GLB is the shell: walls, door opening (front = -Y =
# three.js +z), windows, storey glow lines, realm roof. Origin = footprint centre on the ground.
import bpy, math

KINDS = {"shop": dict(w=14.0, d=12.0, storeys=2, sh=4.2, roof=4.5),
         "hall": dict(w=24.0, d=18.0, storeys=1, sh=9.0, roof=7.0),
         "tower": dict(w=16.0, d=16.0, storeys=6, sh=3.8, roof=6.0)}
DOOR_W, DOOR_H, WALL = 3.0, 3.4, 0.5


def _roof(m, style, w, d, z0, H, ribc, bodyc):
    """Realm roof over a w x d footprint starting at z0 (solid, extruded along Y)."""
    R = w / 2 + 0.4
    if style in ("crystal", "shards"):
        n = 6 if style == "crystal" else 4
        pts = [(R * 0.98 * math.cos(math.pi * 2 * k / n + 0.3), (d / 2 + 0.4) * math.sin(math.pi * 2 * k / n + 0.3)) for k in range(n)]
        m.prism(pts, z0, z0 + 0.6, 0, ribc, bottom=True)
        tip = [(x * 0.35, y * 0.35) for x, y in pts]
        for k in range(n):                                         # faceted pyramid crown
            j = (k + 1) % n
            m.quad([(pts[k][0], pts[k][1], z0 + 0.6), (pts[j][0], pts[j][1], z0 + 0.6), (tip[j][0], tip[j][1], z0 + H), (tip[k][0], tip[k][1], z0 + H)], 0, bodyc)
        m.prism(tip, z0 + H, z0 + H + 0.2, 0, ribc)
        return z0 + H
    prof = profile(style, R, H, z0)
    poly_ = [(prof[0][0], z0)] + prof + [(prof[-1][0], z0)] if prof[0][1] > z0 + 0.01 or prof[-1][1] > z0 + 0.01 else list(prof)
    clean = []
    for p in poly_:
        if not clean or abs(p[0] - clean[-1][0]) + abs(p[1] - clean[-1][1]) > 1e-4: clean.append(p)
    if abs(clean[0][0] - clean[-1][0]) + abs(clean[0][1] - clean[-1][1]) < 1e-4: clean.pop()
    m.profile_y(ccw(clean), -d / 2 - 0.4, d / 2 + 0.4, 0, bodyc)
    for y in (-d / 2 - 0.45, d / 2 + 0.05):                       # trim band on both gables
        band(m, prof, 0.3, y, y + 0.4, 0, ribc)
    return max(p[1] for p in prof)


def build_realm_building(realm, kind, seed=0):
    Z = REALMS[realm]; K = KINDS[kind]; style = Z["style"]
    w, d, ns, sh = K["w"], K["d"], K["storeys"], K["sh"]
    name = f"shaddai_bld_{realm}_{kind}"
    coll = bpy.data.collections.get("K10_realm_buildings") or bpy.data.collections.new("K10_realm_buildings")
    if coll.name not in bpy.context.scene.collection.children: bpy.context.scene.collection.children.link(coll)
    old = bpy.data.objects.get(name)
    if old:
        for ch in list(old.children_recursive): bpy.data.objects.remove(ch, do_unlink=True)
        bpy.data.objects.remove(old, do_unlink=True)
    body, ribc, basec = _s(Z["body"]), _s(Z["rib"]), _s(Z["plat"])
    glass = (0.02, 0.05, 0.06) if realm not in ("arctic", "ocean", "suburb") else (0.10, 0.22, 0.28)
    em = mat_emit("realm_" + realm, _e(Z["glow"]), 4 if realm != "grid" else 6)
    m = MB(); W2, D2, t = w / 2, d / 2, WALL; Ht = ns * sh

    m.box(-W2 - 0.6, -D2 - 0.6, -0.3, W2 + 0.6, D2 + 0.6, 0.15, col=basec)              # plinth / floor
    if kind != "hall":
        m.box(-W2 + t, -D2 + t, 4.0, W2 - t, D2 - t, 4.25, col=ribc)                   # ground-floor ceiling (4 m)
    # walls: back + sides solid shells; front split around the door
    m.box(-W2, D2 - t, 0.15, W2, D2, Ht, col=body)
    for sx in (-1, 1):
        m.box(min(sx * W2, sx * (W2 - t)), -D2, 0.15, max(sx * W2, sx * (W2 - t)), D2, Ht, col=body)
    m.box(-W2, -D2, 0.15, -DOOR_W / 2, -D2 + t, Ht, col=body)
    m.box(DOOR_W / 2, -D2, 0.15, W2, -D2 + t, Ht, col=body)
    m.box(-DOOR_W / 2, -D2, DOOR_H, DOOR_W / 2, -D2 + t, Ht, col=body)
    # door frame glow + canopy
    m.box(-DOOR_W / 2 - 0.25, -D2 - 0.06, 0.15, -DOOR_W / 2 - 0.08, -D2, DOOR_H + 0.2, mat=1)
    m.box(DOOR_W / 2 + 0.08, -D2 - 0.06, 0.15, DOOR_W / 2 + 0.25, -D2, DOOR_H + 0.2, mat=1)
    m.box(-DOOR_W / 2 - 0.25, -D2 - 0.06, DOOR_H + 0.05, DOOR_W / 2 + 0.25, -D2, DOOR_H + 0.22, mat=1)
    m.box(-DOOR_W / 2 - 1.2, -D2 - 2.2, DOOR_H + 0.5, DOOR_W / 2 + 1.2, -D2, DOOR_H + 0.8, col=ribc)
    # windows (inset dark glass on the outer face) per storey, storey glow lines
    for s in range(ns):
        z0 = s * sh
        wh = min(2.2, sh * 0.55) if kind != "hall" else sh * 0.6
        zw = z0 + (sh - wh) / 2 + (0.3 if s == 0 else 0)
        # ribbon glazing: one continuous band per face per storey (reads futuristic, not punched-window houses)
        for y, dy in ((-D2, -0.04), (D2, 0.04)):
            if s == 0 and y < 0:                                   # front ground floor: glazing either side of the door
                for xa, xb in ((-W2 + 0.9, -DOOR_W / 2 - 0.9), (DOOR_W / 2 + 0.9, W2 - 0.9)):
                    if xb - xa > 0.8: m.box(xa, min(y, y + dy), zw, xb, max(y, y + dy), zw + wh, col=glass, bottom=False, top=False)
            else:
                m.box(-W2 + 0.9, min(y, y + dy), zw, W2 - 0.9, max(y, y + dy), zw + wh, col=glass, bottom=False, top=False)
        for x, dx in ((-W2, -0.04), (W2, 0.04)):
            m.box(min(x, x + dx), -D2 + 0.9, zw, max(x, x + dx), D2 - 0.9, zw + wh, col=glass, bottom=False, top=False)
        if s > 0:
            m.box(-W2 - 0.08, -D2 - 0.08, z0 - 0.1, W2 + 0.08, D2 + 0.08, z0 + 0.06, mat=1)
    m.box(-W2 - 0.15, -D2 - 0.15, Ht - 0.3, W2 + 0.15, D2 + 0.15, Ht, col=ribc)         # cornice
    for sx in (-1, 1):                                                                  # glowing corner fins
        for sy in (-1, 1):
            cx, cy = sx * (W2 + 0.05), sy * (D2 + 0.05)
            m.box(cx - 0.12, cy - 0.12, 0.4, cx + 0.12, cy + 0.12, Ht - 0.4, mat=1)
    top = _roof(m, style, w, d, Ht, K["roof"], ribc, body)
    # realm signature props
    if style == "sawtooth":
        m.prism([(W2 * 0.5 + 0.7 * math.cos(k * math.pi / 4), 0.7 * math.sin(k * math.pi / 4)) for k in range(8)], Ht, top + 4, 0, ribc)
        m.prism([(W2 * 0.5 + 0.8 * math.cos(k * math.pi / 4), 0.8 * math.sin(k * math.pi / 4)) for k in range(8)], top + 4, top + 4.3, 1, bottom=True)
    if style == "gothic":
        for sx in (-1, 1):
            for sy in (-1, 1):
                m.prism([(sx * W2 + 0.4 * math.cos(k * math.pi / 2), sy * D2 + 0.4 * math.sin(k * math.pi / 2)) for k in range(4)], Ht, Ht + 4.5, 0, ribc)
    if style == "shards":
        for k in range(3):
            z0 = top + 2 + k * 1.2
            m.prism([((k - 1) * 2.5 + 0.7 * math.cos(a * math.pi / 2 + 0.4), 0.7 * math.sin(a * math.pi / 2 + 0.4)) for a in range(4)], z0, z0 + 1.8, 1, bottom=True)
    if style == "sail":
        m.box(W2 - 0.3, -0.3, Ht, W2 + 0.3, 0.3, top + 5, col=ribc); m.box(W2 - 0.12, -0.12, top + 5, W2 + 0.12, 0.12, top + 5.8, mat=1)
    if style == "aframe":
        for x in (-DOOR_W / 2 - 1.0, DOOR_W / 2 + 1.0):
            m.prism([(x + 0.3 * math.cos(k * math.pi / 3), -D2 - 1.6 + 0.3 * math.sin(k * math.pi / 3)) for k in range(6)], DOOR_H - 0.3, DOOR_H + 0.3, 1, bottom=True)
    ob = m.finish(name, [mat_body(), em], coll)
    for nm, loc in {f"door_{realm}_{kind}": (0, -D2 - 0.5, 0.15), f"slot_sign_{realm}_{kind}": (0, -D2 - 0.1, DOOR_H + 1.6),
                    f"hook_interior_{realm}_{kind}": (0, 0, 0.15)}.items():
        e = bpy.data.objects.new(nm, None); coll.objects.link(e); e.parent = ob; e.location = loc
    return ob, dict(K, height=round(top, 2), door=[DOOR_W, DOOR_H], ceil=4.0)
