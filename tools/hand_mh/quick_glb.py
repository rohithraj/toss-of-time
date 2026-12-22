import sys, numpy as np, trimesh
d=np.load(sys.argv[1]); key=sys.argv[3] if len(sys.argv)>3 else 'verts'
if 'tris' in d.files:
    m=trimesh.Trimesh(d[key],d['tris'],process=False)
else:
    q=d['quads']; tri=np.concatenate([q[:,[0,1,2]],q[:,[0,2,3]]])
    m=trimesh.Trimesh(d[key],tri,process=False).subdivide_loop(2)
sc=trimesh.Scene(); sc.add_geometry(m,node_name='hand')
open(sys.argv[2],'wb').write(trimesh.exchange.gltf.export_glb(sc,include_normals=True))
