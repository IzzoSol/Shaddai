# SHADDAI Kit 6 - race track kit. Run inside Blender 5.x after k1_tower.py is exec'd into the same namespace
# (reuses MB, mat_body, mat_emit, PAL, ccw, chamfer_rect, poly).
# Racers travel along Blender -Y (= glTF +Z = code tangent T), so racer-facing details sit on the +Y face.
# Track contract (Shaddai-3d world-race-track.js): deck half-width 7 m + kerb 1.1 + wall 0.35 => deck edge x = +-8.45,
# deck thickness 1.4 m, deck top = local z 0, track runs along Blender +Y (glTF -Z; code frames use basis S,N,T).
import bpy, math
from mathutils import Vector

RACE_DEFAULTS = dict(edge=8.45, deck_t=1.4, gantry_in=9.4, gantry_out=11.2, gate_in=12.5, gate_out=16.5,
                     cp_top=13.0, ring_r=4.6, shaft_r=1.1, head_span=6.2, foot=4.4)
CRIMSON, VIOLET = (1.0, 0.23, 0.36), (0.55, 0.36, 0.96)


def offset_path(path, d, closed=False):
    """Miter-offset a 2D polyline to its left by d."""
    n = len(path); out = []
    for i in range(n):
        p = Vector(path[i]); ns = []
        for a, b in ((i - 1, i), (i, i + 1)):
            if not closed and (a < 0 or b >= n): continue
            t = (Vector(path[b % n]) - Vector(path[a % n])).normalized(); ns.append(Vector((-t.y, t.x)))
        m = (ns[0] + ns[-1]).normalized(); k = d / max(0.35, m.dot(ns[0]))
        out.append(tuple(p + m * k))
    return out


def band(m, path, t, y0, y1, mat=0, col="graphite", closed=False):
    """Thick polyline in the xz plane (path offset +-t/2), extruded across y; one closed prism per segment."""
    L, R = offset_path(path, t / 2, closed), offset_path(path, -t / 2, closed)
    n = len(path); segs = n if closed else n - 1
    for i in range(segs):
        j = (i + 1) % n
        m.profile_y(ccw([R[i], R[j], L[j], L[i]]), y0, y1, mat, col)


def _setup(name):
    coll = bpy.data.collections.get("K6_" + name) or bpy.data.collections.new("K6_" + name)
    if coll.name not in bpy.context.scene.collection.children: bpy.context.scene.collection.children.link(coll)
    for o in list(coll.objects): bpy.data.objects.remove(o, do_unlink=True)
    root = bpy.data.objects.new(name, None); coll.objects.link(root)
    return coll, root


def _hook(coll, parent, name, loc, size=1.0):
    e = bpy.data.objects.new(name, None); coll.objects.link(e); e.parent = parent; e.location = loc
    e.empty_display_size = size; return e


def build_race(seed=0, **over):
    P = dict(RACE_DEFAULTS); P.update(over); E, DT = P["edge"], P["deck_t"]
    coll, root = _setup("shaddai_race_kit")
    body = mat_body(); em_g = mat_emit("emerald", PAL["emerald"]); em_c = mat_emit("cyan", PAL["cyan"])
    em_y = mat_emit("gold", PAL["gold"], 10); em_r = mat_emit("crimson", CRIMSON, 3.5)
    parts = {}

    # --- pylon foot (origin ground centre)
    m = MB(); f = P["foot"]
    m.prism(chamfer_rect(f, f, 0.9), 0, 1.6, col="graphite", bottom=True)
    m.prism(chamfer_rect(f - 1.0, f - 1.0, 0.6), 1.6, 2.0, col="obsidian")
    m.prism(chamfer_rect(f + 0.06, f + 0.06, 0.9), 1.15, 1.32, mat=1, bottom=True)
    parts["pylon_foot"] = m.finish("race_pylon_foot", [body, em_g], coll)

    # --- pylon shaft: UNIT height (code scales z = deck_bottom - ground), emerald spine lines front/back
    m = MB(); r = P["shaft_r"]; oct8 = poly(2 * r, 2 * r, 2 * r * 0.2929)
    m.prism(oct8, 0, 1, col="graphite", top=False)
    for sy in (-1, 1):
        y = sy * r
        m.box(-0.07, min(y, y + sy * 0.04), 0, 0.07, max(y, y + sy * 0.04), 1, mat=1, top=False, bottom=False)
    parts["pylon_shaft"] = m.finish("race_pylon_shaft", [body, em_g], coll)

    # --- pylon head: Y-fork cradle, origin = deck underside centre (z 0), hangs down
    m = MB(); s = P["head_span"]
    fork = [(-1.3, -3.8), (1.3, -3.8), (s, -0.9), (s, 0), (-s, 0), (-s, -0.9)]
    m.profile_y(fork, -1.1, 1.1, 0, "graphite")
    m.box(-s + 0.3, -1.14, -0.55, s - 0.3, -1.1, -0.35, mat=1)                         # emerald fascia line
    m.box(-s + 0.3, 1.1, -0.55, s - 0.3, 1.14, -0.35, mat=1)
    for sx in (-1, 1):
        m.box(sx * s - 0.25 if sx > 0 else -s, -0.3, -0.75, sx * s if sx > 0 else -s + 0.25, 0.3, -0.15, mat=1)  # tip nav lights
    parts["pylon_head"] = m.finish("race_pylon_head", [body, em_g], coll)

    # --- gantry: arch clamped to the deck edges, emerald under-beam strip, gold crown line
    m = MB(); gi, go = P["gantry_in"], P["gantry_out"]
    arch = [(-E - 1.35, -DT - 0.2), (-E, -DT - 0.2), (-E, gi - 1.9), (-E + 1.25, gi), (E - 1.25, gi), (E, gi - 1.9),
            (E, -DT - 0.2), (E + 1.35, -DT - 0.2), (E + 1.35, gi - 1.4), (E - 0.45, go), (-E + 0.45, go), (-E - 1.35, gi - 1.4)]
    m.profile_y(arch, -0.7, 0.7, 0, "graphite")
    m.box(-E + 1.4, -0.35, gi - 0.18, E - 1.4, 0.35, gi, mat=1, top=False)
    m.box(-E + 0.6, -0.74, go - 0.6, E - 0.6, -0.7, go - 0.42, mat=1)
    m.box(-E + 0.6, 0.7, go - 0.6, E - 0.6, 0.74, go - 0.42, mat=1)
    parts["gantry"] = m.finish("race_gantry", [body, em_g], coll)
    _hook(coll, parts["gantry"], "slot_holo", (0, 0.78, (gi + go) / 2 + 0.25), 2)       # holo panel (code texture), faces +Y = toward oncoming racers

    # --- start gate: gold + obsidian bands, green neon inner outline, countdown slot, 5 start lights
    m = MB(); a, b = P["gate_in"], P["gate_out"]
    gate = [(-E - 2.4, -DT - 0.2), (-E, -DT - 0.2), (-E, a - 3.2), (-E + 2.6, a), (E - 2.6, a), (E, a - 3.2),
            (E, -DT - 0.2), (E + 2.4, -DT - 0.2), (E + 2.4, a - 2.0), (E - 1.2, b), (-E + 1.2, b), (-E - 2.4, a - 2.0)]
    m.profile_y(gate, -1.6, 1.6, 0, "obsidian")
    inner = [(-E - 0.05, 0.0), (-E - 0.05, a - 3.2), (-E + 2.6, a + 0.05), (E - 2.6, a + 0.05), (E + 0.05, a - 3.2), (E + 0.05, 0.0)]
    for y0, y1 in ((-1.75, -1.6), (1.6, 1.75)):
        band(m, offset_path(inner, -0.35), 0.28, y0, y1, mat=1)                         # neon outline, both faces
        band(m, [(-E - 1.9, 0.0), (-E - 1.9, a - 1.9), (-E + 1.0, b - 0.6), (E - 1.0, b - 0.6), (E + 1.9, a - 1.9), (E + 1.9, 0.0)],
             0.9, y0, y1, 0, (0.66, 0.53, 0.17))                                         # gold leaf band
    parts["start_gate"] = m.finish("race_start_gate", [body, em_g], coll)
    _hook(coll, parts["start_gate"], "slot_countdown", (0, 1.8, (a + b) / 2 + 0.4), 3)  # holo "3 GET READY"
    for i in range(5):
        m = MB(); x = (i - 2) * 2.2; ring = poly(1.1, 1.1, 0.32)
        q = [(x + px, z) for px, z in ring]
        m.profile_y(ccw([(px, z + a - 1.2) for px, z in q]), 1.62, 1.75, 1)
        m.profile_y(ccw([(px * 1.0, z) for px, z in [(x - 0.75, a - 2.0), (x + 0.75, a - 2.0), (x + 0.75, a - 0.35), (x - 0.75, a - 0.35)]]), 0.8, 1.62, 0, "obsidian")
        o = m.finish(f"race_start_light_{i}", [body, em_r], coll); o.parent = parts["start_gate"]

    # --- checkpoint arch: hexagonal frame with cyan inner edge; gate_index hook
    m = MB(); t = P["cp_top"]
    hexa = [(-E - 0.6, -DT), (-E - 0.6, t * 0.55), (-E * 0.55, t), (E * 0.55, t), (E + 0.6, t * 0.55), (E + 0.6, -DT)]
    band(m, hexa, 1.1, -0.55, 0.55, 0, "graphite")
    band(m, offset_path(hexa, -0.62), 0.16, -0.3, 0.3, 1)
    parts["checkpoint"] = m.finish("race_checkpoint", [body, em_c], coll)
    _hook(coll, parts["checkpoint"], "gate_index", (0, 0, t * 0.5), 2)                  # code writes userData.index

    # --- boost ring: floating octagon frame + emerald energy band, origin at ring centre
    m = MB(); R = P["ring_r"]
    octo = lambda rr: [(rr * math.cos(math.pi / 8 + k * math.pi / 4), rr * math.sin(math.pi / 8 + k * math.pi / 4)) for k in range(8)]
    band(m, octo(R + 0.35), 0.55, -0.35, 0.35, 0, "graphite", closed=True)
    band(m, octo(R - 0.05), 0.22, -0.18, 0.18, 1, closed=True)
    for k in range(8):                                                                  # chevron fins point along +Y travel
        c = Vector(octo(R + 0.75)[k])
        m.box(c.x - 0.12, -0.6, c.y - 0.12, c.x + 0.12, 0.2, c.y + 0.12, col="stone")
    parts["boost_ring"] = m.finish("race_boost_ring", [body, em_g], coll)

    for nm, o in parts.items(): o.parent = root
    return root, coll, parts, P
