"""Render Corgi icon art (transparent PNG).

  blender -b corgi.blend --python render_icon.py -- out.png [app|face]

app  - 3/4 view of the whole box (exe / installer / large icon sizes)
face - straight-on crop of the face with a slightly open smile (tray / small sizes, legible at 16 px)
Eyes are aimed at the camera in both modes.
"""
import bpy, sys, math
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
out = argv[0]
mode = argv[1] if len(argv) > 1 else "app"

s = bpy.context.scene
s.frame_set(130)  # rest pose: eyes open, mouth closed, brows down
O = bpy.data.objects
for n in ("Backdrop",):
    if n in O: O[n].hide_render = True

cam = s.camera
cam.animation_data_clear()
for c in list(cam.constraints): cam.constraints.remove(c)
cam.data.dof.use_dof = False

# open the smile a little so it still reads at small sizes
if "Jaw" in O:
    O["Jaw"].animation_data_clear()
    O["Jaw"].rotation_euler.x = 0.30 if mode == "face" else 0.22

if mode == "face":
    # orthographic, square on to the front panel
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = 0.70
    cam.location = Vector((0.0, -4.0, 0.50))
    cam.rotation_euler = (math.radians(90), 0, 0)
else:
    ang = math.radians(-22)
    tgt = Vector((0, 0, 0.58))
    d = 2.75
    cam.data.type = "PERSP"
    cam.data.lens = 60
    cam.location = tgt + Vector((math.sin(ang) * d, -math.cos(ang) * d, 0.42))
    cam.rotation_euler = (tgt - cam.location).to_track_quat("-Z", "Y").to_euler()

# eyes look straight down the lens
if "Gaze_Target" in O:
    g = O["Gaze_Target"]
    g.animation_data_clear()
    g.location = Vector((cam.location.x, cam.location.y, 0.72))
for side in "LR":
    look = O.get(f"Look_{side}")
    if look:
        for c in look.constraints: c.influence = 1.0

s.render.resolution_x = s.render.resolution_y = 1024 if mode == "app" else 512
s.render.resolution_percentage = 100
s.render.film_transparent = True
s.render.use_motion_blur = False
s.cycles.samples = 128
s.use_nodes = False  # no vignette
prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "CUDA"; prefs.get_devices()
for dv in prefs.devices: dv.use = dv.type == "CUDA"
s.cycles.device = "GPU"
s.render.filepath = out
bpy.ops.render.render(write_still=True)
print("ICON", mode, out)
