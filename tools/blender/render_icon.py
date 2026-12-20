"""Render Corgi's app icon (transparent PNG). blender -b corgi.blend --python render_icon.py -- out.png"""
import bpy, sys, math
from mathutils import Vector
out = sys.argv[sys.argv.index("--") + 1]
s = bpy.context.scene
s.frame_set(130)
for n in ("Backdrop",):
    if n in bpy.data.objects: bpy.data.objects[n].hide_render = True
cam = s.camera
cam.animation_data_clear()
for c in list(cam.constraints): cam.constraints.remove(c)
ang = math.radians(-22)
tgt = Vector((0, 0, 0.56))
d = 3.3
cam.location = tgt + Vector((math.sin(ang) * d, -math.cos(ang) * d, 0.75))
cam.rotation_euler = (tgt - cam.location).to_track_quat("-Z", "Y").to_euler()
cam.data.lens = 60; cam.data.dof.use_dof = False
s.render.resolution_x = s.render.resolution_y = 512; s.render.resolution_percentage = 100
s.render.film_transparent = True; s.render.use_motion_blur = False
s.cycles.samples = 96; s.use_nodes = False
prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "CUDA"; prefs.get_devices()
for dv in prefs.devices: dv.use = dv.type == "CUDA"
s.cycles.device = "GPU"
s.render.filepath = out
bpy.ops.render.render(write_still=True)
