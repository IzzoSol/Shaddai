# SHADDAI Kit 14 - wheeled agent bots GROK + MUSE (owner refs: Dune Wheel unicycle, orange MQ unicycle blueprint,
# white/gold unicycle blueprint). Run inside Blender 5.x after k1_tower.py AND k5_ships.py are exec'd (reuses MB,
# mat_body, mat_emit, loft, srgb_to_lin). Rigid robots, so the rig is a NODE HIERARCHY with pivots at the joints -
# code rotates nodes directly (no skinning):
#   bot_<id> (root, ground under the wheel) > wheel (spin about X) ; torso (lean/yaw) > head (look) ;
#   torso > arm_L/arm_R (shoulder) > forearm_L/forearm_R (elbow)
# Metres, front = three.js +z = Blender -Y, ~1.75 m tall.
import bpy, math
from mathutils import Vector

def _c(h): return srgb_to_lin((((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255))
BOTS = {
  "grok": dict(name="GROK", shell=0xe0b11c, shell2=0x2a2a2c, joint=0x3a3d42, eye=(0.2, 1.0, 0.45), trim=0x111214,
               pods=True, stripe=None, number="07"),
  "muse": dict(name="MUSE", shell=0xece8de, shell2=0xb08a3e, joint=0x2e3136, eye=(1.0, 0.55, 0.15), trim=0xc9a24a,
               pods=False, stripe=0xd4302a, number=None),
}
WR, WT = 0.42, 0.26          # wheel radius / tyre width


def _sphere(m, c, rx, ry, rz, col, ring=20, rows=10, mat=0, zcut=-1.0):
    """Ellipsoid via loft rows (z from -rz*... to +rz)."""
    st = []
    for i in range(rows + 1):
        t = -math.pi / 2 + math.pi * i / rows
        if math.sin(t) < zcut: continue
        w = max(0.004, rx * math.cos(t)); z = c[2] + rz * math.sin(t)
        st.append((w, z))
    rings = []
    for w, z in st:
        rings.append([(c[0] + w * math.cos(2 * math.pi * k / ring), c[1] + (w * ry / rx) * math.sin(2 * math.pi * k / ring), z) for k in range(ring)])
    for i in range(len(rings) - 1):
        A, B = rings[i], rings[i + 1]
        for k in range(ring):
            j = (k + 1) % ring
            f = m.quad([A[k], A[j], B[j], B[k]], mat, col); f.smooth = True
    if zcut > -1.0:                                   # cap the cut
        ctr = (c[0], c[1], rings[0][0][2]); R0 = rings[0]
        for k in range(ring):
            m.quad([ctr, R0[(k + 1) % ring], R0[k]], mat, col)


def _cyl_x(m, cx, cy, cz, r, x0, x1, col, n=20, mat=0, smooth=True):
    """Cylinder along X (wheel parts)."""
    P = lambda x, k: (x, cy + r * math.cos(2 * math.pi * k / n), cz + r * math.sin(2 * math.pi * k / n))
    for k in range(n):
        j = (k + 1) % n
        f = m.quad([P(x0, k), P(x0, j), P(x1, j), P(x1, k)][::-1], mat, col); f.smooth = smooth
        m.quad([(x0, cy, cz), P(x0, k), P(x0, j)], mat, col)
        m.quad([(x1, cy, cz), P(x1, j), P(x1, k)], mat, col)


def _limb(m, a, b, r, col, n=10):
    """Capsule-ish limb from point a to b (loft along the segment)."""
    a, b = Vector(a), Vector(b); ax = (b - a); L = ax.length; ax.normalize()
    up = Vector((0, 0, 1)) if abs(ax.z) < 0.9 else Vector((1, 0, 0))
    u = ax.cross(up).normalized(); v = ax.cross(u).normalized()
    rings = []
    for t, rr in ((0.0, r * 0.7), (0.12, r), (0.88, r * 0.92), (1.0, r * 0.6)):
        p = a + ax * (L * t)
        rings.append([tuple(p + (u * math.cos(2 * math.pi * k / n) + v * math.sin(2 * math.pi * k / n)) * rr) for k in range(n)])
    for i in range(3):
        A, B = rings[i], rings[i + 1]
        for k in range(n):
            j = (k + 1) % n; f = m.quad([A[k], A[j], B[j], B[k]], 0, col); f.smooth = True
    for e, R in ((0, rings[0]), (3, rings[3])):
        ctr = tuple(sum(p[q] for p in R) / n for q in range(3))
        for k in range(n):
            m.quad([ctr, R[(k + 1) % n], R[k]] if e == 0 else [ctr, R[k], R[(k + 1) % n]], 0, col)


def _node(name, coll, parent=None, loc=(0, 0, 0)):
    o = bpy.data.objects.new(name, None); coll.objects.link(o)
    if parent: o.parent = parent
    o.location = loc; o.empty_display_size = 0.15
    return o


def build_bot(bid):
    B = BOTS[bid]
    coll = bpy.data.collections.get("K14_wheelbots") or bpy.data.collections.new("K14_wheelbots")
    if coll.name not in bpy.context.scene.collection.children: bpy.context.scene.collection.children.link(coll)
    old = bpy.data.objects.get("bot_" + bid)
    if old:
        for ch in list(old.children_recursive): bpy.data.objects.remove(ch, do_unlink=True)
        bpy.data.objects.remove(old, do_unlink=True)
    body = mat_body(); em = mat_emit("bot_eye_" + bid, B["eye"], 6)
    S, S2, J, T = _c(B["shell"]), _c(B["shell2"]), _c(B["joint"]), _c(B["trim"])
    root = _node("bot_" + bid, coll)

    # --- wheel (spins about X): tyre with tread blocks, rim, hub glow ring
    m = MB()
    _cyl_x(m, 0, 0, 0, WR, -WT / 2, WT / 2, _c(0x1a1b1d), n=28)
    for k in range(24):                                              # tread blocks
        a = 2 * math.pi * k / 24; cy, cz = (WR + 0.012) * math.cos(a), (WR + 0.012) * math.sin(a)
        m.box(-WT / 2 + 0.02, cy - 0.03, cz - 0.03, WT / 2 - 0.02, cy + 0.03, cz + 0.03, col=_c(0x101112))
    _cyl_x(m, 0, 0, 0, WR * 0.62, -WT / 2 - 0.01, WT / 2 + 0.01, S2, n=20)
    _cyl_x(m, 0, 0, 0, WR * 0.3, -WT / 2 - 0.03, WT / 2 + 0.03, J, n=16)
    _cyl_x(m, 0, 0, 0, WR * 0.34, WT / 2 + 0.02, WT / 2 + 0.035, (0, 0, 0), n=16, mat=1)
    _cyl_x(m, 0, 0, 0, WR * 0.34, -WT / 2 - 0.035, -WT / 2 - 0.02, (0, 0, 0), n=16, mat=1)
    wheel = m.finish(f"{bid}_wheel", [body, em], coll, recalc=True); wheel.parent = _node(f"wheel_{bid}", coll, root, (0, 0, WR))

    # --- fork / fairing hugging the wheel (static, part of the hip)
    m = MB()
    for sx in (-1, 1):
        x0 = sx * (WT / 2 + 0.05)
        prof = [(math.cos(math.pi * (0.15 + 0.85 * t / 10)) * (WR + 0.08), WR + math.sin(math.pi * (0.15 + 0.85 * t / 10)) * (WR + 0.08)) for t in range(11)]
        for i in range(10):
            (ya, za), (yb, zb) = prof[i], prof[i + 1]
            xa, xb = sorted((x0, x0 + sx * 0.07))
            m.quad([(xb, ya, za), (xb, yb, zb), (xb, yb, zb + 0.09), (xb, ya, za + 0.09)][:: (1 if sx > 0 else -1)], 0, S)
            m.quad([(xa, ya, za), (xa, ya, za + 0.09), (xa, yb, zb + 0.09), (xa, yb, zb)][:: (1 if sx > 0 else -1)], 0, S)
            m.quad([(xa, ya, za + 0.09), (xb, ya, za + 0.09), (xb, yb, zb + 0.09), (xa, yb, zb + 0.09)], 0, S)
    _sphere(m, (0, 0.04, 2 * WR + 0.12), 0.24, 0.2, 0.14, S, ring=18, rows=8)        # hip housing over the wheel
    _cyl_x(m, 0, 0, WR, 0.07, -WT / 2 - 0.13, WT / 2 + 0.13, J, n=12)                 # axle
    hip = m.finish(f"{bid}_hip", [body, em], coll); hip.parent = root

    # --- torso (pivot at the waist): spine column + chest shell + back pack
    waist_z = 2 * WR + 0.2
    torso = _node(f"torso_{bid}", coll, root, (0, 0, waist_z)); torso.rotation_euler = (math.radians(10), 0, 0)   # hunched-forward rest pose (front = -Y)
    m = MB()
    for k in range(4):                                                                 # exposed spine segments
        m.prism([(0.07 * math.cos(a * math.pi / 4), 0.07 * math.sin(a * math.pi / 4)) for a in range(8)], k * 0.06, k * 0.06 + 0.045, 0, J, bottom=True)
    _sphere(m, (0, 0.0, 0.42), 0.27, 0.22, 0.24, S, ring=22, rows=12)                 # chest
    _sphere(m, (0, 0.17, 0.42), 0.17, 0.08, 0.16, S2, ring=16, rows=8)                # back power pack
    m.box(-0.05, -0.235, 0.36, 0.05, -0.215, 0.5, mat=1)                                # chest core light
    if B["stripe"]:
        m.box(-0.03, -0.226, 0.2, 0.03, -0.2, 0.62, col=_c(B["stripe"]))
    tor = m.finish(f"{bid}_torso", [body, em], coll, recalc=True); tor.parent = torso

    # --- head (pivot at the neck): helmet dome + visor + single optic (+ antenna)
    head = _node(f"head_{bid}", coll, torso, (0, -0.03, 0.6))               # low-slung head like the refs
    m = MB()
    m.prism([(0.05 * math.cos(a * math.pi / 4), 0.05 * math.sin(a * math.pi / 4)) for a in range(8)], 0, 0.06, 0, J, bottom=True)
    _sphere(m, (0, 0, 0.2), 0.19, 0.19, 0.17, S, ring=22, rows=12)
    _sphere(m, (0, -0.1, 0.18), 0.13, 0.1, 0.09, S2, ring=18, rows=8)                  # visor plate
    eye = [(0.055 * math.cos(2 * math.pi * k / 16), 0.055 * math.sin(2 * math.pi * k / 16)) for k in range(16)]
    ring_ = [(0.075 * math.cos(2 * math.pi * k / 16), 0.075 * math.sin(2 * math.pi * k / 16)) for k in range(16)]
    m.profile_y([(x, z + 0.18) for x, z in ring_], -0.215, -0.17, 0, T)              # optic bezel
    m.profile_y([(x, z + 0.18) for x, z in eye], -0.222, -0.2, 1)                     # glowing optic
    m.box(0.12, -0.02, 0.3, 0.135, 0.0, 0.48, col=J)                                   # antenna
    m.box(0.11, -0.03, 0.48, 0.145, 0.01, 0.51, mat=1)
    hd = m.finish(f"{bid}_head", [body, em], coll, recalc=True); hd.parent = head

    # --- arms: shoulder pivot > upper arm + pad ; elbow pivot > forearm + hand / pod
    for side, sx in (("L", -1), ("R", 1)):
        arm = _node(f"arm_{side}_{bid}", coll, torso, (sx * 0.3, 0, 0.52))
        m = MB()
        _sphere(m, (0, 0, 0), 0.085, 0.085, 0.085, J, ring=12, rows=6)                 # shoulder ball
        _sphere(m, (sx * 0.03, 0, 0.05), 0.13, 0.12, 0.09, S, ring=16, rows=8)         # shoulder pad
        _limb(m, (0, 0, 0), (sx * 0.06, -0.02, -0.28), 0.05, J)                         # upper arm (hydraulic)
        _limb(m, (sx * 0.04, 0.03, -0.02), (sx * 0.07, 0.02, -0.24), 0.022, _c(0x8a8f96))   # piston
        up = m.finish(f"{bid}_upperarm_{side}", [body, em], coll, recalc=True); up.parent = arm
        fore = _node(f"forearm_{side}_{bid}", coll, arm, (sx * 0.06, -0.02, -0.3))
        m = MB()
        _sphere(m, (0, 0, 0), 0.06, 0.06, 0.06, J, ring=12, rows=6)
        if B["pods"]:                                                                  # GROK: sensor pod blocks
            m.box(-0.11, -0.16, -0.32, 0.11, 0.12, -0.08, col=S)
            for gx in (-0.05, 0.05):
                for gz in (-0.26, -0.15):
                    m.profile_y([(gx + 0.032 * math.cos(2 * math.pi * k / 10), gz + 0.032 * math.sin(2 * math.pi * k / 10)) for k in range(10)], -0.168, -0.16, 1)
            m.box(-0.115, -0.165, -0.12, 0.115, 0.125, -0.1, col=T)
        else:                                                                          # MUSE: slender forearm + 3-finger hand
            _limb(m, (0, 0, 0), (0, -0.04, -0.26), 0.045, S)
            for k, fx in enumerate((-0.03, 0.0, 0.03)):
                _limb(m, (fx, -0.05, -0.29), (fx * 1.4, -0.09, -0.37), 0.012, J)
            m.box(-0.045, -0.09, -0.15, 0.045, -0.07, -0.13, mat=1)
        fa = m.finish(f"{bid}_forearm_{side}", [body, em], coll, recalc=True); fa.parent = fore
    return root
