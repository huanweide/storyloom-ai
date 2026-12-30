"""Pose-reference renderer (open-source rigged mannequin + headless bpy).

Source model: three.js examples `Xbot.glb` (Mixamo-style rig), downloaded to assets/Xbot.glb.
We NEVER draw a body ourselves: we rotate the bones of this open-source rig in Blender (bpy)
and render a PNG pose reference that can be handed to an image-edit model.

Usage:
  .venv-bpy\\Scripts\\python.exe scripts\\pose-ref\\render_poses.py            # all poses
  .venv-bpy\\Scripts\\python.exe scripts\\pose-ref\\render_poses.py stand kneel # subset
Output: data/pose-ref/<pose>.png (512x768), data/pose-ref/_contact.png (optional montage skipped)
"""
import os, sys, math
import bpy
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
GLB = os.path.join(HERE, "assets", "Xbot.glb")
OUT = os.path.join(ROOT, "data", "pose-ref")
os.makedirs(OUT, exist_ok=True)
R = math.radians

# Each pose is an ordered list of (bone, armature-space axis, degrees). Rotations are applied
# around the bone's HEAD in armature space, in order (parent before child).
# Armature space of Xbot: +X = character's left, -Y = front (towards camera), +Z = up.
#   arms:  LeftArm about Y +deg lowers the left arm; RightArm about Y -deg lowers the right arm.
#   legs:  UpLeg about X -deg = hip flexion (thigh forward); Leg about X +deg = knee flexion (shin back).
#   spine: Spine about X +deg = bend forward.
POSES = {
    "stand": [
        ("LeftArm", "Y", 66), ("RightArm", "Y", -66),
        ("LeftForeArm", "Y", 10), ("RightForeArm", "Y", -10),
        ("LeftShoulder", "Y", 6), ("RightShoulder", "Y", -6),
    ],
    # knees on the floor, torso upright, arms loosely at the sides
    "kneel": [
        ("LeftUpLeg", "X", -6), ("RightUpLeg", "X", -6),
        ("LeftLeg", "X", 102), ("RightLeg", "X", 102),
        ("Spine", "X", 6), ("Head", "X", 6),
        ("LeftArm", "Y", 66), ("RightArm", "Y", -66),
        ("LeftForeArm", "X", 25), ("RightForeArm", "X", 25),
    ],
    # sitting on the floor, knees up, leaning back a little, hands on thighs
    "sit": [
        ("LeftUpLeg", "X", -82), ("RightUpLeg", "X", -82),
        ("LeftLeg", "X", 68), ("RightLeg", "X", 68),
        ("Spine", "X", -8), ("Head", "X", 4),
        ("LeftArm", "Y", 62), ("RightArm", "Y", -62),
        ("LeftForeArm", "X", -18), ("RightForeArm", "X", -18),
    ],
    # standing forward bend, hips pushed back, hands towards the knees
    "bend": [
        ("Spine", "X", 40), ("Spine1", "X", 24), ("Spine2", "X", 14), ("Neck", "X", 14),
        ("LeftUpLeg", "X", -22), ("RightUpLeg", "X", -22),
        ("LeftLeg", "X", 14), ("RightLeg", "X", 14),
        ("LeftArm", "Y", 70), ("RightArm", "Y", -70),
        ("LeftForeArm", "Y", 0), ("RightForeArm", "Y", 0),
    ],
    # 跪伏: knees on the floor, torso folded forward, arms reaching down/forward
    "prostrate": [
        ("LeftUpLeg", "X", -6), ("RightUpLeg", "X", -6),
        ("LeftLeg", "X", 108), ("RightLeg", "X", 108),
        ("Spine", "X", 52), ("Spine1", "X", 26), ("Spine2", "X", 16), ("Neck", "X", 10), ("Head", "X", 8),
        ("LeftArm", "Y", 60), ("RightArm", "Y", -60),
        ("LeftArm", "X", -48), ("RightArm", "X", -48),
        ("LeftForeArm", "Y", 12), ("RightForeArm", "Y", -12),
    ],
    # 仰躺: flat on the back, arms resting at the sides (yaw 90 so the camera sees the full length)
    "lie": [
        ("Hips", "X", -90),
        ("LeftUpLeg", "Z", 10), ("RightUpLeg", "Z", -10),
        ("LeftArm", "Z", 18), ("RightArm", "Z", -18),
    ],
    # 双腿大张: on the back, knees bent and thighs spread wide open
    "spread": [
        ("Hips", "X", -90),
        ("LeftUpLeg", "Z", 44), ("RightUpLeg", "Z", -44),
        ("LeftUpLeg", "X", -30), ("RightUpLeg", "X", -30),
        ("LeftLeg", "X", 72), ("RightLeg", "X", 72),
        ("LeftArm", "Z", 24), ("RightArm", "Z", -24),
    ],
    # 抬腿: on the back, both legs lifted up
    "legsUp": [
        ("Hips", "X", -90),
        ("LeftUpLeg", "X", -72), ("RightUpLeg", "X", -72),
        ("LeftLeg", "X", 14), ("RightLeg", "X", 14),
        ("LeftArm", "Z", 22), ("RightArm", "Z", -22),
    ],
    # 反剪: standing, both arms pulled behind the back
    "armsBack": [
        ("LeftArm", "Y", 66), ("RightArm", "Y", -66),
        ("LeftArm", "X", 42), ("RightArm", "X", 42),
        ("LeftArm", "Y", 20), ("RightArm", "Y", -20),
        ("Spine", "X", 4), ("Head", "X", -4),
    ],
}
# whole-armature yaw (degrees about +Z) used so lying poses lie across the portrait frame instead of
# pointing at the camera; standing/kneeling poses stay at 0.
POSE_YAW = {"lie": 90, "spread": 90, "legsUp": 90}
# lying poses are shot from a raised three-quarter view (looking down at the floor) so the opening
# between the legs and the lifted knees are readable, instead of an edge-on side silhouette.
POSE_TOPVIEW = {"lie", "spread", "legsUp"}

def clear_pose(arm):
    arm.animation_data_clear()
    for pb in arm.pose.bones:
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = (0, 0, 0)
        pb.location = (0, 0, 0)
        pb.scale = (1, 1, 1)

def apply_pose(arm, ops):
    """ops: list of (boneShortName, 'X'|'Y'|'Z', degrees), rotated about the bone head in armature space."""
    clear_pose(arm)
    bpy.context.view_layer.update()
    for short, axis, deg in ops:
        name = short if short.startswith("mixamorig:") else "mixamorig:" + short
        pb = arm.pose.bones.get(name)
        if pb is None:
            print("  [warn] no bone", name)
            continue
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
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 24
    sc.cycles.use_denoising = True
    sc.render.resolution_x = 512
    sc.render.resolution_y = 768
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = "PNG"
    sc.render.film_transparent = False
    sc.view_settings.view_transform = "Standard"
    # world: paper-like warm grey
    w = bpy.data.worlds.new("W"); sc.world = w; w.use_nodes = True
    bg = w.node_tree.nodes.get("Background"); bg.inputs[0].default_value = (0.86, 0.84, 0.80, 1); bg.inputs[1].default_value = 0.9
    # ortho camera from the front (-Y), looking +Y
    cam_data = bpy.data.cameras.new("Cam"); cam_data.type = "ORTHO"; cam_data.ortho_scale = 2.15
    cam = bpy.data.objects.new("Cam", cam_data); sc.collection.objects.link(cam)
    cam.location = (0, -6, 1.0); cam.rotation_euler = (R(90), 0, 0)
    sc.camera = cam
    # lights
    for nm, loc, energy, size in [("key", (2.5, -3.5, 3.0), 350, 2.0), ("fill", (-3.0, -2.5, 1.5), 120, 2.5), ("rim", (0.0, 3.0, 2.5), 260, 2.0)]:
        ld = bpy.data.lights.new(nm, "AREA"); ld.energy = energy; ld.size = size
        lo = bpy.data.objects.new(nm, ld); sc.collection.objects.link(lo); lo.location = loc
        d = Vector((0, 0, 1.0)) - Vector(loc)
        lo.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    # floor
    bpy.ops.mesh.primitive_plane_add(size=14, location=(0, 0, 0))
    floor = bpy.context.active_object; floor.name = "Floor"
    fm = bpy.data.materials.new("FloorMat"); fm.use_nodes = True
    bs = fm.node_tree.nodes.get("Principled BSDF"); bs.inputs["Base Color"].default_value = (0.80, 0.77, 0.72, 1); bs.inputs["Roughness"].default_value = 0.9
    floor.data.materials.append(fm)

def main():
    names = [a for a in sys.argv[1:] if not a.startswith("-")]
    todo = {k: v for k, v in POSES.items() if not names or k in names}
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=GLB)
    # drop helper sphere if present, keep armature + skinned meshes
    for o in list(bpy.data.objects):
        if o.name == "Icosphere":
            bpy.data.objects.remove(o, do_unlink=True)
    sc = bpy.context.scene
    # remove default cube/light/camera from empty factory? (empty has none)
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    print("meshes:", [(o.name, tuple(round(x, 2) for x in o.dimensions)) for o in meshes])
    setup_scene()
    floor = bpy.data.objects.get("Floor")
    cam = bpy.data.objects.get("Cam")
    for name, pose in todo.items():
        arm.rotation_mode = "XYZ"
        arm.rotation_euler = (0, 0, R(POSE_YAW.get(name, 0)))
        apply_pose(arm, pose)
        # ground the model: shift armature so lowest point sits on z=0.005
        mn, mx = bounds(meshes)
        h = mx.z - mn.z
        arm.location.z += 0.005 - mn.z
        bpy.context.view_layer.update()
        mn, mx = bounds(meshes)
        # frame camera: center at (x-mid, z-mid), ortho scale fits both extents with margin
        cx = (mn.x + mx.x) / 2
        cz = (mn.z + mx.z) / 2
        dz = mx.z - mn.z
        dx = mx.x - mn.x
        if name in POSE_TOPVIEW:
            cam.location = (cx - 0.6, -3.2, 3.4)
            target = Vector((cx, 0.15, cz))
            cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
            cam.data.ortho_scale = max(2.2, dx * 1.72, dz * 1.25)
        else:
            cam.data.ortho_scale = max(2.15, dz * 1.18, dx * (768.0 / 512.0) * 1.12)
            cam.location = (cx, -6, cz)
            cam.rotation_euler = (R(90), 0, 0)
        sc.render.filepath = os.path.join(OUT, f"{name}.png")
        print(f"render {name}: height={h:.2f} z=[{mn.z:.2f},{mx.z:.2f}] ortho={cam.data.ortho_scale:.2f}")
        bpy.ops.render.render(write_still=True)
    print("done ->", OUT)

if __name__ == "__main__":
    main()
