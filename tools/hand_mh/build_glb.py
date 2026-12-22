#!/usr/bin/env python3
"""Stage 3: place the posed, subdivided hand in the app's scene frame and write
public/models/hand.glb + hand.json.

The GLB contains a single skinned mesh 'hand' bound to two joints:
    'handRig' (identity, at the coin-rest origin)  and
    'thumb'   (child of handRig, translation = thumb pivot, identity rotation),
so rotating the 'thumb' node bends the thumb smoothly out of the palm with no
seam, plus the empty 'coinRest'.

python3 build_glb.py posed.npz cage.npz [--psi DEG] [--width W] [--out DIR]
"""
import argparse
import json
import os
import struct

import numpy as np
import trimesh

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))

ap = argparse.ArgumentParser()
ap.add_argument("posed")
ap.add_argument("cage")
ap.add_argument("--psi", type=float, default=30.0, help="yaw of the fist about the coin normal (deg)")
ap.add_argument("--width", type=float, default=1.5, help="knuckle width in coin diameters")
ap.add_argument("--coin-tilt", type=float, default=-60.0, help="coinRest rotation about X (deg)")
ap.add_argument("--offset", type=str, default="0,0", help="coin centre offset in the coin plane (coin units: along e1,e2)")
ap.add_argument("--nail", type=str, default="0,0.1,1", help="initial guess of the coin normal in the hand frame")
ap.add_argument("--flick", type=float, default=0.6)
ap.add_argument("--out", default=os.path.join(ROOT, "public", "models"))
ap.add_argument("--name", default="hand")
a = ap.parse_args()

d = np.load(a.posed)
cg = np.load(a.cage)
V = d["verts"].astype(np.float64)
F = d["tris"].astype(np.int64)
names = [str(s) for s in cg["bone_names"]]
PR, Pt = cg["pose_R"], cg["pose_t"]
RH, RT = cg["rest_heads"], cg["rest_tails"]


def posed_joint(b, which="head"):
    j = names.index(b)
    p = RH[j] if which == "head" else RT[j]
    return PR[j] @ p + Pt[j]


def norm(v):
    return v / np.linalg.norm(v)


def seg_dist(P, a_, b_):
    ab = b_ - a_
    t = np.clip((P - a_) @ ab / (ab @ ab), 0, 1)
    return np.linalg.norm(P - (a_ + t[:, None] * ab), axis=1)


# ---------------------------------------------------------------- contact plane (hand frame)
idx_mid = (posed_joint("finger2-2.R"), posed_joint("finger2-2.R", "tail"))
idx_prox = (posed_joint("finger2-1.R"), posed_joint("finger2-1.R", "tail"))
th_dist = (posed_joint("finger1-3.R"), posed_joint("finger1-3.R", "tail"))
in_index = (seg_dist(V, *idx_mid) < 0.13) | (seg_dist(V, *idx_prox) < 0.13)
in_thumb = seg_dist(V, *th_dist) < 0.13
c = norm(np.array([float(x) for x in a.nail.split(",")]))
for _ in range(30):
    pi = V[in_index][np.argmax(V[in_index] @ c)]
    pt = V[in_thumb][np.argmax(V[in_thumb] @ c)]
    u = norm(pi - pt)
    c = norm(c - (c @ u) * u)
pi = V[in_index][np.argmax(V[in_index] @ c)]
pt = V[in_thumb][np.argmax(V[in_thumb] @ c)]
print("contact normal (hand frame)", c.round(3), "index pt", pi.round(3), "thumb pt", pt.round(3))

# ---------------------------------------------------------------- orientation
tilt = np.radians(a.coin_tilt)
n = np.array([0.0, -np.sin(tilt), np.cos(tilt)])  # R_x(tilt) @ +Z
e1 = np.array([1.0, 0, 0])
e2 = np.cross(n, e1)
psi = np.radians(a.psi)
e_al = np.cos(psi) * e1 + np.sin(psi) * e2
along = np.array([0, 1.0, 0])
al_h = norm(along - (along @ c) * c)
Bh = np.stack([c, al_h, np.cross(c, al_h)], 1)
Br = np.stack([n, e_al, np.cross(n, e_al)], 1)
R = Br @ Bh.T

# scale: knuckle width
k_i = posed_joint("finger2-1.R")
k_p = posed_joint("finger5-1.R")
width_h = np.linalg.norm(k_i - k_p) + 0.19
s = a.width / width_h
print("scale", round(s, 3), "(knuckle width hand units", round(width_h, 3), ")")

# coin centre: above the midpoint of the two contacts, in the contact plane
mid = 0.5 * (pi + pt)
off = [float(x) for x in a.offset.split(",")]
# offsets are given in root-frame coin plane axes (e1, e2) in coin units
off_h = R.T @ (off[0] * e1 + off[1] * e2) / s
HALF_T = 0.03
centre_h = mid + off_h + c * (HALF_T / s)
# make sure nothing under the coin footprint pokes above the contact plane
rel = V - centre_h
h = rel @ c
radial = np.linalg.norm(rel - h[:, None] * c, axis=1)
foot = radial < (0.5 / s)
pen = (h[foot] + HALF_T / s).max() * s
print("max height under coin relative to coin bottom (coin units):", round(pen, 4))
centre_h = centre_h + c * max(0.0, pen) / s

Vr = (s * (V - centre_h)) @ R.T


def to_root(p):
    return s * R @ (p - centre_h)


# ---------------------------------------------------------------- thumb rig
pivot_h = posed_joint("finger1-2.R")  # thumb MCP joint
pivot = to_root(pivot_h)
tip = to_root(posed_joint("finger1-3.R", "tail"))
wt = d["w_f12"] + d["w_f13"] + 0.25 * d["w_f11"] if "w_f12" in d.files else d["thumb_w"]
wt = np.clip(wt, 0, 1)
desired = norm(n + 0.25 * np.array([0, 0, 1.0]))
axis = norm(np.cross(tip - pivot, desired))
print("pivot", pivot.round(3), "tip", tip.round(3), "axis", axis.round(3))

# ---------------------------------------------------------------- mesh cleanup + normals
m = trimesh.Trimesh(Vr, F, process=False)
N = m.vertex_normals.astype(np.float32)
print("tris", len(F), "verts", len(Vr), "bounds", Vr.min(0).round(3), Vr.max(0).round(3))


# ---------------------------------------------------------------- glTF writer
def pad4(b, fill=b"\x00"):
    return b + fill * ((4 - len(b) % 4) % 4)


buf = bytearray()
views, accs = [], []


def add(arr, comp, typ, target=None, minmax=False, normalized=False):
    arr = np.ascontiguousarray(arr)
    off_ = len(buf)
    buf.extend(pad4(arr.tobytes()))
    v = {"buffer": 0, "byteOffset": off_, "byteLength": arr.nbytes}
    if target:
        v["target"] = target
    views.append(v)
    acc = {"bufferView": len(views) - 1, "componentType": comp, "count": int(arr.shape[0]), "type": typ}
    if normalized:
        acc["normalized"] = True
    if minmax:
        acc["min"] = arr.min(0).tolist()
        acc["max"] = arr.max(0).tolist()
    accs.append(acc)
    return len(accs) - 1


FLOAT, U8, U16, U32 = 5126, 5121, 5123, 5125
pos_a = add(Vr.astype(np.float32), FLOAT, "VEC3", 34962, minmax=True)
nrm_a = add(N, FLOAT, "VEC3", 34962)
joints = np.zeros((len(Vr), 4), np.uint8)
joints[:, 1] = 1
w8 = np.zeros((len(Vr), 4), np.uint8)
wq = np.round(wt * 255).astype(np.int32)
w8[:, 0] = (255 - wq).astype(np.uint8)
w8[:, 1] = wq.astype(np.uint8)
jnt_a = add(joints, U8, "VEC4", 34962)
wgt_a = add(w8, U8, "VEC4", 34962, normalized=True)
if len(Vr) < 65535:
    idx_a = add(F.astype(np.uint16).reshape(-1), U16, "SCALAR", 34963)
else:
    idx_a = add(F.astype(np.uint32).reshape(-1), U32, "SCALAR", 34963)
accs[idx_a]["count"] = int(F.size)
ibm = np.stack([np.eye(4), np.eye(4)]).astype(np.float32)
ibm[1][:3, 3] = -pivot  # column-major below
ibm_a = add(np.stack([m_.T.reshape(-1) for m_ in ibm]).astype(np.float32), FLOAT, "MAT4")

cq = [float(np.sin(tilt / 2)), 0.0, 0.0, float(np.cos(tilt / 2))]
meta = {
    "thumb": {
        "pivot": [float(x) for x in pivot],
        "flickAxis": [float(x) for x in axis],
        "flickAngle": a.flick,
        "note": "axis in thumb-local space (= root space orientation); positive angle lifts the tip",
    },
    "coinRest": {"position": [0.0, 0.0, 0.0], "quaternion": cq, "note": "coin local +Z is the face normal"},
    "coin": {"radius": 0.5, "thickness": 0.06},
    "triangles": {"hand": int(len(F)), "thumb": 0},
    "rig": "single skinned mesh 'hand'; joints handRig (root) + thumb (pivot at the thumb MCP joint)",
}
gl = {
    "asset": {"version": "2.0", "generator": "toss-of-time tools/hand_mh/build_glb.py"},
    "scene": 0,
    "scenes": [{"nodes": [0, 1, 3], "extras": {"tossOfTime": meta}}],
    "nodes": [
        {"name": "hand", "mesh": 0, "skin": 0},
        {"name": "handRig", "children": [2]},
        {"name": "thumb", "translation": [float(x) for x in pivot]},
        {"name": "coinRest", "rotation": cq},
    ],
    "skins": [{"joints": [1, 2], "inverseBindMatrices": ibm_a, "skeleton": 1, "name": "handSkin"}],
    "meshes": [{"name": "hand", "primitives": [{
        "attributes": {"POSITION": pos_a, "NORMAL": nrm_a, "JOINTS_0": jnt_a, "WEIGHTS_0": wgt_a},
        "indices": idx_a, "mode": 4, "material": 0}]}],
    "materials": [{"name": "marble", "pbrMetallicRoughness": {
        "baseColorFactor": [0.949, 0.937, 0.914, 1.0], "metallicFactor": 0.0, "roughnessFactor": 0.35}}],
    "accessors": accs,
    "bufferViews": views,
    "buffers": [{"byteLength": len(buf)}],
}
js = pad4(json.dumps(gl, separators=(",", ":")).encode(), b" ")
bn = bytes(buf)
glb = struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(bn))
glb += struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(bn), 0x004E4942) + bn
os.makedirs(a.out, exist_ok=True)
with open(os.path.join(a.out, a.name + ".glb"), "wb") as fh:
    fh.write(glb)
with open(os.path.join(a.out, a.name + ".json"), "w") as fh:
    json.dump(meta, fh, indent=2)
print("wrote", os.path.join(a.out, a.name + ".glb"), len(glb) // 1024, "KB")
