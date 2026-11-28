# SHADDAI Kit 29 - realm DISTRICTS (2026-10-22): the owner's reference plates show 4-6 buildings + homes per realm station
# (suburb transit hub, arctic module cluster, Darkvault intel post / relay / guardian yard / supply cache / power shed, desert adobe
# domes, forest pods + earth homes, glass-dome homes, vertical farm tower, water-edge greenhouse farm, claimable plot pad).
# Every realm gets an EAST district (opposite its K28 landmark): ~4 walk-in buildings, 2 home variants and 1 claimable farm plot.
# Run after k1_tower.py, k6_race.py, k8_realm_stations.py, k28_realm_landmarks.py, k28b_realm_landmarks.py (reuses MB, REALMS, _s,
# _octo, _coll, _clear, fix_vertex_colors, mat_body, mat_emit, DOOR_W, DOOR_H, walkin_hall, walkin_hooks, _dome).
# One GLB per building: public/assets/kits/shaddai_dist_<realm>_<slot>_v01.glb (origin = footprint centre, front = -Y = three +z,
# hook_interior_* with interior_recipe -> world-interiors-v3; farm plots also carry hook_plot_* for the deeds system later).
import bpy, math


# ================================================================ archetypes (metres; front = -Y; origin = footprint centre)
def _roof_gable(m, w, d, z0, rise, roofc, gablec):
    W2, D2 = w / 2 + 0.5, d / 2 + 0.5
    m.quad([(-W2, -D2, z0), (W2, -D2, z0), (W2, 0, z0 + rise), (-W2, 0, z0 + rise)], 0, roofc)
    m.quad([(-W2, 0, z0 + rise), (W2, 0, z0 + rise), (W2, D2, z0), (-W2, D2, z0)], 0, roofc)
    m.quad([(W2, -D2, z0), (W2, D2, z0), (W2, 0, z0 + rise)], 0, gablec)
    m.quad([(-W2, D2, z0), (-W2, -D2, z0), (-W2, 0, z0 + rise)], 0, gablec)


def _roof_barrel(m, w, d, z0, R, roofc, n=8):
    W2 = w / 2 + 0.4
    for k in range(n):
        a, b = math.pi * k / n, math.pi * (k + 1) / n
        ya, yb, za, zb = -math.cos(a) * (d / 2 + 0.4), -math.cos(b) * (d / 2 + 0.4), z0 + math.sin(a) * R, z0 + math.sin(b) * R
        m.quad([(-W2, ya, za), (W2, ya, za), (W2, yb, zb), (-W2, yb, zb)], 0, roofc)
    for x in (-W2, W2):
        pts = [(x, -math.cos(math.pi * k / n) * (d / 2 + 0.4), z0 + math.sin(math.pi * k / n) * R) for k in range(n + 1)]
        for k in range(n):
            tri = [(x, 0, z0), pts[k], pts[k + 1]] if x > 0 else [(x, 0, z0), pts[k + 1], pts[k]]
            m.quad(tri, 0, roofc)


def arch_module(m, P, w=14, d=11, h=6.0, roof="flat", vents=True):
    """Prefab/civic block: walk-in shell + realm roof + rooftop unit + side light strip."""
    D2 = walkin_hall(m, 0, 0, w, d, h, P["body"], P["rib"])
    if roof == "gable": _roof_gable(m, w, d, h, 3.0, P["roof"], P["rib"])
    elif roof == "barrel": _roof_barrel(m, w, d, h, 3.2, P["roof"])
    elif vents:
        m.box(-w * 0.25, -d * 0.15, h, w * 0.1, d * 0.25, h + 1.6, col=P["steel"]); m.box(-w * 0.2, -d * 0.1, h + 1.6, w * 0.05, d * 0.2, h + 1.75, mat=1)
    for sx in (-1, 1): m.box(sx * (w / 2 + 0.04) - 0.05, -d / 2 + 1.0, 1.0, sx * (w / 2 + 0.04) + 0.05, d / 2 - 1.0, 1.25, mat=1)
    return D2


def arch_dome_home(m, P, r=6.0, glass=False):
    """Domed home (desert adobe / arctic igloo-pod / void glass): drum wall with a door gap + dome cap. Interior = inscribed square."""
    seg, t, hd = 14, 0.5, 3.6
    for k in range(seg):
        a0, a1 = 2 * math.pi * k / seg - math.pi / 2, 2 * math.pi * (k + 1) / seg - math.pi / 2
        mid = (a0 + a1) / 2
        if abs(math.atan2(math.sin(mid + math.pi / 2), math.cos(mid + math.pi / 2))) < 0.24: continue   # door gap at the front (-Y)
        p0, p1 = (r * math.cos(a0), r * math.sin(a0)), (r * math.cos(a1), r * math.sin(a1))
        q0, q1 = ((r - t) * math.cos(a0), (r - t) * math.sin(a0)), ((r - t) * math.cos(a1), (r - t) * math.sin(a1))
        m.quad([(p0[0], p0[1], 0.12), (p1[0], p1[1], 0.12), (p1[0], p1[1], hd), (p0[0], p0[1], hd)], 0, P["body"], ao="bot")
        m.quad([(q1[0], q1[1], 0.12), (q0[0], q0[1], 0.12), (q0[0], q0[1], hd), (q1[0], q1[1], hd)], 0, P["body"])
    for k in range(4):                                                                       # dome cap (glass = dark glazing + glow ribs)
        z0, z1 = hd + r * 0.75 * math.sin(k * math.pi / 8), hd + r * 0.75 * math.sin((k + 1) * math.pi / 8)
        ra, rb = r * math.cos(k * math.pi / 8), max(0.3, r * math.cos((k + 1) * math.pi / 8))
        A, B = _octo(0, 0, ra, seg), _octo(0, 0, rb, seg)
        for i in range(seg):
            j = (i + 1) % seg
            m.quad([(A[i][0], A[i][1], z0), (A[j][0], A[j][1], z0), (B[j][0], B[j][1], z1), (B[i][0], B[i][1], z1)], 0, (P["glass"] if glass else P["body"]))
    if glass:
        for i in range(0, seg, 2):
            a = 2 * math.pi * i / seg; m.box(r * math.cos(a) - 0.12, r * math.sin(a) - 0.12, hd, r * math.cos(a) + 0.12, r * math.sin(a) + 0.12, hd + 0.4, mat=1)
    m.prism(_octo(0, 0, r + 0.25, seg), hd - 0.3, hd, 0, P["rib"], top=False)              # drum cornice
    for x0 in (-DOOR_W / 2 - 0.25, DOOR_W / 2 + 0.08): m.box(x0, -r - 0.1, 0.12, x0 + 0.17, -r + 0.6, DOOR_H + 0.2, mat=1)   # door frame
    m.box(-DOOR_W / 2 - 0.25, -r - 0.1, DOOR_H + 0.05, DOOR_W / 2 + 0.25, -r + 0.6, DOOR_H + 0.25, mat=1)
    m.box(-DOOR_W / 2 - 1.0, -r - 1.8, DOOR_H + 0.4, DOOR_W / 2 + 1.0, -r + 0.2, DOOR_H + 0.7, col=P["rib"])               # door hood
    return r


def arch_earth_home(m, P, r=6.5):
    """Earth home (forest/meadow, ref hobbit-style): low grassy mound over a drum, round-topped door, chimney."""
    r_ = arch_dome_home(m, dict(P, body=P["grass"]), r=r)
    for x0 in (-DOOR_W / 2 - 0.7, DOOR_W / 2 + 0.25): m.box(x0, -r - 0.35, 0.12, x0 + 0.45, -r + 0.7, DOOR_H + 0.9, col=P["rib"])   # timber posts
    m.box(-DOOR_W / 2 - 0.7, -r - 0.35, DOOR_H + 0.45, DOOR_W / 2 + 0.7, -r + 0.7, DOOR_H + 0.9, col=P["rib"])                     # lintel (door stays open)
    m.prism(_octo(r * 0.45, r * 0.3, 0.45), 3.6, 3.6 + r * 0.9, 0, P["steel"]); m.prism(_octo(r * 0.45, r * 0.3, 0.55), 3.6 + r * 0.9, 3.8 + r * 0.9, 1, bottom=True)
    return r_


def arch_greenhouse_farm(m, P, w=20, d=12):
    """Claimable FARM PLOT: plot pad + low greenhouse (walk-in, farm recipe) + raised beds + solar canopy + water tank."""
    m.box(-w / 2 - 8, -d / 2 - 10, -0.3, w / 2 + 8, d / 2 + 6, 0.12, col=P["soil"])          # the plot pad
    for sx in (-1, 1):
        for sy in (-1, 1): m.box(sx * (w / 2 + 7.6) - 0.3, sy * (d / 2 + 5.6 if sy > 0 else d / 2 + 9.6) - 0.3, 0.12, sx * (w / 2 + 7.6) + 0.3, sy * (d / 2 + 5.6 if sy > 0 else d / 2 + 9.6) + 0.3, 1.2, mat=1)   # corner stakes
    D2 = walkin_hall(m, 0, 0, w, d, 4.2, P["glass"], P["rib"], slits=False)
    _roof_barrel(m, w, d, 4.2, 2.6, P["glass"])
    for k in range(5): x = -w / 2 + 2 + k * (w - 4) / 4; m.box(x - 0.1, -d / 2 - 0.5, 4.2, x + 0.1, d / 2 + 0.5, 6.7, col=P["rib"])   # ribs
    for i in range(4):                                                                         # raised beds in front
        x = -w / 2 - 4 + i * 6.5; m.box(x, -d / 2 - 8.5, 0.12, x + 4.5, -d / 2 - 3.5, 0.6, col=P["rib"]); m.box(x + 0.2, -d / 2 - 8.3, 0.6, x + 4.3, -d / 2 - 3.7, 0.75, col=P["leaf"])
    m.prism(_octo(w / 2 + 4, d / 2 - 1, 1.8), 0.12, 4.5, 0, P["steel"]); m.prism(_octo(w / 2 + 4, d / 2 - 1, 2.0), 4.5, 4.8, 1, bottom=True)   # water tank
    return D2


def arch_vertical_farm(m, P, base=14, h=34):
    """Vertical farm tower (ref 'Rethinking Architecture'): walk-in base + tapering food-producing tower + rain-catcher crown."""
    D2 = walkin_hall(m, 0, 0, base, base, 5, P["body"], P["rib"])
    for k in range(7):
        z0, z1 = 5 + k * (h - 5) / 7, 5 + (k + 1) * (h - 5) / 7; r0, r1 = base * 0.42 - k * 0.35, base * 0.42 - (k + 1) * 0.35
        m.prism(_octo(0, 0, r0, 10), z0, z1, 0, (P["leaf"] if k % 2 == 0 else P["body"]))
        m.prism(_octo(0, 0, r0 + 0.2, 10), z1 - 0.3, z1, 1, top=False)
    m.prism(_octo(0, 0, base * 0.6, 12), h, h + 0.6, 0, P["glass"]); m.prism(_octo(0, 0, base * 0.62, 12), h + 0.6, h + 0.9, 1, bottom=True)
    return D2


def arch_relay(m, P, h=28):
    """Signal relay / intel mast (not walk-in): braced mast + dishes + beacon on a small plinth."""
    m.box(-2.5, -2.5, -0.3, 2.5, 2.5, 0.8, col=P["rib"])
    for sx in (-1, 1):
        for sy in (-1, 1): m.box(sx * 1.4 - 0.2, sy * 1.4 - 0.2, 0.8, sx * 1.4 + 0.2, sy * 1.4 + 0.2, 2.4, col=P["steel"])   # anchor feet
    m.prism(_octo(0, 0, 0.5), 0.8, h, 0, P["steel"])
    for zz, rr in ((h * 0.6, 1.4), (h * 0.8, 1.0)): m.prism(_octo(0.9, -0.9, rr), zz, zz + 0.3, 0, P["rib"])
    m.prism(_octo(0, 0, 0.4), h, h + 1.0, 1, bottom=True)
    return None


def arch_watchtower(m, P, h=12.0):
    """Wooden stilt lookout (Darkvault ref: listening post): 4 braced posts, platform, small hut with a steep roof, ladder."""
    for sx in (-1, 1):
        for sy in (-1, 1): m.box(sx * 2.0 - 0.2, sy * 2.0 - 0.2, 0.0, sx * 2.0 + 0.2, sy * 2.0 + 0.2, h, col=P["rib"], ao="bot")
    for zz in (h * 0.35, h * 0.7): m.box(-2.2, -2.2, zz, 2.2, 2.2, zz + 0.25, col=P["rib"])          # bracing rings
    m.box(-3.0, -3.0, h, 3.0, 3.0, h + 0.3, col=P["rib"])                                               # platform
    m.box(-2.0, -2.0, h + 0.3, 2.0, 2.0, h + 2.6, col=P["body"]); m.box(-1.6, -2.05, h + 1.2, 1.6, -2.0, h + 2.0, mat=1)   # hut + lit slit
    _roof_gable(m, 4.0, 4.0, h + 2.6, 2.2, P["roof"], P["rib"])
    for k in range(int(h / 0.6)): m.box(-0.5, -3.1, 0.3 + k * 0.6, 0.5, -2.95, 0.4 + k * 0.6, col=P["rib"])   # ladder rungs
    return None


def arch_walled_yard(m, P, w=26, d=20, hw=3.0):
    """Guardian yard / supply cache compound: perimeter wall with a front gate gap, corner lights, crates."""
    m.box(-w / 2, -d / 2, -0.3, w / 2, d / 2, 0.12, col=P["soil"])
    for (x0, y0, x1, y1) in ((-w / 2, d / 2 - 0.6, w / 2, d / 2), (-w / 2, -d / 2, -w / 2 + 0.6, d / 2), (w / 2 - 0.6, -d / 2, w / 2, d / 2), (-w / 2, -d / 2, -3, -d / 2 + 0.6), (3, -d / 2, w / 2, -d / 2 + 0.6)):
        m.box(x0, y0, 0.12, x1, y1, hw, col=P["body"], ao="bot"); m.box(x0 - 0.1, y0 - 0.1, hw, x1 + 0.1, y1 + 0.1, hw + 0.3, col=P["rib"])
    for sx in (-1, 1):
        for sy in (-1, 1): m.box(sx * w / 2 - 0.4, sy * d / 2 - 0.4, hw, sx * w / 2 + 0.4, sy * d / 2 + 0.4, hw + 0.8, mat=1)
    for k, (x, y) in enumerate(((-6, 4), (-3.6, 4), (-4.8, 6.2), (5, 3))): m.box(x - 1, y - 1, 0.12, x + 1, y + 1, 2.0 + (k == 2) * 0, col=P["steel"] if k % 2 else P["rib"], ao="bot")
    return None


# ================================================================ realm palettes + district tables
def _pal(realm):
    Z = REALMS[realm]
    base = dict(body=_s(Z["body"]), rib=_s(Z["rib"]), plat=_s(Z["plat"]), roof=_s(Z["rib"]), steel=_s(0x5f646a), glass=(0.012, 0.02, 0.026),
                soil=_s(0x5a4632), leaf=_s(0x3f8a3c), grass=_s(0x5f8f45))
    over = {"volcano": dict(body=_s(0x5a453b), steel=_s(0x6e6a66), soil=_s(0x2e231c)), "desert": dict(roof=_s(0xb8925a), soil=_s(0x9c7a48)),
            "arctic": dict(rib=_s(0x7c97ad), steel=_s(0x5d6b78), soil=_s(0xb8cddb)), "void": dict(steel=_s(0x3a3046), soil=_s(0x0d0814)),
            "ocean": dict(roof=_s(0x2f4a5c), soil=_s(0xb79a70)), "meadow": dict(roof=_s(0x8a5a34)), "forest": dict(roof=_s(0x3d5a3a), soil=_s(0x2f3a26)),
            "darkforest": dict(roof=_s(0x1a2028), soil=_s(0x161c22), leaf=_s(0x2d4a3a)), "suburb": dict(roof=_s(0x55606c)), "grid": dict(steel=_s(0x2a3038))}
    base.update(over.get(realm, {})); return base


# slot -> (archetype, kwargs, interior recipe or None, label). Homes = 'home_a' / 'home_b'; 'farm' = claimable plot.
DISTRICTS = {
    "volcano":    dict(b1=("module", dict(w=18, d=12, h=7, roof="flat"), "market", "material bays"), b2=("module", dict(w=14, d=12, h=8), "techlab", "ore refinery"),
                       b3=("module", dict(w=16, d=12, h=6, roof="gable"), "office", "miners hall"), b4=("yard", dict(), None, "supply cache"),
                       home_a=("module", dict(w=11, d=10, h=5.5, roof="gable"), "home", "basalt house"), home_b=("dome", dict(r=5.5), "home", "kiln dome")),
    "desert":     dict(b1=("dome", dict(r=7.5), "storefront-s", "trade post"), b2=("module", dict(w=14, d=12, h=6), "techlab", "water works"),
                       b3=("module", dict(w=18, d=12, h=6, roof="barrel"), "home", "caravan inn"), b4=("relay", dict(h=22), None, "sand beacon"),
                       home_a=("dome", dict(r=5.5), "home", "adobe dome"), home_b=("dome", dict(r=6.5), "home", "twin adobe")),
    "arctic":     dict(b1=("module", dict(w=16, d=12, h=6), "techlab", "research module"), b2=("module", dict(w=14, d=12, h=6), "storefront-s", "supply module"),
                       b3=("module", dict(w=18, d=14, h=7, roof="barrel"), "office", "command module"), b4=("relay", dict(h=26), None, "ice relay"),
                       home_a=("dome", dict(r=5.5), "home", "habitat pod"), home_b=("module", dict(w=11, d=10, h=5, roof="barrel"), "home", "quonset home")),
    "void":       dict(b1=("module", dict(w=14, d=12, h=7), "techlab", "rift lab"), b2=("module", dict(w=16, d=12, h=6), "storefront-s", "relic exchange"),
                       b3=("relay", dict(h=30), None, "void pylon"), b4=("module", dict(w=16, d=14, h=9), "office", "watch tower"),
                       home_a=("dome", dict(r=6.0, glass=True), "home", "glass dome"), home_b=("dome", dict(r=5.0, glass=True), "home", "star dome")),
    "ocean":      dict(b1=("module", dict(w=18, d=10, h=5, roof="gable"), "market", "fish market"), b2=("module", dict(w=14, d=12, h=6, roof="gable"), "storefront-s", "chandlery"),
                       b3=("relay", dict(h=18), None, "signal mast"), b4=("module", dict(w=16, d=12, h=6, roof="barrel"), "home", "seafarers inn"),
                       home_a=("module", dict(w=11, d=10, h=5, roof="gable"), "home", "stilt house"), home_b=("module", dict(w=10, d=9, h=5, roof="gable"), "home", "net house")),
    "meadow":     dict(b1=("vfarm", dict(), "farm-tower", "vertical farm"), b2=("module", dict(w=20, d=14, h=7, roof="gable"), "market", "grange hall"),
                       b3=("yard", dict(w=28, d=22, hw=1.6), None, "training yard"), b4=("module", dict(w=14, d=12, h=6, roof="gable"), "techlab", "seed lab"),
                       home_a=("module", dict(w=11, d=10, h=5, roof="gable"), "home", "farm house"), home_b=("earth", dict(r=6.0), "home", "earth home")),
    "forest":     dict(b1=("module", dict(w=16, d=12, h=6, roof="gable"), "office", "ranger lodge"), b2=("module", dict(w=14, d=12, h=6, roof="barrel"), "techlab", "grove lab"),
                       b3=("relay", dict(h=24), None, "canopy relay"), b4=("module", dict(w=14, d=10, h=5, roof="gable"), "storefront-s", "forager store"),
                       home_a=("module", dict(w=10, d=9, h=5, roof="barrel"), "home", "pod home"), home_b=("earth", dict(r=6.5), "home", "earth home")),
    # Darkvault ref (owner image #83): small guardian outpost - steep timber lodge, wooden lookout, cabins, no major fortifications
    "darkforest": dict(b1=("module", dict(w=16, d=12, h=6, roof="gable"), "office", "guardian lodge"), b2=("watch", dict(h=12), None, "lookout tower"),
                       b3=("yard", dict(w=22, d=16, hw=1.2), None, "waystation fence"), b4=("module", dict(w=10, d=8, h=4.5, roof="gable"), "techlab", "power shed"),
                       home_a=("module", dict(w=10, d=9, h=5, roof="gable"), "home", "warden cabin"), home_b=("module", dict(w=11, d=10, h=5.5, roof="gable"), "home", "hunter cabin")),
    "suburb":     dict(b1=("module", dict(w=20, d=14, h=7, roof="gable"), "market", "transit hub hall"), b2=("module", dict(w=14, d=12, h=6, roof="gable"), "storefront-s", "corner shop"),
                       b3=("module", dict(w=14, d=12, h=6, roof="gable"), "office", "community centre"), b4=("module", dict(w=12, d=10, h=5, roof="gable"), "home", "guest house"),
                       home_a=("module", dict(w=11, d=10, h=5.5, roof="gable"), "home", "suburb house"), home_b=("module", dict(w=12, d=10, h=5, roof="gable"), "home", "family house")),
    "grid":       dict(b1=("module", dict(w=16, d=16, h=14), "office", "station core"), b2=("module", dict(w=12, d=10, h=6), "techlab", "power module"),
                       b3=("module", dict(w=12, d=10, h=6), "storefront-s", "logistics module"), b4=("module", dict(w=12, d=10, h=6), "techlab", "research module"),
                       home_a=("module", dict(w=11, d=10, h=6), "home", "grid flat"), home_b=("dome", dict(r=5.5, glass=True), "home", "dome loft")),
}
ARCH = {"watch": arch_watchtower, "module": arch_module, "dome": arch_dome_home, "earth": arch_earth_home, "vfarm": arch_vertical_farm, "relay": arch_relay, "yard": arch_walled_yard}


def build_district_piece(realm, slot):
    """Build one district piece (or the realm's farm plot when slot == 'farm'). Returns (object, footprint dict)."""
    P = _pal(realm); name = "shaddai_dist_%s_%s" % (realm, slot); coll = _coll("K29_realm_districts"); _clear(name)
    em = mat_emit("k29_" + realm, _s(REALMS[realm]["glow"] if realm != "volcano" else 0xff6a30), 2.5)
    m = MB()
    if slot == "farm":
        kind, kw, recipe, label = "farm", dict(), "farm-tower", "claimable farm plot"
        D2 = arch_greenhouse_farm(m, P); w, d = 20, 12
    else:
        kind, kw, recipe, label = DISTRICTS[realm][slot]
        res = ARCH[kind](m, P, **kw)
        if kind == "module": _flair(m, P, realm, kind, kw.get("w", 14), kw.get("d", 11), kw.get("h", 6.0) + (3.0 if kw.get("roof") in ("gable", "barrel") else 0.0))
        elif kind in ("dome", "earth"): _flair(m, P, realm, kind, 0, 0, 3.6, r=kw.get("r", 6.0))
        if kind == "dome" or kind == "earth": r = kw.get("r", 6.0); w = d = r * 1.3; D2 = r
        elif kind == "vfarm": w = d = 14; D2 = res
        else: w, d = kw.get("w", 14), kw.get("d", 11); D2 = res
    ob = m.finish(name, [mat_body(), em], coll); fix_vertex_colors(ob)
    ob["district_label"] = label
    if recipe:
        tag = "%s_%s" % (realm, slot)
        if kind in ("dome", "earth"):                                               # door sits on the drum, room inscribed in the circle
            walkin_hooks(coll, ob, tag, 0, 0, D2, recipe, w + 1.0, d + 1.0, rh=3.4)
        else:
            walkin_hooks(coll, ob, tag, 0, 0, D2, recipe, w, d, rh=4.0 if kind != "vfarm" else 4.5)
    if slot == "farm":
        e = bpy.data.objects.new("hook_plot_%s_farm" % realm, None); coll.objects.link(e); e.parent = ob; e.location = (0, -10, 0.12)
        e["plot_kind"] = "farm"; e["plot_w"] = 36.0; e["plot_d"] = 28.0
    return ob, dict(kind=kind, recipe=recipe, label=label)


# ================================================================ realm FLAIR (owner 2026-10-23: "a little flair on the different realm type builds per aesthetic")
def _flair(m, P, realm, kind, w, d, h, r=0.0):
    """Realm-specific accents on top of an archetype. Box buildings use (w, d, h); domes/earth homes use r (h = drum top)."""
    W2, D2 = w / 2, d / 2
    if kind in ("dome", "earth"):
        top = h + r * 0.75
        if realm == "desert":   m.prism(_octo(0, 0, 0.35), top - 0.2, top + 1.4, 0, P["rib"]); m.prism(_octo(0, 0, 0.5), top + 1.4, top + 1.6, 1, bottom=True)   # finial
        elif realm == "arctic": m.prism(_octo(0, 0, r * 0.5), top - 0.4, top + 0.1, 0, _s(0xf4f8fb))                                                      # snow cap
        elif realm == "void":
            for k in range(3): a = k * 2.1; m.prism(_octo(1.6 * math.cos(a), 1.6 * math.sin(a), 0.25, 4, k), top + 1.0 + k * 0.5, top + 2.2 + k * 0.5, 1, bottom=True)   # floating shards
        elif realm in ("forest", "meadow"): m.prism(_octo(-r * 0.4, r * 0.35, 0.4), h, top + 0.6, 0, P["rib"])                                       # chimney
        elif realm == "grid":   m.prism(_octo(0, 0, r * 0.6, 14), h - 0.05, h + 0.12, 1, top=True)                                                      # neon belt
        elif realm == "volcano": m.prism(_octo(0, 0, r + 0.3, 14), 0.12, 0.4, 1, top=False)                                                             # lava ring
        return
    if realm == "desert":
        for k in range(int(w // 2.2)): x = -W2 + 0.6 + k * 2.2; m.box(x, -D2 - 0.1, h, x + 1.0, -D2 + 0.4, h + 0.9, col=P["body"])   # crenels
        m.box(W2 - 3.2, D2 - 3.2, h, W2 - 0.6, D2 - 0.6, h + 4.5, col=P["body"]); m.box(W2 - 3.0, D2 - 3.3, h + 3.2, W2 - 0.8, D2 - 3.2, h + 4.2, col=_s(0x3a2f24))   # wind-catcher
        m.quad([(-2.8, -D2 - 3.2, 3.6), (2.8, -D2 - 3.2, 3.6), (2.8, -D2, 4.6), (-2.8, -D2, 4.6)], 0, _s(0xe8dcc4))                             # door awning cloth
    elif realm == "volcano":
        m.prism(_octo(W2 * 0.55, D2 * 0.4, 0.8), h, h + 6.0, 0, _s(0x151110)); m.prism(_octo(W2 * 0.55, D2 * 0.4, 0.95), h + 5.6, h + 6.0, 1, bottom=True)   # stack
        m.box(-W2 - 0.3, -D2 - 0.3, 0.12, W2 + 0.3, -D2, 0.35, mat=1); m.box(-W2 - 0.3, D2, 0.12, W2 + 0.3, D2 + 0.3, 0.35, mat=1)                   # lava trim
    elif realm == "arctic":
        m.box(-W2 - 0.3, -D2 - 0.3, h + 0.1, W2 + 0.3, D2 + 0.3, h + 0.55, col=_s(0xf4f8fb))                                                        # snow cap
        m.box(W2 - 1.0, D2 - 1.0, h, W2 - 0.8, D2 - 0.8, h + 5.0, col=P["steel"]); m.prism(_octo(W2 - 0.9, D2 - 0.9, 0.2), h + 5.0, h + 5.4, 1, bottom=True)   # antenna
    elif realm == "void":
        for k in range(4):
            x, y = (-W2 * 0.5 + k * W2 / 3), (0.6 if k % 2 else -0.6)
            m.prism(_octo(x, y, 0.35, 4, k), h + 1.2 + (k % 2) * 0.8, h + 3.0 + (k % 2) * 1.2, 1, bottom=True)                                          # floating crystal shards
        m.box(-W2 - 0.05, -D2 - 0.05, 0.3, W2 + 0.05, -D2, 0.45, mat=1)                                                                             # violet base seam
    elif realm == "ocean":
        for sx in (-1, 1):
            for sy in (-1, 1): m.prism(_octo(sx * (W2 + 0.4), sy * (D2 + 0.4), 0.3), 0.12, 2.6, 0, _s(0x7a5a3c)); m.prism(_octo(sx * (W2 + 0.4), sy * (D2 + 0.4), 0.34), 1.6, 2.0, 0, _s(0xd9c9a3))   # rope pilings
        m.box(-0.06, -0.06, h + 3.0, 0.06, 0.06, h + 5.5, col=P["steel"]); m.quad([(0, 0, h + 5.4), (0, 0, h + 3.4), (1.6, 0, h + 3.6)], 0, _s(0xf2f0ea))   # roof sail-vane
    elif realm == "meadow":
        for x in (-W2 * 0.6, W2 * 0.6): m.box(x - 1.2, -D2 - 0.6, 1.2, x + 1.2, -D2, 1.6, col=P["rib"]); m.box(x - 1.1, -D2 - 0.55, 1.6, x + 1.1, -D2 - 0.05, 1.85, col=_s(0xe86a9a))   # flower boxes
        m.prism(_octo(-W2 * 0.5, D2 * 0.3, 0.5), h, h + 4.0, 0, _s(0x8a5a34))                                                                     # chimney
    elif realm == "forest":
        m.box(-W2 - 0.6, -D2 - 0.6, h + 2.9, W2 + 0.6, D2 + 0.6, h + 3.2, col=_s(0x3d6a3a))                                                        # moss ridge cap
        for sx in (-1, 1):
            for sy in (-1, 1): m.box(sx * W2 - 0.3, sy * D2 - 0.3, 0.12, sx * W2 + 0.3, sy * D2 + 0.3, h, col=_s(0x5a3c24), ao="bot")               # timber corners
        for x in (-2.4, 2.4): m.prism(_octo(x, -D2 - 0.4, 0.22), 2.6, 3.1, 1, bottom=True)                                                        # lanterns
    elif realm == "darkforest":
        for sx in (-1, 1): m.prism(_octo(sx * (W2 - 0.4), -D2 + 0.4, 0.45, 4), h, h + 5.0, 0, P["rib"]); m.prism(_octo(sx * (W2 - 0.4), -D2 + 0.4, 0.12, 4), h + 5.0, h + 6.2, 0, P["rib"])   # spire finials
        m.box(DOOR_W / 2 + 0.5, -D2 - 0.7, 2.9, DOOR_W / 2 + 0.9, -D2 - 0.3, 3.5, mat=1)                                                          # iron lantern
    elif realm == "suburb":
        m.box(-W2 * 0.6, -D2 - 3.0, 0.12, W2 * 0.6, -D2, 0.45, col=P["rib"]); m.box(-W2 * 0.6, -D2 - 3.0, 3.6, W2 * 0.6, -D2, 3.85, col=P["roof"])   # porch + roof
        for sx in (-1, 1): m.box(sx * W2 * 0.6 - 0.15, -D2 - 2.9, 0.45, sx * W2 * 0.6 + 0.15, -D2 - 2.6, 3.6, col=_s(0xd9dde2))
        m.quad([(-W2 * 0.4, D2 * 0.05, h + 1.6), (W2 * 0.4, D2 * 0.05, h + 1.6), (W2 * 0.4, D2 * 0.45, h + 0.6), (-W2 * 0.4, D2 * 0.45, h + 0.6)], 0, _s(0x1a2a3a))   # solar
    elif realm == "grid":
        for (x0, y0, x1, y1) in ((-W2, -D2, W2, -D2 + 0.12), (-W2, D2 - 0.12, W2, D2), (-W2, -D2, -W2 + 0.12, D2), (W2 - 0.12, -D2, W2, D2)): m.box(x0, y0, h, x1, y1, h + 0.12, mat=1)   # neon roof edge
        m.box(-W2 * 0.4, -D2 - 0.15, h - 2.2, W2 * 0.4, -D2 - 0.05, h - 0.8, mat=1)                                                                # holo sign panel


SLOTS = ["b1", "b2", "b3", "b4", "home_a", "home_b", "farm"]


def export_piece(ob, realm, slot, out_dir=r"C:/Users/Brittany/Shaddai-3d/public/assets/kits"):
    ob["vc_linear_ok"] = 1
    return export_isolated(ob, out_dir + "/shaddai_dist_%s_%s_v01.glb" % (realm, slot))
