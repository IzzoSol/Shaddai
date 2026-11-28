# SHADDAI Kit 21 - Quill Forest pod homes (owner ref: capsule homes with shingled metal shells, big glass fronts, wooden
# wrap-around decks + stairs, pine forest). Walk-in shells: floor at deck height 0.9 m, door 2.4 x 2.6 in the glass front
# (faces three +z = Blender -Y), interiors-v3 furnishes in code. Origin = footprint centre on the ground.
# Run after k1_tower.py is exec'd (MB, mat_body, mat_emit, srgb_to_lin).
import bpy, math
from mathutils import Vector

def _hx(h): return srgb_to_lin((((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255))
SHELL, SHELL2, WOOD, WOOD2, GLASSC, DARK, NAVY = (_hx(0xc7ccd2), _hx(0x9aa2ab), _hx(0x9a6a3e), _hx(0x7a522e),
                                                  (0.05, 0.12, 0.14), _hx(0x2a2e33), _hx(0x1d2a44))
DECK = 0.9


def pod(m, L, W, H, n=18, k=24):
    """Capsule shell: superellipse half cross-section (x across, z up) lofted along Y with rounded back/front ends.
    Front end (-Y) stays open for the glass wall. Shingle banding via alternating vertex colour per row."""
    rows = []
    for j in range(k + 1):
        t = j / k; y = -L / 2 + L * t
        # egg profile: full at the glass front, belly at ~35%, smooth taper to a rounded back
        e = 0.82 + 0.18 * math.sin(math.pi * min(1.0, t / 0.7)) if t < 0.7 else 0.82 * max(0.0, math.cos((t - 0.7) / 0.3 * math.pi / 2)) ** 0.55
        e = max(e, 0.04)
        w, h = W / 2 * (0.6 + 0.4 * e) if t < 0.95 else W / 2 * e, H * e
        ring = []
        for i in range(n + 1):
            a = math.pi * i / n; ca, sa = math.cos(a), math.sin(a)
            ring.append((w * math.copysign(abs(ca) ** 0.8, ca), y, DECK + h * abs(sa) ** 0.85))
        rows.append(ring)
    for j in range(k):
        for i in range(n):
            col = SHELL if j % 2 else _hx(0xb8bec6)                                                               # shingle rows along the length
            if i in (n // 2 - 1, n // 2) and 3 < j < k - 6: col = NAVY                                        # solar/skylight strip on the crown
            q = [rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]]
            f = m.quad(q[::-1], 0, col); f.smooth = True                                                        # outward winding
            m.quad([(x * 0.95, y, DECK + (z - DECK) * 0.95) for x, y, z in q], 0, WOOD2)                   # inner face, 5% inset (walk-in, no z-fight)
    return rows[0]                                                                                               # front rim


def front_glass(m, rim, door_w=2.4, door_h=2.6):
    """Glass wall closing the front rim, with a door gap at the centre; brass mullions."""
    y = rim[0][1]
    pts = [(p[0], p[2]) for p in rim]
    for i in range(len(pts) - 1):
        (x0, z0), (x1, z1) = pts[i], pts[i + 1]
        xm = (x0 + x1) / 2
        if abs(xm) < door_w / 2:
            if max(z0, z1) <= DECK + door_h: continue
            q = [(x0, y, DECK + door_h), (x1, y, DECK + door_h), (x1, y, z1), (x0, y, z0)]
        else:
            q = [(x0, y, DECK), (x1, y, DECK), (x1, y, z1), (x0, y, z0)]
        m.quad(q, 0, GLASSC); m.quad(q[::-1], 0, GLASSC)
        m.box(x0 - 0.04, y - 0.06, DECK, x0 + 0.04, y + 0.02, z0, col=_hx(0xb08a3e))
    for sx in (-1, 1):                                                                                          # door frame glow
        m.box(sx * door_w / 2 - 0.06, y - 0.08, DECK, sx * door_w / 2 + 0.06, y, DECK + door_h + 0.05, mat=1)
    m.box(-door_w / 2, y - 0.08, DECK + door_h, door_w / 2, y, DECK + door_h + 0.1, mat=1)


def deck(m, L, W, front_ext=3.2, side_ext=1.6, stairs_side=-1):
    x0, x1, y0, y1 = -W / 2 - side_ext, W / 2 + side_ext, -L / 2 - front_ext, L / 2 + 0.5
    m.box(x0, y0, DECK - 0.25, x1, y1, DECK, col=WOOD)
    for k in range(int((x1 - x0) / 0.5)):                                                                      # plank lines
        x = x0 + 0.25 + k * 0.5; m.box(x - 0.01, y0, DECK, x + 0.01, y0 + front_ext, DECK + 0.005, col=WOOD2, bottom=False)
    for x in (x0 + 0.3, x1 - 0.3):
        for y in (y0 + 0.3, y1 - 0.3): m.box(x - 0.15, y - 0.15, 0, x + 0.15, y + 0.15, DECK - 0.25, col=WOOD2)
    for x in (x0, x1):                                                                                          # side rails
        m.box(x - 0.04, y0, DECK + 0.95, x + 0.04, y0 + front_ext, DECK + 1.02, col=WOOD2)
    m.box(x0, y0 - 0.04, DECK + 0.95, -1.4, y0 + 0.04, DECK + 1.02, col=WOOD2)
    m.box(1.4, y0 - 0.04, DECK + 0.95, x1, y0 + 0.04, DECK + 1.02, col=WOOD2)
    for x in [x0 + i * 0.9 for i in range(int((x1 - x0) / 0.9) + 1)]:
        if abs(x) < 1.4: continue
        m.box(x - 0.03, y0 - 0.03, DECK, x + 0.03, y0 + 0.03, DECK + 0.95, col=WOOD2)
    steps = 5; rise = DECK / steps                                                                             # front stairs (centre)
    for i in range(steps):
        m.box(-1.3, y0 - (steps - i) * 0.32, 0, 1.3, y0 - (steps - i - 1) * 0.32, rise * (i + 1), col=WOOD if i % 2 else WOOD2)
    return (0, y0 - steps * 0.32)


HOMES = {"pod_small": (7.0, 5.0, 3.6), "pod_long": (11.0, 6.0, 4.2), "pod_grand": (14.0, 8.5, 5.4)}


def build_forest_homes():
    coll = bpy.data.collections.get("K21_forest_homes") or bpy.data.collections.new("K21_forest_homes")
    if coll.name not in bpy.context.scene.collection.children: bpy.context.scene.collection.children.link(coll)
    for o in list(coll.objects): bpy.data.objects.remove(o, do_unlink=True)
    root = bpy.data.objects.new("shaddai_forest_homes", None); coll.objects.link(root)
    body = mat_body(); em = mat_emit("forest_door", (0.35, 1.0, 0.6), 2.0)
    out = {}
    for name, (L, W, H) in HOMES.items():
        m = MB()
        rim = pod(m, L, W, H)
        front_glass(m, rim)
        door = deck(m, L, W)
        m.box(-W / 2 + 0.4, -L / 2 + 0.2, DECK - 0.05, W / 2 - 0.4, L / 2 - 1.0, DECK, col=WOOD2)              # interior floor
        o = m.finish("home_forest_" + name, [body, em], coll); o.parent = root; out[name] = o
        e = bpy.data.objects.new("door_forest_" + name, None); coll.objects.link(e); e.parent = o; e.location = (door[0], door[1] - 0.4, 0)
        e2 = bpy.data.objects.new("hook_interior_forest_" + name, None); coll.objects.link(e2); e2.parent = o; e2.location = (0, 0, DECK)
    return root, coll, out
