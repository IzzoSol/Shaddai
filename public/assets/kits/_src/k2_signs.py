# SHADDAI Kit 2 - neon signs. Run inside Blender 5.x after k1_tower.py is exec'd into the same namespace
# (reuses MB, mat_body, PAL). Atlas comes from k2_sign_atlas.py; cell order = SIGNS order there.
# Contract: origin at wall-mount bottom centre, sign face points Blender -Y (glTF +Z), wall plane = y 0.
import bpy, os

KITS = r"C:\Users\Brittany\Shaddai\public\assets\kits"
ATLAS = os.path.join(KITS, "shaddai_sign_atlas_v01.png")
NAMES = ["forge", "academy", "bank", "colosseum", "market", "arcade", "embassy", "generic"]
SIGN_DEFAULTS = dict(W=8.0, H=4.0, plate=0.25, standoff=0.35, rim=0.18, rim_proud=0.08, strength=2.0)


def mat_sign(strength):
    m = bpy.data.materials.get("em_sign_atlas")
    if m: return m
    m = bpy.data.materials.new("em_sign_atlas"); m.use_nodes = True
    nt = m.node_tree; b = nt.nodes["Principled BSDF"]
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(ATLAS, check_existing=True)
    b.inputs["Base Color"].default_value = (0, 0, 0, 1)
    nt.links.new(tex.outputs["Color"], b.inputs["Emission Color"])
    b.inputs["Emission Strength"].default_value = strength
    b.inputs["Roughness"].default_value = 0.3
    return m


def build_signs(seed=0, **over):
    """seed is unused (signs are fully specified) but kept for the manifest contract."""
    P = dict(SIGN_DEFAULTS); P.update(over)
    W, H, pl, so, rim, rp = P["W"], P["H"], P["plate"], P["standoff"], P["rim"], P["rim_proud"]
    coll = bpy.data.collections.get("K2_signs") or bpy.data.collections.new("K2_signs")
    if coll.name not in bpy.context.scene.collection.children: bpy.context.scene.collection.children.link(coll)
    for o in list(coll.objects): bpy.data.objects.remove(o, do_unlink=True)
    root = bpy.data.objects.new("shaddai_sign_kit", None); coll.objects.link(root)
    body, em = mat_body(), mat_sign(P["strength"])
    y0, y1 = -(so + pl), -so                               # plate spans y0..y1, standoffs y1..0
    yf = y0 - rp + 0.02                                     # face sits 2 cm behind rim lip (no z-fight)
    for i, nm in enumerate(NAMES):
        m = MB()
        m.box(-W/2, y0, 0, W/2, y1, H, col="graphite")                                   # plate
        for x0, z0, x1, z1 in ((-W/2, 0, W/2, rim), (-W/2, H-rim, W/2, H), (-W/2, rim, -W/2+rim, H-rim), (W/2-rim, rim, W/2, H-rim)):
            m.box(x0, y0 - rp, z0, x1, y0, z1, col="obsidian", bottom=(z0 == 0), top=(z1 == H))   # rim
        for sx in (-1, 1):
            for z in (H * 0.25, H * 0.75):
                x = sx * W * 0.32
                m.box(x-0.12, y1, z-0.12, x+0.12, 0, z+0.12, col="stone")                   # standoffs
        a, b = rim * 0.5, rim * 0.5
        m.quad([(-W/2+a, yf, b), (W/2-a, yf, b), (W/2-a, yf, H-b), (-W/2+a, yf, H-b)], 1, "obsidian")  # face (-Y)
        ob = m.finish(f"shaddai_sign_{nm}", [body, em], coll); ob.parent = root
        # planar UVs: face -> atlas cell i (2 cols x 4 rows, 6 px pad); other faces -> a black texel
        me = ob.data; uv = me.uv_layers.new(name="UVMap")
        c, r = i % 2, i // 2; pad = 6 / 2048
        u0, u1 = c * 0.5 + pad, (c + 1) * 0.5 - pad
        v1, v0 = 1 - r * 0.25 - pad, 1 - (r + 1) * 0.25 + pad
        for poly in me.polygons:
            for li in poly.loop_indices:
                co = me.vertices[me.loops[li].vertex_index].co
                if poly.material_index == 1:
                    uv.data[li].uv = (u0 + (co.x + W/2 - a) / (W - 2*a) * (u1 - u0), v0 + (co.z - b) / (H - 2*b) * (v1 - v0))
                else:
                    uv.data[li].uv = (0.5, 0.0005)
        ob.location.x = (i % 4 - 1.5) * (W + 2.0)              # display grid only; reset to 0 for export
        ob.location.z = (1 - i // 4) * (H + 1.5)
        hook = bpy.data.objects.new(f"hook_sign_{nm}", None); coll.objects.link(hook)
        hook.parent = ob; hook.location = (0, yf, H / 2)       # face centre: flicker / district-id binding
    return root, coll, dict(P, names=NAMES, atlas="shaddai_sign_atlas_v01.png", cells="2x4 @1024x512, pad 6px")
