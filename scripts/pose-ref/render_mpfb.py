"""Pose-reference renderer using MPFB2 (MakeHuman for Blender) — CC0 human assets, nude base body.

MPFB2 (GPL, https://github.com/makehumancommunity/mpfb2) is installed as a Blender extension inside
`.venv-bpy/buser` (set BLENDER_USER_RESOURCES before launching). The CC0 `makehuman_system_assets`
pack (skins etc.) is unpacked into MPFB's user data dir.

Run with UTF-8 mode on Windows so MPFB can read .mhmat files:
  .venv-bpy\\Scripts\\python.exe -X utf8 scripts\\pose-ref\\render_mpfb.py [rest|stand|kneel|sit|bend …]
Output: data/pose-ref/mpfb_<pose>.png (512x768, Cycles CPU). This is an adult, unclothed base mannequin
(artist's anatomy reference) — no clothes applied; no self-drawn geometry.
"""
import os, sys, math

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
BUSER = os.path.join(ROOT, ".venv-bpy", "buser")
os.environ.setdefault("BLENDER_USER_RESOURCES", BUSER)
OUT = os.path.join(ROOT, "data", "pose-ref")
os.makedirs(OUT, exist_ok=True)
R = math.radians

import bpy
from mathutils import Vector, Matrix

# MPFB default rig (163 bones). Bone names:
#   arms:  upperarm01.L/.R -> upperarm02 -> lowerarm01/02 -> wrist -> fingers
#   legs:  upperleg01.L/.R -> upperleg02 -> lowerleg01/02 -> foot -> toes
#   spine: spine05 (lowest, at hips) -> spine04 -> spine03 -> spine02 -> spine01 -> neck01 -> … -> head
# Armature space: +X = character's left, -Y = front (towards camera), +Z = up.
POSES = {
    "rest": [],
    "stand": [
        ("upperarm01.L", "Y", 22), ("upperarm01.R", "Y", -22),
        ("lowerarm01.L", "Y", 6), ("lowerarm01.R", "Y", -6),
    ],
    "kneel": [
        ("upperleg01.L", "X", -6), ("upperleg01.R", "X", -6),
        ("lowerleg01.L", "X", 102), ("lowerleg01.R", "X", 102),
        ("spine04", "X", 6), ("head", "X", 6),
        ("upperarm01.L", "Y", 22), ("upperarm01.R", "Y", -22),
        ("lowerarm01.L", "Y", 8), ("lowerarm01.R", "Y", -8),
    ],
    "sit": [
        ("upperleg01.L", "X", -82), ("upperleg01.R", "X", -82),
        ("lowerleg01.L", "X", 68), ("lowerleg01.R", "X", 68),
        ("spine04", "X", -8), ("head", "X", 4),
        ("upperarm01.L", "Y", 18), ("upperarm01.R", "Y", -18),
    ],
    "bend": [
        ("spine04", "X", 30), ("spine03", "X", 22), ("spine02", "X", 14), ("neck01", "X", 14),
        ("upperleg01.L", "X", -22), ("upperleg01.R", "X", -22),
        ("lowerleg01.L", "X", 14), ("lowerleg01.R", "X", 14),
        ("upperarm01.L", "Y", 26), ("upperarm01.R", "Y", -26),
    ],
}


LOOKS = {
    # adult female (gender macro 1.0 = female), attractive CC0 skins from makehuman_system_assets
    "caucasian": {"macros": (("african", 0.0), ("asian", 0.0), ("caucasian", 1.0), ("gender", 1.0)), "skin": "young_caucasian_female2.mhmat", "hair": "long01", "brow": "eyebrow001", "lash": "eyelashes01",
                  "targets": [("measure-bust-circ-incr", 0.7), ("measure-waist-circ-decr", 0.6), ("hip-scale-horiz-incr", 0.5), ("buttocks-volume-incr", 0.5), ("mouth-lowerlip-volume-incr", 0.5), ("mouth-upperlip-volume-incr", 0.4), ("l-eye-height2-incr", 0.35), ("r-eye-height2-incr", 0.35), ("cheek-volume-decr", 0.35)]},
    "asian": {"macros": (("african", 0.0), ("asian", 1.0), ("caucasian", 0.0), ("gender", 1.0)), "skin": "young_asian_female.mhmat", "hair": "long01", "brow": "eyebrow001", "lash": "eyelashes01",
              "targets": [("measure-bust-circ-incr", 0.6), ("measure-waist-circ-decr", 0.6), ("hip-scale-horiz-incr", 0.4), ("buttocks-volume-incr", 0.4), ("mouth-lowerlip-volume-incr", 0.45), ("mouth-upperlip-volume-incr", 0.35), ("l-eye-height2-incr", 0.35), ("r-eye-height2-incr", 0.35), ("cheek-volume-decr", 0.35)]},
    "male": {"macros": (("african", 0.0), ("asian", 0.0), ("caucasian", 1.0), ("gender", 0.0)), "skin": "young_caucasian_male2.mhmat", "hair": "short02", "brow": "eyebrow001", "lash": "eyelashes01"},
}


def build_human(look="caucasian", with_assets=True):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.preferences.addon_enable(module="bl_ext.user_default.mpfb")
    from bl_ext.user_default.mpfb.services.humanservice import HumanService
    from bl_ext.user_default.mpfb.services.targetservice import TargetService
    from bl_ext.user_default.mpfb.services.assetservice import AssetService
    from bl_ext.user_default.mpfb.services.locationservice import LocationService
    from bl_ext.user_default.mpfb.entities.objectproperties import HumanObjectProperties

    spec = LOOKS.get(look, LOOKS["caucasian"])
    h = HumanService.create_human()
    for k, v in spec["macros"]:
        try:
            HumanObjectProperties.set_value(k, v, entity_reference=h)
        except Exception as e:
            print("  [warn] macro", k, e)
    TargetService.reapply_macro_details(h)
    # individual shaping targets (beauty tuning): (name, weight)
    for tname, w in spec.get("targets", []):
        try:
            tp = AssetService.find_asset_absolute_path(tname + ".target.gz", asset_subdir="targets")
            if not tp:
                tp = None
            if tp:
                TargetService.load_target(h, tp, weight=w)
            else:
                print("  [warn] target not found", tname)
        except Exception as e:
            print("  [warn] target", tname, type(e).__name__, e)
    rig = HumanService.add_builtin_rig(h, "default")
    try:
        path = AssetService.find_asset_absolute_path(spec["skin"], asset_subdir="skins")
        print("  skin:", path)
        HumanService.set_character_skin(path, h, skin_type="MAKESKIN")
    except Exception as e:
        print("  [warn] skin failed -> clay material:", type(e).__name__, e)
        clay = bpy.data.materials.new("Clay"); clay.use_nodes = True
        bs = clay.node_tree.nodes.get("Principled BSDF")
        bs.inputs["Base Color"].default_value = (0.82, 0.69, 0.62, 1); bs.inputs["Roughness"].default_value = 0.62
        h.data.materials.clear(); h.data.materials.append(clay)
    if with_assets:
        data = LocationService.get_user_data()
        def attach(rel, asset_type, mat_type="MAKESKIN"):
            p = os.path.join(data, rel)
            try:
                HumanService.add_mhclo_asset(p, h, asset_type=asset_type, material_type=mat_type)
                print("  +", asset_type, os.path.basename(rel))
            except Exception as e:
                print("  [warn] asset", asset_type, type(e).__name__, e)
        # eyes: high-poly mesh + a brown eye material; brows, lashes, hair (all CC0 system assets)
        attach(r"eyes\high-poly\high-poly.mhclo", "Eyes", mat_type="MAKESKIN")
        try:
            eye_mat = os.path.join(data, "eyes", "materials", "brown.mhmat")
            eye_obj = next((o for o in bpy.data.objects if o.name.lower().startswith("eye") or "high-poly" in o.name.lower()), None)
            if eye_obj is not None and eye_obj.type == "MESH":
                hm = HumanService.add_mhmat_to_material(eye_mat, eye_obj.data.materials[0], skin_type="MAKESKIN") if hasattr(HumanService, "add_mhmat_to_material") else None
                print("  eye material set:", hm)
        except Exception as e:
            print("  [warn] eye material", type(e).__name__, e)
        attach(os.path.join("eyebrows", spec["brow"], spec["brow"] + ".mhclo"), "Eyebrows")
        attach(os.path.join("eyelashes", spec["lash"], spec["lash"] + ".mhclo"), "Eyelashes")
        attach(os.path.join("hair", spec["hair"], spec["hair"] + ".mhclo"), "Hair")
    return h, rig


def clear_pose(arm):
    arm.animation_data_clear()
    for pb in arm.pose.bones:
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = (0, 0, 0)
        pb.location = (0, 0, 0)
        pb.scale = (1, 1, 1)


def apply_pose(arm, ops):
    clear_pose(arm)
    bpy.context.view_layer.update()
    for short, axis, deg in ops:
        pb = arm.pose.bones.get(short)
        if pb is None:
            print("  [warn] no bone", short); continue
        bpy.context.view_layer.update()
        head = pb.matrix.to_translation()
        rot = Matrix.Rotation(R(deg), 4, axis)
        m = Matrix.Translation(head) @ rot @ Matrix.Translation(-head)
        pb.matrix = m @ pb.matrix
    bpy.context.view_layer.update()


def bounds(objs):
    deps = bpy.context.evaluated_depsgraph_get()
    mn = Vector((1e9, 1e9, 1e9)); mx = Vector((-1e9, -1e9, -1e9))
    for o in objs:
        if o.type != "MESH":
            continue
        eo = o.evaluated_get(deps)
        me = eo.to_mesh()
        mw = eo.matrix_world
        for v in me.vertices:
            w = mw @ v.co
            for i in range(3):
                mn[i] = min(mn[i], w[i]); mx[i] = max(mx[i], w[i])
        eo.to_mesh_clear()
    return mn, mx


def setup_scene():
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"; sc.cycles.device = "CPU"; sc.cycles.samples = 24; sc.cycles.use_denoising = True
    sc.render.resolution_x = 512; sc.render.resolution_y = 768; sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = "PNG"; sc.render.film_transparent = False
    sc.view_settings.view_transform = "Filmic"
    sc.view_settings.look = "Medium Contrast"
    w = bpy.data.worlds.new("W"); sc.world = w; w.use_nodes = True
    bg = w.node_tree.nodes.get("Background"); bg.inputs[0].default_value = (0.80, 0.78, 0.74, 1); bg.inputs[1].default_value = 0.32
    cam_data = bpy.data.cameras.new("Cam"); cam_data.type = "ORTHO"; cam_data.ortho_scale = 2.15
    cam = bpy.data.objects.new("Cam", cam_data); sc.collection.objects.link(cam)
    cam.location = (0, -6, 1.0); cam.rotation_euler = (R(90), 0, 0); sc.camera = cam
    for nm, loc, energy, size in [("key", (2.2, -3.5, 3.0), 150, 2.2), ("fill", (-3.0, -2.5, 1.5), 45, 2.5), ("rim", (0.0, 3.0, 2.5), 90, 2.0)]:
        ld = bpy.data.lights.new(nm, "AREA"); ld.energy = energy; ld.size = size
        lo = bpy.data.objects.new(nm, ld); sc.collection.objects.link(lo); lo.location = loc
        d = Vector((0, 0, 1.0)) - Vector(loc); lo.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    bpy.ops.mesh.primitive_plane_add(size=14, location=(0, 0, 0))
    floor = bpy.context.active_object; floor.name = "Floor"
    fm = bpy.data.materials.new("FloorMat"); fm.use_nodes = True
    bs = fm.node_tree.nodes.get("Principled BSDF")
    bs.inputs["Base Color"].default_value = (0.80, 0.77, 0.72, 1); bs.inputs["Roughness"].default_value = 0.9
    floor.data.materials.append(fm)
    return cam


def main():
    names = [a for a in sys.argv[1:] if not a.startswith("-")]
    look = "caucasian"
    for a in sys.argv[1:]:
        if a.startswith("--look="):
            look = a.split("=", 1)[1] or "caucasian"
    todo = [k for k in POSES if not names or k in names]
    h, rig = build_human(look=look, with_assets=True)
    print("LOOK:", look, "| human dims:", tuple(round(v, 3) for v in h.dimensions), "verts", len(h.data.vertices), "rig bones", len(rig.data.bones))
    print("materials:", [m.name for m in bpy.data.materials])
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    cam = setup_scene()
    sc = bpy.context.scene
    for name in todo:
        apply_pose(rig, POSES[name])
        bpy.context.view_layer.update()
        mn, mx = bounds(meshes)
        rig.location.z += 0.005 - mn.z
        bpy.context.view_layer.update()
        mn, mx = bounds(meshes)
        cz = (mn.z + mx.z) / 2
        cam.data.ortho_scale = max(2.15, (mx.z - mn.z) * 1.16)
        cam.location = (0, -6, cz)
        sc.render.filepath = os.path.join(OUT, f"mpfb_{look}_{name}.png")
        print(f"render mpfb_{name}: z=[{mn.z:.2f},{mx.z:.2f}] ortho={cam.data.ortho_scale:.2f}")
        bpy.ops.render.render(write_still=True)
    print("done ->", OUT)


if __name__ == "__main__":
    main()
