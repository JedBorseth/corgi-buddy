"""Bake Corgi's procedural Cycles materials to textures and export a real-time GLB.

Usage (official Blender 4.5+, GPU recommended):
  blender -b boxley.blend --python tools/blender/export_glb.py -- <out.glb> [texture_scale]

The source .blend is produced by the character build script. Node names that the
app animates (Corgi_Root, Jaw, Eye_L/R, Look_L/R, Brow_L/R, Flap_*) are kept.
"""
import bpy, math, sys, os

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = argv[0] if argv else "/tmp/boxley.glb"
TEX_SCALE = float(argv[1]) if len(argv) > 1 else 1.0
os.makedirs(os.path.dirname(OUT), exist_ok=True)

scene = bpy.context.scene
scene.frame_set(1)
O = bpy.data.objects

# ------------------------------------------------------------------ rest pose
for ob in O:
    ob.animation_data_clear()
    for c in list(ob.constraints):
        ob.constraints.remove(c)
root = O["Boxley_Root"]  # name in the source .blend
root.name = "Corgi_Root"
if "Label_Name" in O and O["Label_Name"].type == "FONT":
    O["Label_Name"].data.body = "CORGI"
root.location = (0, 0, 0); root.rotation_euler = (0, 0, 0); root.scale = (1, 1, 1)
O["Jaw"].rotation_euler = (0, 0, 0)
for name, tilt in (("Flap_Front", 0.30), ("Flap_Back", 0.52), ("Flap_Left", 0.80), ("Flap_Right", 0.66)):
    O[name].rotation_euler.x = tilt
for s in "LR":
    O[f"Eye_{s}"].scale = (1, 1, 1.2)
    O[f"Look_{s}"].rotation_euler = (0, 0, 0)
bpy.context.view_layer.update()

# ------------------------------------------------------------------ apply modifiers / curves -> meshes
def descendants(ob):
    out = []
    for c in ob.children:
        out.append(c); out += descendants(c)
    return out

dg = bpy.context.evaluated_depsgraph_get()
# bake AO without the eyes/brows/prints so closing the eyes doesn't reveal dark sockets
AO_HIDE = ("Sclera", "Iris", "Catch", "Brow", "Print", "Stamp", "Label")

for ob in descendants(root):
    if ob.type == "MESH" and ob.modifiers and not ob.name.endswith("_Cutter"):
        me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
        ob.modifiers.clear(); ob.data = me
    elif ob.type == "FONT":
        me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), depsgraph=dg)
        new = bpy.data.objects.new(ob.name + "_m", me)
        scene.collection.objects.link(new)
        new.parent = ob.parent; new.matrix_parent_inverse = ob.matrix_parent_inverse.copy()
        new.location, new.rotation_euler, new.scale = ob.location, ob.rotation_euler, ob.scale
        nm = ob.name; bpy.data.objects.remove(ob); new.name = nm

keep = {root} | set(descendants(root))
for ob in list(O):
    if ob not in keep or ob.name.endswith("_Cutter") or ob.name == "Focus":
        bpy.data.objects.remove(ob)
bpy.context.view_layer.update()

# ------------------------------------------------------------------ render / bake settings
scene.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "CUDA"; prefs.get_devices()
for d in prefs.devices: d.use = (d.type == "CUDA")
scene.cycles.device = "GPU"
scene.render.bake.margin = 8
scene.render.bake.use_clear = True

def select_only(ob):
    for o in bpy.context.view_layer.objects: o.select_set(False)
    ob.select_set(True); bpy.context.view_layer.objects.active = ob

def unwrap(ob, margin=0.004):
    select_only(ob)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=margin, area_weight=0.0,
                             correct_aspect=True, scale_to_bounds=False)
    bpy.ops.uv.pack_islands(margin=margin)
    bpy.ops.object.mode_set(mode="OBJECT")

def new_image(name, size, data=False):
    size = max(64, int(size * TEX_SCALE))
    img = bpy.data.images.new(name, size, size, alpha=False, float_buffer=False)
    if data: img.colorspace_settings.name = "Non-Color"
    return img

def bake(ob, img, kind, samples, **kw):
    for slot in ob.material_slots:
        nt = slot.material.node_tree
        node = nt.nodes.get("__bake__") or nt.nodes.new("ShaderNodeTexImage")
        node.name = "__bake__"; node.image = img
        for n in nt.nodes: n.select = False
        node.select = True; nt.nodes.active = node
    scene.cycles.samples = samples
    select_only(ob)
    bpy.ops.object.bake(type=kind, **kw)
    print("BAKED", ob.name, kind, img.size[0])

def gltf_output_group():
    g = bpy.data.node_groups.get("glTF Material Output")
    if g: return g
    g = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
    g.interface.new_socket("Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    g.nodes.new("NodeGroupInput")
    return g

def baked_material(name, col, rough, nrm, ao=None, sheen=0.25):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; b = nt.nodes["Principled BSDF"]
    def tex(img, loc):
        t = nt.nodes.new("ShaderNodeTexImage"); t.image = img; t.location = loc; return t
    tc = tex(col, (-600, 300)); nt.links.new(tc.outputs["Color"], b.inputs["Base Color"])
    tr = tex(rough, (-600, 0)); nt.links.new(tr.outputs["Color"], b.inputs["Roughness"])
    tn = tex(nrm, (-600, -300)); nm = nt.nodes.new("ShaderNodeNormalMap"); nm.location = (-300, -300)
    nt.links.new(tn.outputs["Color"], nm.inputs["Color"]); nt.links.new(nm.outputs["Normal"], b.inputs["Normal"])
    b.inputs["Metallic"].default_value = 0.0
    b.inputs["Sheen Weight"].default_value = sheen
    b.inputs["Sheen Roughness"].default_value = 0.45
    b.inputs["Sheen Tint"].default_value = (1.0, 0.85, 0.65, 1)
    if ao is not None:
        ta = tex(ao, (-600, -600))
        sep = nt.nodes.new("ShaderNodeSeparateColor"); sep.location = (-300, -600)
        nt.links.new(ta.outputs["Color"], sep.inputs["Color"])
        g = nt.nodes.new("ShaderNodeGroup"); g.node_tree = gltf_output_group(); g.location = (300, -600)
        nt.links.new(sep.outputs["Red"], g.inputs["Occlusion"])
    return m

def assign(ob, mat):
    ob.data.materials.clear(); ob.data.materials.append(mat)
    for p in ob.data.polygons: p.material_index = 0

# ------------------------------------------------------------------ cardboard parts
CARD = [("Box_Body", 2048), ("Jaw", 512), ("Brow_L", 256), ("Brow_R", 256),
        ("Flap_Front", 1024), ("Flap_Back", 1024), ("Flap_Left", 1024), ("Flap_Right", 1024)]
baked = {}
for name, size in CARD:
    ob = O[name]
    unwrap(ob, 0.003 if size >= 1024 else 0.01)
    imgs = dict(col=new_image(f"{name}_color", size), rough=new_image(f"{name}_rough", size // 2, True),
                nrm=new_image(f"{name}_normal", size, True), ao=new_image(f"{name}_ao", size // 2, True))
    bake(ob, imgs["col"], "DIFFUSE", 8, pass_filter={"COLOR"})
    bake(ob, imgs["rough"], "ROUGHNESS", 4)
    bake(ob, imgs["nrm"], "NORMAL", 16, normal_space="TANGENT")
    if scene.world: scene.world.light_settings.distance = 0.25
    hidden = [o for o in descendants(root) if o.name.startswith(AO_HIDE) and o is not ob]
    for o in hidden: o.hide_render = True
    bake(ob, imgs["ao"], "AO", 96)
    for o in hidden: o.hide_render = False
    baked[name] = imgs

for name, imgs in baked.items():
    assign(O[name], baked_material(f"{name}_mat", imgs["col"], imgs["rough"], imgs["nrm"], imgs["ao"]))

# ------------------------------------------------------------------ iris: planar UVs + baked colour
iris_mat = bpy.data.materials["Iris"]
R = 0.082 * 1.004 * math.sin(math.radians(40))
for s in "LR":
    ob = O[f"Iris_{s}"]
    me = ob.data
    uv = me.uv_layers.new(name="UVMap")
    for loop in me.loops:
        v = me.vertices[loop.vertex_index].co
        uv.data[loop.index].uv = (0.5 + v.x / (2 * R), 0.5 + v.z / (2 * R))
iris_img = new_image("Iris_color", 512)
bake(O["Iris_L"], iris_img, "DIFFUSE", 8, pass_filter={"COLOR"})
m = bpy.data.materials.new("Iris_mat"); m.use_nodes = True
b = m.node_tree.nodes["Principled BSDF"]
t = m.node_tree.nodes.new("ShaderNodeTexImage"); t.image = iris_img
m.node_tree.links.new(t.outputs["Color"], b.inputs["Base Color"])
b.inputs["Roughness"].default_value = 0.55
b.inputs["Coat Weight"].default_value = 0.35; b.inputs["Coat Roughness"].default_value = 0.05
for s in "LR": assign(O[f"Iris_{s}"], m)

# ------------------------------------------------------------------ simple glTF-friendly materials
def plain(name, color, rough=0.6, coat=0.0, coat_rough=0.05, emission=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Coat Weight"].default_value = coat; b.inputs["Coat Roughness"].default_value = coat_rough
    if emission:
        b.inputs["Emission Color"].default_value = (*color, 1)
        b.inputs["Emission Strength"].default_value = emission
    return m

sclera = plain("Sclera_mat", (0.82, 0.80, 0.76), 0.35, 0.7, 0.04)
catch = plain("Catchlight_mat", (1, 1, 1), 0.5, emission=4.0)
ink = plain("Ink_mat", (0.055, 0.04, 0.028), 0.75)
red = plain("Stamp_mat", (0.30, 0.045, 0.03), 0.75)
paper = plain("Paper_mat", (0.78, 0.76, 0.70), 0.55)
label_ink = plain("LabelInk_mat", (0.02, 0.02, 0.02), 0.45)
cavity = plain("Cavity_mat", (0.035, 0.006, 0.006), 0.9)
tongue = plain("Tongue_mat", (0.42, 0.05, 0.06), 0.35, 0.3, 0.2)
for ob in descendants(root):
    if ob.type != "MESH": continue
    n = ob.name
    if n.startswith("Sclera"): assign(ob, sclera)
    elif n.startswith("Catch"): assign(ob, catch)
    elif n.startswith("Print_"): assign(ob, ink)
    elif n.startswith("Stamp_"): assign(ob, red)
    elif n == "Label": assign(ob, paper)
    elif n.startswith("Label_"): assign(ob, label_ink)
    elif n == "Mouth_Cavity": assign(ob, cavity)
    elif n == "Tongue": assign(ob, tongue)

# ------------------------------------------------------------------ export
for o in bpy.context.view_layer.objects: o.select_set(False)
for ob in [root] + descendants(root):
    ob.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_apply=True,
                          export_yup=True, export_animations=False, export_cameras=False, export_lights=False,
                          export_image_format="JPEG", export_jpeg_quality=90, export_extras=False)
print("EXPORTED", OUT, os.path.getsize(OUT))
