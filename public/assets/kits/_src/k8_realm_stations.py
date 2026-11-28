# SHADDAI Kit 8 - realm maglev stations (one per realm, world-layout.js stations[]). Run inside Blender 5.x after
# k1_tower.py AND k6_race.py are exec'd into the same namespace (reuses MB, mat_body, mat_emit, ccw, band, offset_path).
# Same footprint/frame as K7 maglev_station_40m (deck 10 m, platforms 4 m at +1.0, 40 m long, origin deck top centre)
# so every station snaps onto the same line; identity = canopy silhouette + realm palette (art direction: neon is the
# City's alone, every other realm is its own tech fusion - see SHADDAI_REALM_ART_DIRECTION memory).
import bpy, math

def _s(h): return srgb_to_lin(_e(h))
def _e(h): return (((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255)

# realm id (world-layout stations[].realm) -> station id, canopy style, palette (body, rib, platform, accent glow)
REALMS = {
  "grid":       dict(station="central",   style="barrel",    body=0x1a1f26, rib=0x2a3038, plat=0x14181d, glow=0x27e0ff),
  "void":       dict(station="rift",      style="shards",    body=0x120a1e, rib=0x5a3a8a, plat=0x0d0814, glow=0x9b59f5),
  "desert":     dict(station="desert",    style="dune",      body=0xc9a46a, rib=0xe3c995, plat=0x9c7a48, glow=0xff7a18),
  "volcano":    dict(station="forge",     style="sawtooth",  body=0x4d3a31, rib=0x76523d, plat=0x2e231c, glow=0xff4a1a),
  "forest":     dict(station="forest",    style="aframe",    body=0x4a3424, rib=0x6b4a30, plat=0x2f3a26, glow=0x3ddc84),
  "suburb":     dict(station="suburb",    style="butterfly", body=0xd9dde2, rib=0x9aa8b8, plat=0x8a96a3, glow=0x3ad6c8),
  "meadow":     dict(station="meadow",    style="gambrel",   body=0xe9dcc0, rib=0x8a5a34, plat=0x7a6a4a, glow=0x8fd06a),
  "ocean":      dict(station="harbor",    style="sail",      body=0xf2f0ea, rib=0xc2a176, plat=0xb79a70, glow=0x5fe0ff),
  "darkforest": dict(station="darkvault", style="gothic",    body=0x232c36, rib=0x3a4858, plat=0x161c22, glow=0x9fd8ff),
  "arctic":     dict(station="arctic",    style="crystal",   body=0xdfeefa, rib=0xaaddff, plat=0xb8cddb, glow=0xaaddff),
}
ST = dict(deck_w=10.0, deck_t=1.4, len=40.0, plat_w=4.0, plat_h=1.0, R=9.0, H=6.5, eave=3.6, bays=9)


def profile(style, R, H, base):
    """Canopy cross-section in (x, z) from x=-R to x=R (open polyline)."""
    n = 16
    if style in ("barrel", "dune", "shards"):
        h = H * (0.55 if style == "dune" else 1.0)
        return [(R * math.cos(math.pi * (1 - k / n)), base + h * math.sin(math.pi * k / n)) for k in range(n + 1)]
    if style == "gothic":                                  # two-centred pointed arch
        half = [(-R + R * k / (n // 2), base + H * 1.5 * (1 - (1 - k / (n // 2))) ** 0 * (k / (n // 2)) ** 0.5) for k in range(n // 2 + 1)]
        return half + [(-x, z) for x, z in reversed(half[:-1])]
    if style == "crystal":                                 # faceted low-poly dome
        return [(R * math.cos(math.pi * (1 - k / 5)), base + H * 1.1 * math.sin(math.pi * k / 5)) for k in range(6)]
    if style == "aframe":
        return [(-R, base), (0, base + H * 1.45), (R, base)]
    if style == "gambrel":
        return [(-R, base), (-R * 0.78, base + H * 0.62), (0, base + H * 1.05), (R * 0.78, base + H * 0.62), (R, base)]
    if style == "butterfly":                               # googie inverted gable on raked posts
        return [(-R, base + H * 0.95), (0, base + H * 0.5), (R, base + H * 0.95)]
    if style == "sail":                                    # asymmetric swept sail
        return [(-R + 2 * R * k / n, base + H * (0.25 + 1.0 * math.sin(math.pi * (k / n) ** 0.7))) for k in range(n + 1)]
    if style == "sawtooth":
        return [(-R, base), (-R, base + H * 0.7), (R, base + H * 1.05), (R, base)]
    raise ValueError(style)


def build_station(realm, seed=0, **over):
    P = dict(ST); P.update(over); Z = REALMS[realm]
    W, T, SL, pw, ph = P["deck_w"] / 2, P["deck_t"], P["len"] / 2, P["plat_w"], P["plat_h"]
    R, H, style = P["R"], P["H"], Z["style"]
    name = f"shaddai_station_{realm}"
    coll = bpy.data.collections.get("K8_realm_stations") or bpy.data.collections.new("K8_realm_stations")
    if coll.name not in bpy.context.scene.collection.children: bpy.context.scene.collection.children.link(coll)
    old = bpy.data.objects.get(name)
    if old:
        for ch in list(old.children_recursive): bpy.data.objects.remove(ch, do_unlink=True)
        bpy.data.objects.remove(old, do_unlink=True)
    body, ribc, platc = _s(Z["body"]), _s(Z["rib"]), _s(Z["plat"])
    em = mat_emit("realm_" + realm, _e(Z["glow"]), 4 if realm != "grid" else 6)
    m = MB(); base = ph + P["eave"]                     # canopy springs on columns, stations stay open

    # platforms (shared contract with K7) + accent edge glow + realm-coloured slab
    for sx in (-1, 1):
        xa, xb = sx * W, sx * (W + pw)
        m.box(min(xa, xb), -SL, -T, max(xa, xb), SL, ph, col=platc)
        e0 = sx * (W + 0.05)
        m.box(min(e0, e0 + sx * 0.3), -SL, ph, max(e0, e0 + sx * 0.3), SL, ph + 0.03, mat=1, bottom=False)
    prof = profile(style, R, H, base)

    # ribs / frames per bay (style-specific treatment)
    for i in range(P["bays"]):
        y = -SL + i * (2 * SL / (P["bays"] - 1))
        if style == "shards":                              # broken arcs: drop every third segment, floating
            segs = [prof[k:k + 3] for k in range(0, len(prof) - 2, 2)]
            for j, sgm in enumerate(segs):
                if (j + i) % 3 == 1: continue
                band(m, sgm, 0.45, y - 0.2, y + 0.2, 0, ribc)
        else:
            band(m, prof, 0.42 if style not in ("aframe", "gambrel") else 0.55, y - 0.2, y + 0.2, 0, ribc)
        # posts down to the platform where the profile lands high (butterfly, sawtooth, sail, dune)
        for end in (prof[0], prof[-1]):
            if end[1] > ph + 0.5:
                m.box(end[0] - 0.22, y - 0.22, ph, end[0] + 0.22, y + 0.22, end[1], col=ribc)
    # roof skin over the ribs (solid for warm/solid realms, absent for open frames)
    if style not in ("shards", "crystal"):
        band(m, offset_path(prof, 0.3), 0.12, -SL, SL, 0, body)
    if style == "crystal":                                 # facet panels: alternate pale panels per bay
        for i in range(P["bays"] - 1):
            if i % 2: continue
            y0 = -SL + i * (2 * SL / (P["bays"] - 1)); y1 = y0 + 2 * SL / (P["bays"] - 1)
            band(m, offset_path(prof, 0.25), 0.1, y0 + 0.25, y1 - 0.25, 0, body)
    # accent glow: along the canopy crest (or both eaves for butterfly / gothic spine)
    top = max(prof, key=lambda p: p[1])
    if style == "butterfly":
        for end in (prof[0], prof[-1]):
            m.box(end[0] - 0.12, -SL, end[1] - 0.05, end[0] + 0.12, SL, end[1] + 0.15, mat=1)
    else:
        m.box(top[0] - 0.15, -SL, top[1] + 0.18, top[0] + 0.15, SL, top[1] + 0.4, mat=1)
    # realm signature props
    if style == "sawtooth":                                # foundry chimneys with ember mouths
        for y in (-SL * 0.6, SL * 0.6):
            cx = R * 0.6
            m.prism([(cx + 0.9 * math.cos(k * math.pi / 4), y + 0.9 * math.sin(k * math.pi / 4)) for k in range(8)], base + H, base + H + 7, 0, ribc)
            m.prism([(cx + 1.0 * math.cos(k * math.pi / 4), y + 1.0 * math.sin(k * math.pi / 4)) for k in range(8)], base + H + 7, base + H + 7.4, 1, bottom=True)
    if style == "aframe":                                  # hanging lanterns
        for i in range(P["bays"] - 1):
            y = -SL + (i + 0.5) * (2 * SL / (P["bays"] - 1))
            for x in (-R * 0.45, R * 0.45):
                zt = base + H * 1.45 * (1 - abs(x) / R)
                m.box(x - 0.03, y - 0.03, zt - 2.0, x + 0.03, y + 0.03, zt, col=ribc)
                m.prism([(x + 0.3 * math.cos(k * math.pi / 3), y + 0.3 * math.sin(k * math.pi / 3)) for k in range(6)], zt - 2.6, zt - 2.0, 1, bottom=True)
    if style == "shards":                                  # floating void crystals above the crest
        for k, y in enumerate((-SL * 0.7, -SL * 0.2, SL * 0.35, SL * 0.8)):
            z0 = base + H + 2.5 + (k % 2) * 1.5
            m.prism([(0.8 * math.cos(a * math.pi / 2 + 0.4), y + 0.8 * math.sin(a * math.pi / 2 + 0.4)) for a in range(4)], z0, z0 + 2.2, 1, bottom=True)
    if style == "sail":                                    # mast at the high edge
        m.box(R - 0.3, -0.3, ph, R + 0.3, 0.3, base + H * 1.25 + 5, col=ribc)
        m.box(R - 0.12, -0.12, base + H * 1.25 + 5, R + 0.12, 0.12, base + H * 1.25 + 5.8, mat=1)
    if style == "gothic":                                  # spire finials on every other rib
        for i in range(0, P["bays"], 2):
            y = -SL + i * (2 * SL / (P["bays"] - 1))
            m.prism([(0.35 * math.cos(k * math.pi / 2), y + 0.35 * math.sin(k * math.pi / 2)) for k in range(4)], top[1], top[1] + 3.2, 0, ribc)
    # benches (shared)
    for sx in (-1, 1):
        for k in range(4):
            y = -SL + 6 + k * 9.3
            m.box(sx * (W + pw - 1.2) - 0.3, y - 1.1, ph, sx * (W + pw - 1.2) + 0.3, y + 1.1, ph + 0.45, col=ribc)
    ob = m.finish(name, [mat_body(), em], coll, recalc=False)
    for i, sx in enumerate((-1, 1)):
        e = bpy.data.objects.new(f"slot_station_sign_{realm}_{i}", None); coll.objects.link(e); e.parent = ob
        e.location = (sx * (W + pw * 0.5), 0, base + H * 0.6); e.empty_display_size = 2
    e = bpy.data.objects.new(f"hook_platform_{realm}", None); coll.objects.link(e); e.parent = ob
    e.location = (W + pw / 2, 0, ph)
    return ob
