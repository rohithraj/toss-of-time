"""Stage 2 (runs inside Blender): skin, pose, relax and subdivide the hand.

blender -b --factory-startup -P blender_pose.py -- cage.npz out.npz [opts as KEY=VAL]
    weights=auto|mh   bone-heat weights (default) or MakeHuman weights
    csmooth=N         corrective-smooth iterations after posing (0 = off)
    subdiv=L          Catmull-Clark levels

Writes out.npz with triangulated positions (hand frame), quads, thumb weight.
"""
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1:]
src, dst = argv[0], argv[1]
opt = dict(a.split("=", 1) for a in argv[2:])
WEIGHTS = opt.get("weights", "auto")
CSMOOTH = int(opt.get("csmooth", "8"))
SUBDIV = int(opt.get("subdiv", "2"))
SAVE_BLEND = opt.get("blend")

d = np.load(src)
P = d["rest"].astype(float)
Q = d["quads"].astype(int)
names = [str(s) for s in d["bone_names"]]
parents = [str(s) for s in d["bone_parents"]]
heads, tails = d["rest_heads"], d["rest_tails"]
PR, Pt = d["pose_R"], d["pose_t"]
Wmh = d["mh_weights"]

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

me = bpy.data.meshes.new("hand")
me.from_pydata(P.tolist(), [], Q.tolist())
me.update()
ob = bpy.data.objects.new("hand", me)
scene.collection.objects.link(ob)

arm_data = bpy.data.armatures.new("rig")
arm = bpy.data.objects.new("rig", arm_data)
scene.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode="EDIT")
eb = {}
for n, h, t in zip(names, heads, tails):
    b = arm_data.edit_bones.new(n)
    b.head = Vector(h)
    b.tail = Vector(t)
    eb[n] = b
for n, p in zip(names, parents):
    if p:
        eb[n].parent = eb[p]
        eb[n].use_connect = False
bpy.ops.object.mode_set(mode="OBJECT")

# ---- weights
if WEIGHTS == "auto":
    for o in bpy.context.selected_objects:
        o.select_set(False)
    ob.select_set(True)
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")
    # the cut forearm end belongs to the forearm only (bone heat leaks there)
else:
    ob.parent = arm
    for j, n in enumerate(names):
        vg = ob.vertex_groups.new(name=n)
        for i in np.nonzero(Wmh[:, j] > 1e-4)[0]:
            vg.add([int(i)], float(Wmh[i, j]), "REPLACE")
    m = ob.modifiers.new("arm", "ARMATURE")
    m.object = arm
arm_mod = [m for m in ob.modifiers if m.type == "ARMATURE"][0]
arm_mod.use_deform_preserve_volume = True

# ---- pose: set armature-space matrices root -> leaf
order = []
seen = set()


def visit(n):
    if n in seen:
        return
    p = parents[names.index(n)]
    if p:
        visit(p)
    seen.add(n)
    order.append(n)


for n in names:
    visit(n)
for n in order:
    j = names.index(n)
    pb = arm.pose.bones[n]
    rest = arm.data.bones[n].matrix_local
    G = Matrix.Identity(4)
    for r in range(3):
        for c in range(3):
            G[r][c] = PR[j][r][c]
        G[r][3] = Pt[j][r]
    pb.matrix = G @ rest
    bpy.context.view_layer.update()

# ---- corrective smooth relative to the rest shape, then subdivide
if CSMOOTH > 0:
    cs = ob.modifiers.new("cs", "CORRECTIVE_SMOOTH")
    cs.iterations = CSMOOTH
    cs.smooth_type = "LENGTH_WEIGHTED"
    cs.rest_source = "ORCO"
    cs.use_pin_boundary = True
    cs.factor = 0.5
if SUBDIV > 0:
    sub = ob.modifiers.new("sub", "SUBSURF")
    sub.levels = SUBDIV
    sub.render_levels = SUBDIV
    sub.quality = 4

if SAVE_BLEND:
    bpy.ops.wm.save_as_mainfile(filepath=SAVE_BLEND)

dg = bpy.context.evaluated_depsgraph_get()
ev = ob.evaluated_get(dg)
mesh = ev.to_mesh()
mesh.calc_loop_triangles()
nv = len(mesh.vertices)
co = np.zeros(nv * 3)
mesh.vertices.foreach_get("co", co)
co = co.reshape(-1, 3)
tri = np.zeros(len(mesh.loop_triangles) * 3, int)
mesh.loop_triangles.foreach_get("vertices", tri)
tri = tri.reshape(-1, 3)
quads = np.array([list(p.vertices) for p in mesh.polygons if len(p.vertices) == 4])
gidx = {g.index: g.name for g in ob.vertex_groups}
acc = {k: np.zeros(nv) for k in ("finger1-1.R", "finger1-2.R", "finger1-3.R")}
tot = np.zeros(nv)
for v in mesh.vertices:
    for g in v.groups:
        n = gidx.get(g.group)
        if n is None:
            continue
        tot[v.index] += g.weight
        if n in acc:
            acc[n][v.index] += g.weight
norm_w = {k: np.where(tot > 1e-6, a / np.maximum(tot, 1e-6), 0.0) for k, a in acc.items()}
thumb = sum(norm_w.values())
np.savez(dst, verts=co, tris=tri, quads=quads, thumb_w=thumb,
         w_f11=norm_w["finger1-1.R"], w_f12=norm_w["finger1-2.R"], w_f13=norm_w["finger1-3.R"])
print("posed+subdivided", nv, "verts", len(tri), "tris")
