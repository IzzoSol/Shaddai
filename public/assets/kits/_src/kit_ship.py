# SHADDAI kit shipping harness: fixed 3/4 shot, flat-black silhouette, GLB export, manifest.
# Writes ONLY under public/assets/kits/. Shot rig lives in "_shot_rig" and is never exported.
import bpy, json, math, os
from mathutils import Vector

KITS = r"C:\Users\Brittany\Shaddai\public\assets\kits"
SHOTS = os.path.join(KITS, "_shots")
MANIFEST = os.path.join(KITS, "_manifest.json")
KEY = Vector((0.45, -0.55, 0.70)).normalized()


def _bbox(coll):
    lo, hi = Vector((1e9,) * 3), Vector((-1e9,) * 3)
    for o in coll.objects:
        if o.type != "MESH": continue
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
    return lo, hi


def shot_rig(coll, res=(900, 1200), lens=40, az=-38, el=14, ground=True):
    sc = bpy.context.scene
    rig = bpy.data.collections.get("_shot_rig") or bpy.data.collections.new("_shot_rig")
    if rig.name not in sc.collection.children: sc.collection.children.link(rig)
    for o in list(rig.objects): bpy.data.objects.remove(o, do_unlink=True)
    bpy.context.view_layer.update()
    lo, hi = _bbox(coll); ctr = (lo + hi) / 2; size = (hi - lo).length
    cam = bpy.data.objects.new("shot_cam", bpy.data.cameras.new("shot_cam")); rig.objects.link(cam)
    cam.data.lens = lens; cam.data.clip_end = size * 10
    d = size * 1.12 * (40 / lens) * 1.05
    a, e = math.radians(az), math.radians(el)
    cam.location = ctr + Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e))) * d
    cam.rotation_euler = (ctr - cam.location).to_track_quat("-Z", "Y").to_euler()
    sun = bpy.data.objects.new("shot_key", bpy.data.lights.new("shot_key", "SUN")); rig.objects.link(sun)
    sun.data.energy = 4.0; sun.rotation_euler = (-KEY).to_track_quat("-Z", "Y").to_euler()
    if ground:
        me = bpy.data.meshes.new("shot_ground"); s = size * 12
        me.from_pydata([(-s,-s,-0.01),(s,-s,-0.01),(s,s,-0.01),(-s,s,-0.01)], [], [(0,1,2,3)])
        g = bpy.data.objects.new("shot_ground", me); rig.objects.link(g)
        gm = bpy.data.materials.get("shot_ground") or bpy.data.materials.new("shot_ground")
        gm.use_nodes = True; b = gm.node_tree.nodes["Principled BSDF"]
        b.inputs["Base Color"].default_value = (0.006, 0.008, 0.011, 1); b.inputs["Roughness"].default_value = 0.9
        me.materials.append(gm)
    sc.camera = cam
    sc.render.engine = "BLENDER_EEVEE"; sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.resolution_percentage = 100; sc.render.film_transparent = False
    try: sc.eevee.taa_render_samples = 24
    except Exception: pass
    w = sc.world or bpy.data.worlds.new("World"); sc.world = w; w.use_nodes = True
    w.node_tree.nodes["Background"].inputs["Color"].default_value = (0.008, 0.014, 0.018, 1)
    w.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.0
    _bloom(sc)
    return rig


def _bloom(sc):
    try:
        ng = bpy.data.node_groups.get("shot_bloom")
        if not ng:
            ng = bpy.data.node_groups.new("shot_bloom", "CompositorNodeTree")
            i = ng.nodes.new("CompositorNodeRLayers"); o = ng.nodes.new("NodeGroupOutput")
            ng.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
            gl = ng.nodes.new("CompositorNodeGlare")
            for k, v in (("Type", "Bloom"), ("Threshold", 1.0), ("Strength", 0.6), ("Size", 0.5)):
                if k in gl.inputs:
                    try: gl.inputs[k].default_value = v
                    except Exception: pass
            ng.links.new(i.outputs["Image"], gl.inputs["Image"]); ng.links.new(gl.outputs["Image"], o.inputs[0])
        sc.compositing_node_group = ng
        return True
    except Exception as ex:
        print("bloom skipped:", ex); return False


def render(path, silhouette=False):
    sc = bpy.context.scene; vl = bpy.context.view_layer
    rig = bpy.data.collections.get("_shot_rig")
    g = rig.objects.get("shot_ground") if rig else None
    bg = sc.world.node_tree.nodes["Background"].inputs["Color"]
    old_bg = tuple(bg.default_value); old_cng = getattr(sc, "compositing_node_group", None)
    if silhouette:
        blk = bpy.data.materials.get("shot_black") or bpy.data.materials.new("shot_black")
        blk.use_nodes = True; b = blk.node_tree.nodes["Principled BSDF"]
        b.inputs["Base Color"].default_value = (0, 0, 0, 1); b.inputs["Roughness"].default_value = 1
        b.inputs["Specular IOR Level"].default_value = 0
        vl.material_override = blk; bg.default_value = (1, 1, 1, 1)
        if g: g.hide_render = True
        try: sc.compositing_node_group = None
        except Exception: pass
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    if silhouette:
        vl.material_override = None; bg.default_value = old_bg
        if g: g.hide_render = False
        try: sc.compositing_node_group = old_cng
        except Exception: pass


def export_glb(root, coll, path):
    coll.hide_viewport = False                      # hidden objects can't be selected -> empty GLB (bit us once)
    for o in coll.objects: o.hide_set(False)
    for o in bpy.context.view_layer.objects: o.select_set(False)
    for o in coll.objects: o.select_set(True)
    bpy.context.view_layer.objects.active = root
    kw = dict(filepath=path, export_format="GLB", use_selection=True, export_yup=True,
              export_apply=True, export_extras=True, export_cameras=False, export_lights=False)
    try: bpy.ops.export_scene.gltf(export_vertex_color="MATERIAL", **kw)
    except TypeError: bpy.ops.export_scene.gltf(**kw)
    size = os.path.getsize(path)
    if size < 1024: raise RuntimeError(f"export produced an empty GLB ({size} B): {path}")
    return size


def log_manifest(entry):
    data = []
    if os.path.exists(MANIFEST):
        with open(MANIFEST, encoding="utf-8") as f: data = json.load(f)
    data = [d for d in data if d.get("file") != entry["file"]] + [entry]
    with open(MANIFEST, "w", encoding="utf-8") as f: json.dump(data, f, indent=2)


def mats_per_mesh(coll):
    return max((len(o.data.materials) for o in coll.objects if o.type == "MESH"), default=0)


def export_kit_at_origin(root, coll, path):
    """Kit GLBs: every top-level part sits at its own origin (display layout is restored after export)."""
    saved = {o.name: (tuple(o.location), tuple(o.scale)) for o in coll.objects if o.parent == root}
    root_loc = tuple(root.location); root.location = (0, 0, 0)
    for o in coll.objects:
        if o.parent == root: o.location = (0, 0, 0); o.scale = (1, 1, 1)
    bpy.context.view_layer.update()
    size = export_glb(root, coll, path)
    for n, (l, sc) in saved.items(): bpy.data.objects[n].location = l; bpy.data.objects[n].scale = sc
    root.location = root_loc
    return size
