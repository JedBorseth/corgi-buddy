"""Build the Corgi cardboard-box character scene (source for the app model and the intro video).
Run: blender -b --factory-startup --python build_character.py -- <out.blend>
Optional: CORGI_ASSET_DIR=<dir containing audio/env.json> for the video lip-sync keys.
"""
import bpy, bmesh, math, json, sys, random, os
from mathutils import Vector, Matrix

ROOT = os.environ.get("CORGI_ASSET_DIR", os.getcwd())
OUT = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else f"{ROOT}/blend/boxley.blend"
random.seed(7)

# ---------------------------------------------------------------- scene reset
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.frame_start, scene.frame_end = 1, 132
scene.render.fps = 24

W, D, H = 0.80, 0.64, 0.86   # box outer size (x, y, z)
T = 0.011                     # cardboard thickness
FRONT = -D / 2

def link(obj):
    scene.collection.objects.link(obj)
    return obj

def mesh_obj(name, bm):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    return link(bpy.data.objects.new(name, me))

def empty(name, loc=(0, 0, 0), parent=None, size=0.1):
    e = link(bpy.data.objects.new(name, None))
    e.empty_display_size = size
    e.location = loc
    if parent: e.parent = parent
    return e

def smooth(obj):
    for p in obj.data.polygons: p.use_smooth = True

def prism(name, outline, y0, y1):
    """Closed prism from an XZ outline, extruded between y0 and y1."""
    bm = bmesh.new()
    a = [bm.verts.new((x, y0, z)) for x, z in outline]
    b = [bm.verts.new((x, y1, z)) for x, z in outline]
    n = len(outline)
    bm.faces.new(a); bm.faces.new(list(reversed(b)))
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((a[i], a[j], b[j], b[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return mesh_obj(name, bm)

# ---------------------------------------------------------------- root rig
root = empty("Boxley_Root", size=0.4)

# ---------------------------------------------------------------- materials
def new_mat(name):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial"); out.location = (1400, 0)
    return m, nt, out

def N(nt, kind, loc=(0, 0), **props):
    n = nt.nodes.new(kind); n.location = loc
    for k, v in props.items():
        if k in n.inputs: n.inputs[k].default_value = v
        else: setattr(n, k, v)
    return n

def L(nt, a, b): nt.links.new(a, b)

def ramp(nt, loc, stops):
    r = N(nt, "ShaderNodeValToRGB", loc)
    els = r.color_ramp.elements
    els[0].position, els[0].color = stops[0]
    els[1].position, els[1].color = stops[-1]
    for pos, col in stops[1:-1]:
        e = els.new(pos); e.color = col
    return r

def cardboard_material(name, rim=False):
    m, nt, out = new_mat(name)
    tc = N(nt, "ShaderNodeTexCoord", (-1600, 0)); tc.object = root
    co = tc.outputs["Object"]
    bsdf = N(nt, "ShaderNodeBsdfPrincipled", (900, 0))
    bsdf.inputs["Sheen Weight"].default_value = 0.25
    bsdf.inputs["Sheen Roughness"].default_value = 0.45
    bsdf.inputs["Sheen Tint"].default_value = (1.0, 0.85, 0.65, 1)
    L(nt, bsdf.outputs[0], out.inputs[0])

    # large-scale tone variation
    n1 = N(nt, "ShaderNodeTexNoise", (-1200, 400), **{"Scale": 3.0, "Detail": 6.0, "Roughness": 0.55})
    L(nt, co, n1.inputs["Vector"])
    base = ramp(nt, (-950, 400), [(0.30, (0.26, 0.125, 0.045, 1)), (0.70, (0.36, 0.19, 0.075, 1))])
    L(nt, n1.outputs["Fac"], base.inputs["Fac"])
    # sparse stains
    n2 = N(nt, "ShaderNodeTexNoise", (-1200, 150), **{"Scale": 5.0, "Detail": 8.0, "Roughness": 0.65})
    L(nt, co, n2.inputs["Vector"])
    stain = ramp(nt, (-950, 150), [(0.58, (1, 1, 1, 1)), (0.72, (0.78, 0.74, 0.70, 1))])
    L(nt, n2.outputs["Fac"], stain.inputs["Fac"])
    # fibres
    n3 = N(nt, "ShaderNodeTexNoise", (-1200, -100), **{"Scale": 420.0, "Detail": 10.0, "Roughness": 0.7})
    L(nt, co, n3.inputs["Vector"])
    fib = ramp(nt, (-950, -100), [(0.35, (0.90, 0.90, 0.90, 1)), (0.65, (1.06, 1.06, 1.06, 1))])
    L(nt, n3.outputs["Fac"], fib.inputs["Fac"])
    # flute stripes (vertical on front/back via X, on sides via Y)
    wx = N(nt, "ShaderNodeTexWave", (-1200, -350), wave_type="BANDS", bands_direction="X")
    wx.inputs["Scale"].default_value = 38.0; wx.inputs["Distortion"].default_value = 0.4
    wy = N(nt, "ShaderNodeTexWave", (-1200, -600), wave_type="BANDS", bands_direction="Y")
    wy.inputs["Scale"].default_value = 38.0; wy.inputs["Distortion"].default_value = 0.4
    L(nt, co, wx.inputs["Vector"]); L(nt, co, wy.inputs["Vector"])
    flute = N(nt, "ShaderNodeMath", (-950, -450), operation="MULTIPLY")
    L(nt, wx.outputs["Fac"], flute.inputs[0]); L(nt, wy.outputs["Fac"], flute.inputs[1])

    col = N(nt, "ShaderNodeMix", (-650, 300), data_type="RGBA", blend_type="MULTIPLY")
    col.inputs["Factor"].default_value = 1.0
    L(nt, base.outputs["Color"], col.inputs["A"]); L(nt, stain.outputs["Color"], col.inputs["B"])
    col2 = N(nt, "ShaderNodeMix", (-450, 300), data_type="RGBA", blend_type="MULTIPLY")
    col2.inputs["Factor"].default_value = 1.0
    L(nt, col.outputs["Result"], col2.inputs["A"]); L(nt, fib.outputs["Color"], col2.inputs["B"])

    # edge mask: difference between rounded (bevel) normal and true normal
    bev = N(nt, "ShaderNodeBevel", (-650, -300), samples=8)
    bev.inputs["Radius"].default_value = 0.0035
    geo = N(nt, "ShaderNodeNewGeometry", (-650, -500))
    dot = N(nt, "ShaderNodeVectorMath", (-450, -350), operation="DOT_PRODUCT")
    L(nt, bev.outputs[0], dot.inputs[0]); L(nt, geo.outputs["Normal"], dot.inputs[1])
    edge = N(nt, "ShaderNodeMapRange", (-250, -350))
    edge.inputs["From Min"].default_value = 0.995; edge.inputs["From Max"].default_value = 0.90
    L(nt, dot.outputs["Value"], edge.inputs["Value"])
    edge_n = N(nt, "ShaderNodeMath", (-50, -350), operation="MULTIPLY")
    L(nt, edge.outputs["Result"], edge_n.inputs[0]); L(nt, n3.outputs["Fac"], edge_n.inputs[1])

    worn = N(nt, "ShaderNodeMix", (-200, 300), data_type="RGBA", blend_type="SCREEN")
    L(nt, edge_n.outputs[0], worn.inputs["Factor"])
    L(nt, col2.outputs["Result"], worn.inputs["A"]); worn.inputs["B"].default_value = (0.45, 0.32, 0.19, 1)

    if rim:
        # corrugated cross-section: light liner bands + darker fluting gaps
        wr = N(nt, "ShaderNodeTexWave", (-450, 650), wave_type="BANDS", bands_direction="DIAGONAL",
               wave_profile="SIN")
        wr.inputs["Scale"].default_value = 55.0; wr.inputs["Distortion"].default_value = 0.0
        L(nt, co, wr.inputs["Vector"])
        rr = ramp(nt, (-250, 650), [(0.25, (0.38, 0.33, 0.28, 1)), (0.75, (1.05, 1.0, 0.95, 1))])
        L(nt, wr.outputs["Fac"], rr.inputs["Fac"])
        cm = N(nt, "ShaderNodeMix", (0, 450), data_type="RGBA", blend_type="MULTIPLY")
        cm.inputs["Factor"].default_value = 1.0
        L(nt, worn.outputs["Result"], cm.inputs["A"]); L(nt, rr.outputs["Color"], cm.inputs["B"])
        final_col = cm.outputs["Result"]
        rb = N(nt, "ShaderNodeBump", (300, -500)); rb.inputs["Strength"].default_value = 0.35
        rb.inputs["Distance"].default_value = 0.0015
        L(nt, wr.outputs["Fac"], rb.inputs["Height"])
        bump_src = rb
    else:
        final_col = worn.outputs["Result"]
        bump_src = None

    L(nt, final_col, bsdf.inputs["Base Color"])
    # roughness
    rgh = N(nt, "ShaderNodeMapRange", (500, -100))
    rgh.inputs["To Min"].default_value = 0.68; rgh.inputs["To Max"].default_value = 0.88
    L(nt, n1.outputs["Fac"], rgh.inputs["Value"]); L(nt, rgh.outputs["Result"], bsdf.inputs["Roughness"])

    # bump chain: bevel -> flutes -> fibres -> stains/dents
    b1 = N(nt, "ShaderNodeBump", (100, -650)); b1.inputs["Strength"].default_value = 0.05
    b1.inputs["Distance"].default_value = 0.0008
    L(nt, flute.outputs[0], b1.inputs["Height"]); L(nt, bev.outputs[0], b1.inputs["Normal"])
    b2 = N(nt, "ShaderNodeBump", (300, -650)); b2.inputs["Strength"].default_value = 0.12
    b2.inputs["Distance"].default_value = 0.0003
    L(nt, n3.outputs["Fac"], b2.inputs["Height"]); L(nt, b1.outputs[0], b2.inputs["Normal"])
    b3 = N(nt, "ShaderNodeBump", (500, -650)); b3.inputs["Strength"].default_value = 0.08
    b3.inputs["Distance"].default_value = 0.004
    L(nt, n2.outputs["Fac"], b3.inputs["Height"]); L(nt, b2.outputs[0], b3.inputs["Normal"])
    last = b3
    if bump_src:
        L(nt, b3.outputs[0], bump_src.inputs["Normal"]); last = bump_src
    L(nt, last.outputs[0], bsdf.inputs["Normal"])
    return m

M_CARD = cardboard_material("Cardboard")
M_RIM = cardboard_material("Cardboard_Edge", rim=True)

def simple_mat(name, color, rough=0.5, coat=0.0, emission=None, sss=0.0, metallic=0.0):
    m, nt, out = new_mat(name)
    b = N(nt, "ShaderNodeBsdfPrincipled", (900, 0))
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Coat Weight"].default_value = coat
    b.inputs["Metallic"].default_value = metallic
    if sss:
        b.inputs["Subsurface Weight"].default_value = sss
        b.inputs["Subsurface Radius"].default_value = (0.05, 0.02, 0.015)
        b.inputs["Subsurface Scale"].default_value = 0.05
    if emission:
        b.inputs["Emission Color"].default_value = (1, 1, 1, 1)
        b.inputs["Emission Strength"].default_value = emission
    L(nt, b.outputs[0], out.inputs[0])
    return m

M_SCLERA = simple_mat("Eye_White", (0.82, 0.80, 0.76), rough=0.35, coat=0.7, sss=0.15)
M_SCLERA.node_tree.nodes["Principled BSDF"].inputs["Coat Roughness"].default_value = 0.04
M_CATCH = simple_mat("Catchlight", (1, 1, 1), emission=6.0)
M_CAVITY = simple_mat("Mouth_Cavity", (0.035, 0.006, 0.006), rough=0.9)
M_TONGUE = simple_mat("Tongue", (0.42, 0.05, 0.06), rough=0.35, coat=0.3, sss=0.3)
M_PAPER = simple_mat("Label_Paper", (0.78, 0.76, 0.70), rough=0.55)
M_LABEL_INK = simple_mat("Label_Ink", (0.02, 0.02, 0.02), rough=0.45)

def iris_material():
    m, nt, out = new_mat("Iris")
    tc = N(nt, "ShaderNodeTexCoord", (-900, 0))
    sep = N(nt, "ShaderNodeSeparateXYZ", (-700, 0)); L(nt, tc.outputs["Object"], sep.inputs[0])
    cmb = N(nt, "ShaderNodeCombineXYZ", (-500, 0))
    L(nt, sep.outputs["X"], cmb.inputs["X"]); L(nt, sep.outputs["Z"], cmb.inputs["Y"])
    ln = N(nt, "ShaderNodeVectorMath", (-300, 0), operation="LENGTH"); L(nt, cmb.outputs[0], ln.inputs[0])
    div = N(nt, "ShaderNodeMath", (-100, 0), operation="DIVIDE"); div.inputs[1].default_value = 1.0
    L(nt, ln.outputs["Value"], div.inputs[0])
    m["_div"] = 1
    r = ramp(nt, (100, 0), [(0.0, (0.002, 0.002, 0.002, 1)), (0.60, (0.003, 0.003, 0.003, 1)),
                            (0.66, (0.06, 0.028, 0.01, 1)), (0.86, (0.12, 0.055, 0.018, 1)),
                            (0.94, (0.008, 0.005, 0.004, 1)), (1.0, (0.004, 0.003, 0.003, 1))])
    L(nt, div.outputs[0], r.inputs["Fac"])
    b = N(nt, "ShaderNodeBsdfPrincipled", (500, 0))
    b.inputs["Roughness"].default_value = 0.6
    b.inputs["Specular IOR Level"].default_value = 0.25
    b.inputs["Coat Weight"].default_value = 0.25
    b.inputs["Coat Roughness"].default_value = 0.06
    L(nt, r.outputs["Color"], b.inputs["Base Color"]); L(nt, b.outputs[0], out.inputs[0])
    return m, div

M_IRIS, IRIS_DIV = iris_material()

def ink_material(name, color, wear=0.35):
    m, nt, out = new_mat(name)
    b = N(nt, "ShaderNodeBsdfPrincipled", (600, 100))
    b.inputs["Base Color"].default_value = (*color, 1); b.inputs["Roughness"].default_value = 0.7
    tr = N(nt, "ShaderNodeBsdfTransparent", (600, -100))
    no = N(nt, "ShaderNodeTexNoise", (0, 0), **{"Scale": 60.0, "Detail": 10.0, "Roughness": 0.75})
    r = ramp(nt, (250, 0), [(wear, (0, 0, 0, 1)), (wear + 0.12, (1, 1, 1, 1))])
    L(nt, no.outputs["Fac"], r.inputs["Fac"])
    mul = N(nt, "ShaderNodeMath", (450, 0), operation="MULTIPLY"); mul.inputs[1].default_value = 0.88
    L(nt, r.outputs["Color"], mul.inputs[0])
    mix = N(nt, "ShaderNodeMixShader", (900, 0))
    L(nt, mul.outputs[0], mix.inputs[0]); L(nt, tr.outputs[0], mix.inputs[1]); L(nt, b.outputs[0], mix.inputs[2])
    L(nt, mix.outputs[0], out.inputs[0])
    return m

M_INK = ink_material("Print_Ink", (0.03, 0.022, 0.016))
M_RED = ink_material("Stamp_Red", (0.35, 0.025, 0.02), wear=0.42)

# ---------------------------------------------------------------- shared panel displacement
tex = bpy.data.textures.new("PanelWarp", "CLOUDS")
tex.noise_scale = 0.35
tex.noise_depth = 2

def add_warp(obj, strength, direction="NORMAL"):
    md = obj.modifiers.new("Warp", "DISPLACE")
    md.texture = tex; md.texture_coords = "OBJECT"; md.texture_coords_object = root
    md.strength = strength; md.mid_level = 0.5; md.direction = direction
    return md

def add_bevel(obj, width=0.0022, segs=2):
    md = obj.modifiers.new("Bevel", "BEVEL")
    md.width = width; md.segments = segs; md.limit_method = "ANGLE"
    md.angle_limit = math.radians(35)
    return md

# ---------------------------------------------------------------- body shell
bm = bmesh.new()
bmesh.ops.create_cube(bm, size=1.0)
bmesh.ops.scale(bm, vec=(W, D, H), verts=bm.verts)
bmesh.ops.translate(bm, vec=(0, 0, H / 2), verts=bm.verts)
top = [f for f in bm.faces if f.normal.z > 0.9]
bmesh.ops.delete(bm, geom=top, context="FACES")
bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=26, use_grid_fill=True)
body = mesh_obj("Box_Body", bm)
body.parent = root
body.data.materials.append(M_CARD); body.data.materials.append(M_RIM)
add_warp(body, 0.006)
sol = body.modifiers.new("Thickness", "SOLIDIFY")
sol.thickness = T; sol.offset = -1; sol.use_even_offset = True; sol.material_offset_rim = 1

# mouth outline (smile crescent), in XZ
MW, MH, MZ, MC = 0.40, 0.155, 0.355, 0.028
def mouth_outline(sx=1.0, sz=1.0, cz=None, n=64):
    pts = []
    us = [-1 + 2 * i / (n - 1) for i in range(n)]
    for u in us:                           # top edge, left->right
        pts.append((u * MW / 2, MZ + MC * u * u))
    for u in reversed(us[1:-1]):           # bottom edge, right->left
        pts.append((u * MW / 2, MZ + MC * u * u - MH * (1 - u * u) ** 0.62))
    if cz is None: cz = MZ - MH * 0.45
    return [(x * sx, cz + (z - cz) * sz) for x, z in pts]

cutter = prism("Mouth_Cutter", mouth_outline(), FRONT - 0.06, FRONT + T + 0.004)
cutter.data.materials.append(M_RIM)
cutter.hide_render = True; cutter.display_type = "WIRE"; cutter.hide_viewport = True
cutter.parent = root
bo = body.modifiers.new("MouthCut", "BOOLEAN")
bo.object = cutter; bo.operation = "DIFFERENCE"; bo.solver = "EXACT"; bo.material_mode = "TRANSFER"

# hand-hole on the left side wall
hh = []
for i in range(40):
    a = math.pi * 2 * i / 40
    hh.append((0.075 * math.cos(a) + (0.04 if math.cos(a) > 0 else -0.04), 0.0))
hand_pts = []
for i in range(48):
    a = 2 * math.pi * i / 48
    cx = 0.045 if math.cos(a) >= 0 else -0.045
    hand_pts.append((cx + 0.028 * math.cos(a), 0.028 * math.sin(a)))
bm = bmesh.new()
a_ = [bm.verts.new((-W / 2 - 0.05, y, z + 0.70)) for y, z in hand_pts]
b_ = [bm.verts.new((-W / 2 + T + 0.004, y, z + 0.70)) for y, z in hand_pts]
bm.faces.new(a_); bm.faces.new(list(reversed(b_)))
for i in range(len(a_)):
    j = (i + 1) % len(a_); bm.faces.new((a_[i], a_[j], b_[j], b_[i]))
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
hcut = mesh_obj("HandHole_Cutter", bm); hcut.data.materials.append(M_RIM)
hcut.hide_render = True; hcut.hide_viewport = True; hcut.parent = root
bo2 = body.modifiers.new("HandHole", "BOOLEAN")
bo2.object = hcut; bo2.operation = "DIFFERENCE"; bo2.solver = "EXACT"; bo2.material_mode = "TRANSFER"
add_bevel(body)

# ---------------------------------------------------------------- jaw flap
G = 0.0028
cz = MZ - MH * 0.45
jaw_outline = mouth_outline(sx=1 - 2 * G / MW, sz=1 - 2 * G / MH, cz=cz)
hinge_z = min(z for _, z in jaw_outline)
bm = bmesh.new()
a_ = [bm.verts.new((x, FRONT, z)) for x, z in jaw_outline]
b_ = [bm.verts.new((x, FRONT + T, z)) for x, z in jaw_outline]
fa = bm.faces.new(a_); fb = bm.faces.new(list(reversed(b_)))
for i in range(len(a_)):
    j = (i + 1) % len(a_); bm.faces.new((a_[i], a_[j], b_[j], b_[i]))
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
# triangulate caps so they can take the warp displacement smoothly
bmesh.ops.triangulate(bm, faces=[fa, fb])
bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if all(abs(v.co.y - FRONT) < 1e-5 for v in e.verts)
                                     or all(abs(v.co.y - FRONT - T) < 1e-5 for v in e.verts)], cuts=2)
for f in bm.faces:
    f.material_index = 0 if abs(f.normal.y) > 0.9 else 1
hinge = Vector((0, FRONT + T / 2, hinge_z))
bmesh.ops.translate(bm, vec=-hinge, verts=bm.verts)
jaw = mesh_obj("Jaw", bm)
jaw.data.materials.append(M_CARD); jaw.data.materials.append(M_RIM)
jaw.parent = root; jaw.location = hinge
# same warp field as the body front wall (body displaces along -Y normal there)
add_warp(jaw, -0.006, direction="Y")
add_bevel(jaw, 0.0018, 2)

# mouth cavity (open-front box behind the hole) + tongue
cw, ch, cdp = MW / 2 + 0.03, MH + 0.07, 0.16
bm = bmesh.new()
bmesh.ops.create_cube(bm, size=1.0)
bmesh.ops.scale(bm, vec=(cw * 2, cdp, ch), verts=bm.verts)
bmesh.ops.translate(bm, vec=(0, FRONT + T + cdp / 2 + 0.001, MZ - MH / 2 + 0.01), verts=bm.verts)
bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.y < -0.9], context="FACES")
bmesh.ops.reverse_faces(bm, faces=bm.faces)
cav = mesh_obj("Mouth_Cavity", bm); cav.parent = root; cav.data.materials.append(M_CAVITY)

bm = bmesh.new()
bmesh.ops.create_uvsphere(bm, u_segments=48, v_segments=24, radius=1.0)
bmesh.ops.scale(bm, vec=(0.12, 0.085, 0.035), verts=bm.verts)
tongue = mesh_obj("Tongue", bm); smooth(tongue); tongue.parent = root
tongue.location = (0, FRONT + T + 0.075, MZ - MH + 0.012)
tongue.data.materials.append(M_TONGUE)
sub = tongue.modifiers.new("Sub", "SUBSURF"); sub.levels = 1; sub.render_levels = 2

# ---------------------------------------------------------------- eyes
ER = 0.082
EYE_Z = 0.635
EYE_X = 0.150
EYE_Y = FRONT + 0.034
CAP = math.radians(40)
IRIS_DIV.inputs[1].default_value = ER * 1.004 * math.sin(CAP)
eyes = []
gaze = empty("Gaze_Target", (0, -6, 0.9), size=0.2)
for side, sx in (("L", -1), ("R", 1)):
    er = empty(f"Eye_{side}", (sx * EYE_X, EYE_Y, EYE_Z), root, 0.08)
    er.scale = (1, 1, 1.2)
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=64, v_segments=32, radius=ER)
    sc = mesh_obj(f"Sclera_{side}", bm); smooth(sc); sc.parent = er; sc.data.materials.append(M_SCLERA)
    look = empty(f"Look_{side}", (0, 0, 0), er, 0.05)
    c = look.constraints.new("DAMPED_TRACK"); c.target = gaze; c.track_axis = "TRACK_NEGATIVE_Y"; c.influence = 0.7
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=96, v_segments=64, radius=ER * 1.004)
    bmesh.ops.rotate(bm, verts=bm.verts, matrix=Matrix.Rotation(math.radians(90), 3, "X"))
    axis = Vector((0, -1, 0))
    kill = [v for v in bm.verts if v.co.normalized().angle(axis) > CAP]
    bmesh.ops.delete(bm, geom=kill, context="VERTS")
    cap = mesh_obj(f"Iris_{side}", bm); smooth(cap); cap.parent = look; cap.data.materials.append(M_IRIS)
    for k, (dx, dz, rr) in enumerate(((-0.42, 0.50, 0.0125), (0.30, -0.22, 0.006))):
        d = Vector((dx, -1, dz)).normalized()
        bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=8, radius=rr)
        bmesh.ops.scale(bm, vec=(1, 0.3, 1), verts=bm.verts)
        cl = mesh_obj(f"Catch_{side}{k}", bm); smooth(cl); cl.parent = er
        cl.location = d * ER * 1.012
        cl.rotation_mode = "QUATERNION"
        cl.rotation_quaternion = Vector((0, -1, 0)).rotation_difference(d)
        cl.data.materials.append(M_CATCH)
        cl.visible_shadow = False; cl.visible_diffuse = False; cl.visible_glossy = False
    eyes.append(er)

# eyebrows (cardboard strips)
brows = []
for side, sx in (("L", -1), ("R", 1)):
    outline = []
    us = [-1 + 2 * i / 31 for i in range(32)]
    th = lambda u: 0.0125 * (1 - 0.45 * u ** 2)
    zc = lambda u: 0.016 * (1 - u * u)
    outline += [(u * 0.064, zc(u) + th(u)) for u in us]
    outline += [(u * 0.064, zc(u) - th(u)) for u in reversed(us)]
    bm = bmesh.new()
    a_ = [bm.verts.new((x, -T / 2, z)) for x, z in outline]
    b_ = [bm.verts.new((x, T / 2, z)) for x, z in outline]
    fa = bm.faces.new(a_); fb = bm.faces.new(list(reversed(b_)))
    for i in range(len(a_)):
        j = (i + 1) % len(a_); bm.faces.new((a_[i], a_[j], b_[j], b_[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.triangulate(bm, faces=[fa, fb])
    for f in bm.faces: f.material_index = 0 if abs(f.normal.y) > 0.9 else 1
    br = mesh_obj(f"Brow_{side}", bm)
    br.data.materials.append(M_CARD); br.data.materials.append(M_RIM)
    br.parent = root
    br.location = (sx * (EYE_X + 0.006), FRONT - T / 2 - 0.001, EYE_Z + ER * 1.2 + 0.048)
    br.rotation_euler = (0, sx * 0.12, 0)
    add_bevel(br, 0.003, 2)
    brows.append(br)

# ---------------------------------------------------------------- top flaps
def flap(name, length, height, loc, yaw, tilt):
    bm = bmesh.new()
    vs = [bm.verts.new(p) for p in ((-length / 2, 0, 0), (length / 2, 0, 0), (length / 2, 0, height), (-length / 2, 0, height))]
    bm.faces.new(vs)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bm.faces[0].normal.y > 0: bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=14, use_grid_fill=True)
    ob = mesh_obj(name, bm); ob.parent = root
    ob.data.materials.append(M_CARD); ob.data.materials.append(M_RIM)
    ob.location = loc; ob.rotation_euler = (tilt, 0, yaw)
    md = ob.modifiers.new("Warp", "DISPLACE"); md.texture = tex; md.strength = 0.008
    md.texture_coords = "LOCAL"; md.direction = "NORMAL"
    s = ob.modifiers.new("Thickness", "SOLIDIFY"); s.thickness = T; s.offset = -1
    s.use_even_offset = True; s.material_offset_rim = 1
    bd = ob.modifiers.new("Curl", "SIMPLE_DEFORM"); bd.deform_method = "BEND"; bd.deform_axis = "X"
    bd.angle = math.radians(random.uniform(-6, 6))
    add_bevel(ob, 0.0018, 2)
    return ob

FH = D / 2 - 0.006
flaps = {
    "front": flap("Flap_Front", W - 0.004, FH, (0, FRONT, H), 0.0, 0.30),
    "back": flap("Flap_Back", W - 0.004, FH, (0, D / 2, H), math.pi, 0.52),
    "left": flap("Flap_Left", D - 2 * T - 0.006, FH, (-W / 2, 0, H), -math.pi / 2, 0.80),
    "right": flap("Flap_Right", D - 2 * T - 0.006, FH, (W / 2, 0, H), math.pi / 2, 0.66),
}
flap_base = {k: v.rotation_euler.x for k, v in flaps.items()}

# ---------------------------------------------------------------- printed graphics
def flat_text(name, body_txt, size, mat, extrude=0.0):
    cu = bpy.data.curves.new(name, "FONT"); cu.body = body_txt; cu.size = size
    cu.align_x = "CENTER"; cu.align_y = "CENTER"; cu.extrude = extrude
    try:
        cu.font = bpy.data.fonts.load("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf")
    except Exception:
        pass
    ob = link(bpy.data.objects.new(name, cu)); ob.data.materials.append(mat)
    return ob

def on_left_face(ob, y, z, roll=0.0, off=0.0009):
    ob.parent = root
    ob.location = (-W / 2 - off - 0.003, y, z)
    ob.rotation_euler = (math.radians(90), roll, math.radians(-90))

def on_front_face(ob, x, z, roll=0.0, off=0.0009):
    ob.parent = root
    ob.location = (x, FRONT - off - 0.003, z)
    ob.rotation_euler = (math.radians(90), roll, 0)

t1 = flat_text("Print_ThisSideUp", "THIS SIDE UP", 0.062, M_INK); on_left_face(t1, -0.02, 0.555)
# arrows
def arrow_mesh(name):
    pts = [(-0.012, 0), (0.012, 0), (0.012, 0.05), (0.032, 0.05), (0, 0.088), (-0.032, 0.05), (-0.012, 0.05)]
    bm = bmesh.new(); vs = [bm.verts.new((x, z, 0)) for x, z in pts]; bm.faces.new(vs)
    return mesh_obj(name, bm)
for i, yy in enumerate((-0.07, 0.03)):
    a = arrow_mesh(f"Print_Arrow{i}"); a.data.materials.append(M_INK)
    a.parent = root; a.location = (-W / 2 - 0.0039, yy, 0.81 - 0.20 + 0.0)
    a.rotation_euler = (math.radians(90), 0, math.radians(-90))
    a.location.z = 0.60 - 0.0
    a.location.y = yy
# move arrows below the hand hole; text below arrows
for i, yy in enumerate((-0.06, 0.06)):
    a = bpy.data.objects[f"Print_Arrow{i}"]; a.location = (-W / 2 - 0.0039, yy, 0.575)
t1.location.z = 0.525
# recycle-ish mark + stamp on front lower right
st = flat_text("Stamp_Fragile", "FRAGILE", 0.050, M_RED)
on_front_face(st, 0.235, 0.105, roll=math.radians(7))
# shipping label on left side, lower back
bm = bmesh.new()
lw, lh = 0.20, 0.13
vs = [bm.verts.new(p) for p in ((-lw / 2, -lh / 2, 0), (lw / 2, -lh / 2, 0), (lw / 2, lh / 2, 0), (-lw / 2, lh / 2, 0))]
bm.faces.new(vs)
label = mesh_obj("Label", bm); label.data.materials.append(M_PAPER)
label.parent = root
label.location = (-W / 2 - 0.0016 - 0.003, 0.13, 0.23)
label.rotation_euler = (math.radians(90), math.radians(-3), math.radians(-90))
def label_child(ob, x, y):
    ob.parent = label; ob.location = (x, y, 0.0006)
lt = flat_text("Label_To", "SHIP TO:", 0.014, M_LABEL_INK); label_child(lt, -0.058, 0.045)
lt.data.align_x = "LEFT"; lt.location.x = -0.09
ln = flat_text("Label_Name", "BOXLEY", 0.030, M_LABEL_INK); label_child(ln, -0.09, 0.017)
ln.data.align_x = "LEFT"
for i in range(2):
    bm = bmesh.new(); w_ = 0.12 - 0.035 * i
    vs = [bm.verts.new(p) for p in ((0, 0, 0), (w_, 0, 0), (w_, 0.006, 0), (0, 0.006, 0))]; bm.faces.new(vs)
    o = mesh_obj(f"Label_Line{i}", bm); o.data.materials.append(M_LABEL_INK); label_child(o, -0.09, -0.008 - 0.013 * i)
x = -0.09
bm = bmesh.new()
while x < 0.085:
    bw = random.choice((0.0012, 0.0012, 0.0024, 0.0036))
    vs = [bm.verts.new(p) for p in ((x, 0, 0), (x + bw, 0, 0), (x + bw, 0.028, 0), (x, 0.028, 0))]; bm.faces.new(vs)
    x += bw + random.choice((0.0012, 0.0024))
bc = mesh_obj("Label_Barcode", bm); bc.data.materials.append(M_LABEL_INK); label_child(bc, 0, -0.06)

# ---------------------------------------------------------------- studio backdrop
bm = bmesh.new()
prof = [(-15.0, 0.0)] + [(y, 0.0) for y in (-3.0, 0.0, 1.5)]
R = 2.2
for i in range(1, 25):
    a = (math.pi / 2) * i / 24
    prof.append((1.5 + R * math.sin(a), R - R * math.cos(a)))
prof += [(1.5 + R, 7.0)]
left = [bm.verts.new((-25, y, z)) for y, z in prof]
right = [bm.verts.new((25, y, z)) for y, z in prof]
for i in range(len(prof) - 1):
    bm.faces.new((left[i], right[i], right[i + 1], left[i + 1]))
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
if bm.faces[0].normal.z < 0: bmesh.ops.reverse_faces(bm, faces=bm.faces)
bd = mesh_obj("Backdrop", bm); smooth(bd)
m, nt, out = new_mat("Backdrop")
b = N(nt, "ShaderNodeBsdfPrincipled", (900, 0)); b.inputs["Roughness"].default_value = 0.92
no = N(nt, "ShaderNodeTexNoise", (0, 0), **{"Scale": 1.2, "Detail": 3.0})
r = ramp(nt, (300, 0), [(0.3, (0.055, 0.15, 0.19, 1)), (0.7, (0.07, 0.18, 0.22, 1))])
L(nt, no.outputs["Fac"], r.inputs["Fac"]); L(nt, r.outputs["Color"], b.inputs["Base Color"])
L(nt, b.outputs[0], out.inputs[0])
bd.data.materials.append(m)

# ---------------------------------------------------------------- world, lights, camera
world = bpy.data.worlds.new("World"); scene.world = world; world.use_nodes = True
bg = world.node_tree.nodes["Background"]
bg.inputs["Color"].default_value = (0.20, 0.27, 0.33, 1); bg.inputs["Strength"].default_value = 0.12

aim = empty("Aim", (0, 0, 0.48), size=0.1)
def area(name, loc, power, size, color, target=aim, shape="RECTANGLE", sy=None):
    ld = bpy.data.lights.new(name, "AREA"); ld.energy = power; ld.color = color
    ld.shape = shape; ld.size = size; ld.size_y = sy or size
    ob = link(bpy.data.objects.new(name, ld)); ob.location = loc
    c = ob.constraints.new("TRACK_TO"); c.target = target; c.track_axis = "TRACK_NEGATIVE_Z"; c.up_axis = "UP_Y"
    return ob
area("Key", (-2.6, -2.0, 2.8), 750, 1.8, (1.0, 0.92, 0.82))
area("Fill", (2.6, -2.8, 1.1), 110, 3.0, (0.82, 0.90, 1.0))
area("Rim", (1.6, 2.0, 2.3), 650, 1.0, (1.0, 0.95, 0.88), sy=2.0)
area("RimL", (-1.9, 1.8, 1.6), 300, 0.8, (0.95, 0.95, 1.0), sy=1.6)
bga = empty("BG_Aim", (0.4, 3.6, 1.0))
sd = bpy.data.lights.new("Backlight", "SPOT"); sd.energy = 900; sd.color = (1.0, 0.9, 0.75)
sd.spot_size = math.radians(70); sd.spot_blend = 1.0; sd.shadow_soft_size = 0.5
sp = link(bpy.data.objects.new("Backlight", sd)); sp.location = (0.2, 0.7, 2.4)
c = sp.constraints.new("TRACK_TO"); c.target = bga; c.track_axis = "TRACK_NEGATIVE_Z"; c.up_axis = "UP_Y"

cam_d = bpy.data.cameras.new("Cam"); cam_d.lens = 52
cam = link(bpy.data.objects.new("Camera", cam_d)); scene.camera = cam
look_at = empty("Cam_Target", (0, 0, 0.50), size=0.1)
c = cam.constraints.new("TRACK_TO"); c.target = look_at; c.track_axis = "TRACK_NEGATIVE_Z"; c.up_axis = "UP_Y"
focus = empty("Focus", (0, FRONT - 0.03, EYE_Z - 0.06), root, 0.05)
cam_d.dof.use_dof = True; cam_d.dof.focus_object = focus; cam_d.dof.aperture_fstop = 3.2
CAM_ANG = math.radians(30)
def cam_pos(dist, h):
    return Vector((-math.sin(CAM_ANG) * dist, -math.cos(CAM_ANG) * dist, h))

# ---------------------------------------------------------------- animation helpers
def key(ob, path, frame, value, index=-1):
    if index >= 0:
        getattr(ob, path)[index] = value
    else:
        setattr(ob, path, value)
    ob.keyframe_insert(path, index=index, frame=frame)

def keys(ob, path, index, pairs):
    for f, v in pairs: key(ob, path, f, v, index)

# camera slow push-in
key(cam, "location", 1, cam_pos(4.55, 0.98))
key(cam, "location", 132, cam_pos(4.10, 0.94))

# root body motion
keys(root, "rotation_euler", 2, [(1, -0.06), (14, -0.06), (22, -0.15), (40, -0.13), (62, -0.08), (92, -0.12), (132, -0.10)])
keys(root, "location", 2, [(1, 0), (14, 0), (16, 0), (21, 0.10), (25, 0), (42, 0), (45, 0.018), (48, 0),
                            (52, 0.012), (55, 0), (93, 0), (98, 0.06), (102, 0), (132, 0)])
SZ = [(1, 1.0), (8, 1.012), (12, 1.0), (15, 0.92), (18, 1.08), (21, 1.02), (24, 1.04), (26, 0.90), (30, 1.035),
      (34, 0.99), (37, 1.0), (43, 1.0), (45, 1.03), (48, 0.97), (51, 1.0), (52, 1.02), (55, 0.98), (58, 1.0),
      (93, 1.0), (95, 0.93), (98, 1.05), (101, 0.95), (104, 1.02), (107, 1.0), (118, 1.01), (132, 1.0)]
for f, s in SZ:
    key(root, "scale", f, Vector((1 / math.sqrt(s), 1 / math.sqrt(s), s)))
keys(root, "rotation_euler", 1, [(1, 0), (38, 0), (44, 0.07), (58, 0.05), (66, -0.04), (74, -0.03), (92, 0), (132, 0)])
keys(root, "rotation_euler", 0, [(1, 0), (68, 0), (76, 0.075), (84, 0.06), (92, -0.02), (98, 0), (132, 0)])

# eyebrows
for br in brows:
    z0 = br.location.z
    keys(br, "location", 2, [(1, z0), (14, z0), (18, z0 + 0.032), (28, z0 + 0.03), (34, z0), (40, z0),
                             (43, z0 + 0.02), (56, z0 + 0.016), (61, z0), (70, z0), (73, z0 + 0.026),
                             (88, z0 + 0.02), (93, z0), (95, z0 + 0.034), (106, z0 + 0.03), (114, z0), (132, z0)])

# blinks
for er in eyes:
    pairs = [(1, 1.2)]
    for b0 in (6, 62, 114):
        pairs += [(b0 - 1, 1.2), (b0 + 1, 0.08), (b0 + 2, 0.08), (b0 + 5, 1.2)]
    pairs.append((132, 1.2))
    keys(er, "scale", 2, pairs)

# gaze target (world space): looks off to the side, then at camera
cam_eye = cam_pos(4.4, 0.98) * 0.85; cam_eye.z = 0.30
side = Vector((-2.4, -2.2, 0.45))
up = cam_eye + Vector((1.6, 0, 1.2))
for f, p in ((1, side), (9, side), (12, cam_eye), (58, cam_eye), (61, up), (67, up), (70, cam_eye), (132, cam_eye)):
    key(gaze, "location", f, p)

# jaw lip-sync from the audio envelope (1-frame lead)
try:
    env = json.load(open(f"{ROOT}/audio/env.json"))
except OSError:
    env = []
prev = 0.0
for f in range(1, 133):
    e = env[f] if f < len(env) else 0.0
    e = max(e, prev * 0.55)
    prev = e
    ang = min(0.62, 0.60 * e ** 0.8)
    key(jaw, "rotation_euler", f, ang, 0)

# flap secondary motion: damped oscillations after hops/landings + gentle idle sway
impulses = [(16, 0.10), (26, 0.22), (46, 0.06), (53, 0.05), (77, 0.06), (95, 0.16), (101, 0.10)]
phase = {"front": 0.0, "back": 1.3, "left": 2.1, "right": 0.7}
for k, ob in flaps.items():
    for f in range(1, 133):
        a = flap_base[k] + 0.025 * math.sin(f * 0.11 + phase[k])
        for f0, amp in impulses:
            if f >= f0:
                t = f - f0
                a += amp * math.exp(-t / 6.0) * math.sin(2 * math.pi * t / (8.5 + phase[k]))
        key(ob, "rotation_euler", f, a, 0)

# smooth bezier everywhere except per-frame curves
for ob in bpy.data.objects:
    ad = ob.animation_data
    if not ad or not ad.action: continue
    for fc in ad.action.fcurves:
        for kp in fc.keyframe_points:
            kp.interpolation = "BEZIER"; kp.handle_left_type = kp.handle_right_type = "AUTO_CLAMPED"

# ---------------------------------------------------------------- render settings
r = scene.render
r.engine = "CYCLES"
r.resolution_x, r.resolution_y, r.resolution_percentage = 1920, 1080, 100
r.use_motion_blur = True; r.motion_blur_shutter = 0.45
r.film_transparent = False
cy = scene.cycles
cy.device = "GPU"; cy.samples = 160; cy.adaptive_threshold = 0.015; cy.use_denoising = True
cy.denoiser = "OPENIMAGEDENOISE"; cy.max_bounces = 8; cy.diffuse_bounces = 4; cy.glossy_bounces = 4
cy.transmission_bounces = 4; cy.transparent_max_bounces = 8
cy.sample_clamp_indirect = 8.0
cy.use_light_tree = True
r.use_persistent_data = True
vs = scene.view_settings
vs.view_transform = "AgX"
for look in ("AgX - Medium High Contrast", "Medium High Contrast"):
    try: vs.look = look; break
    except Exception: pass
vs.exposure = -0.35

prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "CUDA"; prefs.get_devices()
for d in prefs.devices: d.use = (d.type == "CUDA")

# compositor vignette
scene.use_nodes = True
ct = scene.node_tree; ct.nodes.clear()
rl = ct.nodes.new("CompositorNodeRLayers")
mask = ct.nodes.new("CompositorNodeEllipseMask"); mask.width = 0.95; mask.height = 0.95
blur = ct.nodes.new("CompositorNodeBlur"); blur.size_x = blur.size_y = 300; blur.filter_type = "GAUSS"
mix = ct.nodes.new("CompositorNodeMixRGB"); mix.blend_type = "MULTIPLY"; mix.inputs[0].default_value = 0.35
comp = ct.nodes.new("CompositorNodeComposite")
ct.links.new(mask.outputs[0], blur.inputs[0])
ct.links.new(rl.outputs["Image"], mix.inputs[1]); ct.links.new(blur.outputs[0], mix.inputs[2])
ct.links.new(mix.outputs[0], comp.inputs[0])

r.image_settings.file_format = "PNG"; r.image_settings.color_depth = "8"
r.filepath = f"{ROOT}/renders/frames/f_"
scene.frame_set(1)
bpy.ops.wm.save_as_mainfile(filepath=OUT)
print("SAVED", OUT)
