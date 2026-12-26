"""Inspect the rig/armature of an open-source GLB using bpy (headless Blender as a Python module).

Usage:  .venv-bpy\Scripts\python.exe scripts\pose-ref\inspect_glb.py [path-to.glb]
"""
import sys, os
import bpy

glb = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), "assets", "Xbot.glb")
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=glb)

print("=== OBJECTS ===")
for o in bpy.data.objects:
    print(f"  {o.type:10s} {o.name!r}  loc={tuple(round(v,3) for v in o.location)} scale={tuple(round(v,3) for v in o.scale)}")
print("=== ACTIONS ===")
for a in bpy.data.actions:
    print(" ", a.name, "frames", tuple(a.frame_range))

for o in bpy.data.objects:
    if o.type == "ARMATURE":
        print(f"=== BONES of {o.name} ({len(o.data.bones)}) ===")
        for b in o.data.bones:
            print(f"  {b.name:24s} parent={b.parent.name if b.parent else '-'}")
        print("=== POSE BONES (rotation_mode) ===")
        for pb in o.pose.bones[:8]:
            print(" ", pb.name, pb.rotation_mode)
    if o.type == "MESH":
        print(f"=== MESH {o.name}: verts={len(o.data.vertices)} dims={tuple(round(v,2) for v in o.dimensions)} ===")
