"""tools/dress_landmark_col.py — measured doorway-capped collider radius for realm landmarks (Pass 14, 2026-11-28).

Pure-Python port of landmarkCol() in tools/gen-realm-towns.cjs (Pass 12): widest ground-shaft
part tangent radius about the footprint centre, scaled by s = h/rawH, capped so the interior
swap (ACTIVATE_M=40 m from the room rect, public/world-interiors-v3.js) triggers >=2 m before
the player (radius 0.55 m, public/world-actions.js) is stopped by the canon circle on the
entry-side door approach. No bpy dependency: importable from tools/blender_dress.py inside
Blender and runnable standalone for tests.

  python3 tools/dress_landmark_col.py public/assets/kits/shaddai_realm_landmarks_arctic_v01.glb 41.3   # -> 34.0
"""
import json
import math
import struct
import sys


def _glb_json(path):
    with open(path, "rb") as f:
        b = f.read()
    n = struct.unpack_from("<I", b, 12)[0]
    return json.loads(b[20:20 + n].decode("utf-8"))


def _mul(a, b):
    o = [0.0] * 16
    for c in range(4):
        for r in range(4):
            s = 0.0
            for k in range(4):
                s += a[k * 4 + r] * b[c * 4 + k]
            o[c * 4 + r] = s
    return o


def _trs(n):
    if "matrix" in n:
        return list(n["matrix"])
    t = n.get("translation", [0, 0, 0])
    q = n.get("rotation", [0, 0, 0, 1])
    s = n.get("scale", [1, 1, 1])
    x, y, z, w = q
    m = [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0,
         2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
         2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0,
         0, 0, 0, 1]
    for c in range(3):
        for r in range(3):
            m[c * 4 + r] *= s[c]
    m[12], m[13], m[14] = t[0], t[1], t[2]
    return m


def _xf(m, p):
    return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
            m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
            m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]]


def measure(glb_path):
    """Return dict(shaftR, rawH, D, cx, cz, hook, door) measured from the GLB JSON chunk."""
    g = _glb_json(glb_path)
    prims = []
    state = {"hook": None, "door": None}

    def walk(ni, pm):
        n = g["nodes"][ni]
        m = _mul(pm, _trs(n))
        name = n.get("name", "")
        if name.startswith("hook_interior_"):
            ex = n.get("extras") or {}
            state["hook"] = {"p": _xf(m, [0, 0, 0]), "w": ex.get("interior_w", 12), "d": ex.get("interior_d", 10)}
        if name.startswith("door_"):
            state["door"] = _xf(m, [0, 0, 0])
        if n.get("mesh") is not None:
            for pr in g["meshes"][n["mesh"]]["primitives"]:
                a = g["accessors"][pr["attributes"]["POSITION"]]
                mn = [1e9, 1e9, 1e9]
                mx = [-1e9, -1e9, -1e9]
                for cx in (a["min"][0], a["max"][0]):
                    for cy in (a["min"][1], a["max"][1]):
                        for cz in (a["min"][2], a["max"][2]):
                            p = _xf(m, [cx, cy, cz])
                            for i in range(3):
                                mn[i] = min(mn[i], p[i])
                                mx[i] = max(mx[i], p[i])
                prims.append((mn, mx))
        for c in n.get("children", []):
            walk(c, m)

    i4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
    scene = g["scenes"][g.get("scene", 0)]
    for ni in scene.get("nodes", []):
        walk(ni, i4)
    mn = [1e9, 1e9, 1e9]
    mx = [-1e9, -1e9, -1e9]
    for pmn, pmx in prims:
        for i in range(3):
            mn[i] = min(mn[i], pmn[i])
            mx[i] = max(mx[i], pmx[i])
    cx = (mn[0] + mx[0]) / 2
    cz = (mn[2] + mx[2]) / 2
    shaft_r = 0.0
    for pmn, pmx in prims:
        if pmn[1] > mn[1] + 2 or pmx[1] < mn[1] + 3:
            continue  # not a ground shaft (elevated part or walk-on plinth)
        tan_r = max(abs((pmn[0] + pmx[0]) / 2 - cx) + (pmx[0] - pmn[0]) / 2,
                    abs((pmn[2] + pmx[2]) / 2 - cz) + (pmx[2] - pmn[2]) / 2)
        shaft_r = max(shaft_r, tan_r)
    return {"shaftR": shaft_r, "rawH": mx[1] - mn[1], "D": mx[2] - mn[2],
            "cx": cx, "cz": cz, "hook": state["hook"], "door": state["door"]}


def _stop_dist(m, s, r):
    hx = (m["hook"]["p"][0] - m["cx"]) * s
    hz = (m["hook"]["p"][2] - m["cz"]) * s
    dx = (m["door"][0] - m["cx"]) * s
    door_rel_z = m["door"][2] - m["cz"]
    side = 1 if (m["D"] / 2 - door_rel_z <= door_rel_z + m["D"] / 2) else -1
    pz = side * math.sqrt(max(0.0, (r + 0.55) ** 2 - dx * dx))
    return math.hypot(max(0.0, abs(dx - hx) - m["hook"]["w"] * s / 2),
                      max(0.0, abs(pz - hz) - m["hook"]["d"] * s / 2))


def landmark_col(glb_path, h):
    """Doorway-capped collider radius (m, 0.1 precision) for a landmark placed at height h."""
    m = measure(glb_path)
    s = h / m["rawH"]
    target = m["shaftR"] * s
    if not m["hook"] or not m["door"]:
        return math.ceil(target * 10 - 1e-9) / 10
    lo, hi = 0.0, 300.0
    for _ in range(50):
        mid = (lo + hi) / 2
        if _stop_dist(m, s, mid) <= 38:
            lo = mid
        else:
            hi = mid
    if target <= lo:
        return math.ceil(target * 10 - 1e-9) / 10
    return math.floor(lo * 10 + 1e-9) / 10


def doorway_margin(glb_path, h, col):
    """Entry-side doorway margin (m): 40 m trigger distance minus stop distance at col."""
    m = measure(glb_path)
    if not m["hook"] or not m["door"]:
        return None
    return 40 - _stop_dist(m, h / m["rawH"], col)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.stderr.write("usage: dress_landmark_col.py <landmark.glb> <h>\n")
        sys.exit(2)
    print(landmark_col(sys.argv[1], float(sys.argv[2])))
