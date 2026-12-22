"""Stage 2 (runs inside Blender): Catmull-Clark subdivide the posed quad cage.

blender -b --factory-startup -P subdiv_blender.py -- cage.npz out.npz LEVELS

Carries the per-vertex thumb weight through the subdivision (vertex group) and
exports triangulated positions, smooth normals and weights to out.npz.
"""
import sys

import bpy
import bmesh
import numpy as np

argv = sys.argv[sys.argv.index("--") + 1:]
src, dst = argv[0], argv[1]
levels = int(argv[2]) if len(argv) > 2 else 2

d = np.load(src)
V = d["verts"].astype(float)
Q = d["quads"].astype(int)
tw = d["thumb_w"].astype(float)
extra = {k: d[k].astype(float) for k in d.files if k.startswith("vw_")}

bpy.ops.wm.read_factory_settings(use_empty=True)
me = bpy.data.meshes.new("hand")
me.from_pydata(V.tolist(), [], Q.tolist())
me.update()
ob = bpy.data.objects.new("hand", me)
bpy.context.scene.collection.objects.link(ob)
bpy.context.view_layer.objects.active = ob
ob.select_set(True)

groups = {"thumb": tw}
groups.update(extra)
for name, w in groups.items():
    vg = ob.vertex_groups.new(name=name)
    for i, wi in enumerate(w):
        vg.add([i], float(wi), "REPLACE")

mod = ob.modifiers.new("sub", "SUBSURF")
mod.levels = levels
mod.render_levels = levels
mod.quality = 4
mod.boundary_smooth = "PRESERVE_CORNERS"
bpy.ops.object.modifier_apply(modifier="sub")

bpy.ops.object.shade_smooth()
mesh = ob.data
mesh.calc_loop_triangles()
nv = len(mesh.vertices)
co = np.zeros(nv * 3)
mesh.vertices.foreach_get("co", co)
co = co.reshape(-1, 3)
tri = np.zeros(len(mesh.loop_triangles) * 3, int)
mesh.loop_triangles.foreach_get("vertices", tri)
tri = tri.reshape(-1, 3)
quads = np.array([list(p.vertices) for p in mesh.polygons if len(p.vertices) == 4])
out = {"verts": co, "tris": tri, "quads": quads}
for name in groups:
    vg = ob.vertex_groups[name]
    w = np.zeros(nv)
    for v in mesh.vertices:
        for g in v.groups:
            if g.group == vg.index:
                w[v.index] = g.weight
    out[name] = w
np.savez(dst, **out)
print("subdivided", nv, "verts", len(tri), "tris")
