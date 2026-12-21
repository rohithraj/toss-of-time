#!/usr/bin/env python3
"""Generate the sculptural coin-flicking right hand for 'Toss of Time'.

The hand is modelled as a signed distance field (numpy) in a local *hand frame*:
    +Y  : along the forearm / metacarpals (up)
    +X  : palm side (fingers curl toward +X)
    -X  : back of the hand
    +Z  : radial (index / thumb) side, -Z : pinky side
It is polygonised with marching cubes, Taubin-smoothed, decimated, and then
transformed into the scene root frame (three.js: Y up, camera on +Z), whose
origin is the coin rest point.

Outputs:
    public/models/hand.glb   nodes: hand, thumb (pivot at CMC), coinRest (empty)
    public/models/hand.json  flick axis/angle and coinRest transform
"""
import json
import os

import numpy as np
import trimesh
from skimage.measure import marching_cubes

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "public", "models")
VOXEL = float(os.environ.get("HAND_VOXEL", "0.011"))
MAX_TRIS_HAND = 56000
MAX_TRIS_THUMB = 16000

# ----------------------------------------------------------------------------
# SDF primitives (vectorised; P has shape (..., 3))
# ----------------------------------------------------------------------------


def v3(*a):
    return np.array(a, dtype=np.float32)


def smin(a, b, k):
    """Polynomial smooth minimum."""
    if k <= 0:
        return np.minimum(a, b)
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0.0, 1.0)
    return b + (a - b) * h - k * h * (1.0 - h)


def smax(a, b, k):
    return -smin(-a, -b, k)


def sd_round_cone(P, a, b, r1, r2):
    """Inigo Quilez' exact round cone between points a (radius r1), b (r2)."""
    a = np.asarray(a, np.float32)
    b = np.asarray(b, np.float32)
    ba = b - a
    l2 = float(ba @ ba)
    rr = r1 - r2
    a2 = l2 - rr * rr
    il2 = 1.0 / l2
    pa = P - a
    y = pa @ ba
    z = y - l2
    xv = pa * l2 - y[..., None] * ba
    x2 = np.einsum("...i,...i->...", xv, xv)
    y2 = y * y * l2
    z2 = z * z * l2
    k = np.sign(rr) * rr * rr * x2
    d_mid = (np.sqrt(np.maximum(x2 * a2 * il2, 0)) + y * rr) * il2 - r1
    d_b = np.sqrt(x2 + z2) * il2 - r2
    d_a = np.sqrt(x2 + y2) * il2 - r1
    d = np.where(np.sign(y) * a2 * y2 < k, d_a, d_mid)
    d = np.where(np.sign(z) * a2 * z2 > k, d_b, d)
    return d


def sd_ellipsoid(P, c, r):
    """IQ's bound-ish ellipsoid distance."""
    q = (P - np.asarray(c, np.float32)) / np.asarray(r, np.float32)
    k0 = np.linalg.norm(q, axis=-1)
    k1 = np.linalg.norm(q / np.asarray(r, np.float32), axis=-1)
    return k0 * (k0 - 1.0) / np.maximum(k1, 1e-6)


def sd_round_box(P, c, half, r):
    q = np.abs(P - np.asarray(c, np.float32)) - (np.asarray(half, np.float32) - r)
    outside = np.linalg.norm(np.maximum(q, 0.0), axis=-1)
    inside = np.minimum(np.max(q, axis=-1), 0.0)
    return outside + inside - r


# ----------------------------------------------------------------------------
# Pose definition (hand frame)
# ----------------------------------------------------------------------------


def finger_chain(mcp, lengths, angles_deg, splay=(0.0, 0.0, 0.0)):
    """Joint positions of a finger curling in the XY plane toward +X.

    angles are cumulative flexion (deg) at MCP, PIP, DIP measured from +Y.
    splay shifts each joint along z (lateral convergence toward the middle).
    """
    pts = [np.asarray(mcp, np.float32)]
    ang = 0.0
    for L, a, s in zip(lengths, angles_deg, splay):
        ang += np.radians(a)
        d = np.array([np.sin(ang), np.cos(ang), 0.0], np.float32)
        d = d * L
        d[2] += s
        pts.append(pts[-1] + d)
    return pts


# Four fingers: (mcp, lengths, cumulative flex angles, radii at joints, splay)
FINGERS = {
    "index": dict(
        mcp=v3(-0.03, 1.50, 0.53),
        lengths=(0.64, 0.40, 0.30),
        angles=(72, 98, 48),
        radii=(0.165, 0.150, 0.138, 0.124),
        splay=(0.0, -0.02, -0.03),
    ),
    "middle": dict(
        mcp=v3(-0.03, 1.56, 0.175),
        lengths=(0.70, 0.44, 0.31),
        angles=(86, 104, 56),
        radii=(0.170, 0.155, 0.142, 0.128),
        splay=(0.0, 0.0, 0.0),
    ),
    "ring": dict(
        mcp=v3(-0.03, 1.51, -0.175),
        lengths=(0.66, 0.42, 0.30),
        angles=(92, 104, 56),
        radii=(0.160, 0.147, 0.135, 0.122),
        splay=(0.0, 0.01, 0.02),
    ),
    "pinky": dict(
        mcp=v3(-0.02, 1.38, -0.50),
        lengths=(0.52, 0.32, 0.25),
        angles=(96, 104, 52),
        radii=(0.140, 0.128, 0.118, 0.108),
        splay=(0.02, 0.03, 0.03),
    ),
}

# Thumb chain: CMC -> MCP -> IP -> tip
THUMB_CMC = v3(0.16, 0.42, 0.36)
THUMB_MCP = v3(0.30, 1.04, 0.74)
THUMB_IP = v3(0.52, 1.34, 0.78)
THUMB_TIP = v3(0.70, 1.43, 0.68)
THUMB_R = (0.190, 0.165, 0.150, 0.130)

FOREARM_CUT_Y = -4.3

# Placement of the hand in the scene (root) frame
YAW_DEG = float(os.environ.get("HAND_YAW", "-25"))          # rotation about +Y (negative turns the palm side toward camera)
COIN_TILT_DEG = 60.0     # coin plane tilt from horizontal, toward the viewer
# coin contact point (hand frame): lower coin edge rests on the index/thumb shelf
CONTACT_H = v3(0.40, 1.80, 0.66)


def finger_sdf(P, f):
    pts = finger_chain(f["mcp"], f["lengths"], f["angles"], f["splay"])
    r = f["radii"]
    d = None
    for i in range(3):
        di = sd_round_cone(P, pts[i], pts[i + 1], r[i], r[i + 1])
        # tiny blend keeps joints soft without fattening them
        d = di if d is None else smin(d, di, 0.035)
    # gentle knuckle bump on the back of the MCP joint
    kn = sd_ellipsoid(P, pts[0] + v3(-0.05, 0.03, 0.0), (r[0] * 0.95, r[0] * 1.05, r[0] * 1.0))
    d = smin(d, kn, 0.04)
    return d


def thumb_sdf(P, shrink=0.0, upto=None):
    pts = [THUMB_CMC, THUMB_MCP, THUMB_IP, THUMB_TIP]
    r = [x - shrink for x in THUMB_R]
    # bury the base: extend the metacarpal backwards into the palm
    base = THUMB_CMC - 0.18 * (THUMB_MCP - THUMB_CMC)
    segs = [(base, pts[1], r[0] * 0.98, r[1])] + [
        (pts[i], pts[i + 1], r[i], r[i + 1]) for i in range(1, 3)
    ]
    if upto is not None:
        segs = segs[:upto]
    d = None
    for a, b, ra, rb in segs:
        di = sd_round_cone(P, a, b, ra, rb)
        d = di if d is None else smin(d, di, 0.04)
    if upto is None:
        # soft pad under the distal phalanx (thumb pad faces -Z/+X toward index)
        pad = sd_ellipsoid(P, THUMB_IP * 0.45 + THUMB_TIP * 0.55 + v3(0.02, -0.03, -0.03),
                           (0.12, 0.15, 0.11))
        d = smin(d, pad, 0.05)
    return d


def palm_sdf(P):
    x, y, z = P[..., 0], P[..., 1], P[..., 2]
    # taper the palm: narrower toward the wrist
    t = np.clip(y / 1.5, 0.0, 1.0)
    zs = 0.80 + 0.20 * t
    Q = np.stack([x, y, z / zs], axis=-1)
    palm = sd_round_box(Q, (0.0, 0.86, 0.0), (0.27, 0.66, 0.70), 0.22) * 0.9
    # dorsal arch: back of hand slightly domed
    dome = sd_ellipsoid(P, (-0.05, 0.95, 0.0), (0.27, 0.75, 0.70))
    palm = smin(palm, dome, 0.10)
    # thenar and hypothenar pads
    hypo = sd_ellipsoid(P, (0.15, 0.62, -0.46), (0.17, 0.48, 0.19))
    palm = smin(palm, hypo, 0.10)
    # forearm (elliptical section, wider radial-ulnar)
    Fq = np.stack([x, y, z / 1.38], axis=-1)
    fore = sd_round_cone(Fq, (0.0, 0.25, 0.0), (0.0, -4.8, 0.0), 0.33, 0.40) * 0.98
    palm = smin(palm, fore, 0.28)
    # subtle wrist narrowing (smooth carve)
    return palm


def hand_sdf(P):
    d = palm_sdf(P)
    fingers = None
    for f in FINGERS.values():
        df = finger_sdf(P, f)
        fingers = df if fingers is None else smin(fingers, df, 0.015)
    d = smin(d, fingers, 0.11)
    # blended stub of the thumb metacarpal (slightly thinner than the thumb mesh)
    base = THUMB_CMC - 0.18 * (THUMB_MCP - THUMB_CMC)
    end = THUMB_CMC + 0.62 * (THUMB_MCP - THUMB_CMC)
    stub = sd_round_cone(P, base, end, THUMB_R[0] * 0.98 - 0.005, THUMB_R[0] * 0.80)
    # thenar mass that wraps the thumb metacarpal into the palm
    thenar = sd_ellipsoid(P, THUMB_CMC * 0.55 + THUMB_MCP * 0.45 + v3(-0.04, -0.05, -0.08),
                          (0.21, 0.34, 0.20))
    d = smin(d, smin(stub, thenar, 0.10), 0.16)
    # flat cut of the forearm
    d = np.maximum(d, FOREARM_CUT_Y - P[..., 1])
    return d


# ----------------------------------------------------------------------------
# Meshing
# ----------------------------------------------------------------------------


def polygonise(fn, lo, hi, voxel, chunk=24):
    lo = np.asarray(lo, np.float32)
    hi = np.asarray(hi, np.float32)
    n = np.ceil((hi - lo) / voxel).astype(int) + 1
    xs = lo[0] + np.arange(n[0], dtype=np.float32) * voxel
    ys = lo[1] + np.arange(n[1], dtype=np.float32) * voxel
    zs = lo[2] + np.arange(n[2], dtype=np.float32) * voxel
    vol = np.empty((n[0], n[1], n[2]), np.float32)
    Y, Z = np.meshgrid(ys, zs, indexing="ij")
    for i0 in range(0, n[0], chunk):
        i1 = min(n[0], i0 + chunk)
        X = xs[i0:i1, None, None]
        P = np.stack(np.broadcast_arrays(X, Y[None], Z[None]), axis=-1)
        vol[i0:i1] = fn(P)
    verts, faces, _, _ = marching_cubes(vol, 0.0, spacing=(voxel,) * 3)
    verts = verts + lo
    m = trimesh.Trimesh(verts, faces, process=True)
    if m.volume < 0:
        m.invert()
    return m


def finish(m, max_tris):
    trimesh.smoothing.filter_taubin(m, lamb=0.5, nu=-0.53, iterations=12)
    if len(m.faces) > max_tris:
        import fast_simplification

        v, f = fast_simplification.simplify(
            m.vertices.astype(np.float32), m.faces.astype(np.int32),
            target_reduction=1.0 - max_tris / len(m.faces), agg=5)
        m = trimesh.Trimesh(v, f, process=True)
    trimesh.smoothing.filter_taubin(m, lamb=0.5, nu=-0.53, iterations=4)
    m.fix_normals()
    return m


def rot_y(deg):
    a = np.radians(deg)
    c, s = np.cos(a), np.sin(a)
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]], np.float64)


def rot_x(deg):
    a = np.radians(deg)
    c, s = np.cos(a), np.sin(a)
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]], np.float64)


def quat_from_matrix(R):
    w = np.sqrt(max(0.0, 1 + R[0, 0] + R[1, 1] + R[2, 2])) / 2
    x = np.copysign(np.sqrt(max(0.0, 1 + R[0, 0] - R[1, 1] - R[2, 2])) / 2, R[2, 1] - R[1, 2])
    y = np.copysign(np.sqrt(max(0.0, 1 - R[0, 0] + R[1, 1] - R[2, 2])) / 2, R[0, 2] - R[2, 0])
    z = np.copysign(np.sqrt(max(0.0, 1 - R[0, 0] - R[1, 1] + R[2, 2])) / 2, R[1, 0] - R[0, 1])
    return [float(x), float(y), float(z), float(w)]


def inject_extras(glb, extras):
    """Add `extras` to the default glTF scene (three.js -> gltf.scene.userData)."""
    import struct

    jlen = struct.unpack_from("<I", glb, 12)[0]
    js = json.loads(glb[20:20 + jlen].decode("utf8"))
    rest = glb[20 + jlen:]
    js["scenes"][js.get("scene", 0)]["extras"] = extras
    jb = json.dumps(js, separators=(",", ":")).encode("utf8")
    jb += b" " * ((4 - len(jb) % 4) % 4)
    body = struct.pack("<I", len(jb)) + b"JSON" + jb + rest
    return struct.pack("<4sII", b"glTF", 2, 12 + len(body)) + body


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    Ryaw = rot_y(YAW_DEG)

    # coin orientation (root frame): tilt about X so +Z leans up/toward camera
    Rcoin = rot_x(-(90.0 - COIN_TILT_DEG))
    coin_up = Rcoin @ np.array([0, 1, 0.0])
    contact_root = Ryaw @ CONTACT_H.astype(np.float64)
    coin_centre_root = contact_root + 0.5 * coin_up + 0.03 * (Rcoin @ np.array([0, 0, 1.0]))
    offset = -coin_centre_root  # put coinRest at the origin

    def to_root(v):
        return (Ryaw @ np.asarray(v, np.float64).T).T + offset

    print("meshing hand ...")
    hand = polygonise(hand_sdf, (-0.62, FOREARM_CUT_Y - 0.05, -0.95), (1.12, 2.12, 1.15), VOXEL)
    hand = finish(hand, MAX_TRIS_HAND)
    print("meshing thumb ...")
    thumb = polygonise(thumb_sdf, (-0.25, 0.05, 0.12), (0.95, 1.65, 1.12), VOXEL * 0.8)
    thumb = finish(thumb, MAX_TRIS_THUMB)

    hand.vertices = to_root(hand.vertices)
    cmc_root = to_root(THUMB_CMC[None])[0]
    thumb.vertices = to_root(thumb.vertices) - cmc_root

    clay = trimesh.visual.material.PBRMaterial(
        name="clay", baseColorFactor=[233, 228, 220, 255], metallicFactor=0.0, roughnessFactor=0.9)
    for m in (hand, thumb):
        m.visual = trimesh.visual.TextureVisuals(material=clay)
        _ = m.vertex_normals

    # flick axis: rotate thumb tip upward (+Y) and slightly outward (toward camera)
    tip_root = to_root(THUMB_TIP[None])[0] - cmc_root
    desired = np.array([0.0, 1.0, 0.35])
    axis = np.cross(tip_root, desired)
    axis /= np.linalg.norm(axis)
    flick_angle = 0.6

    scene = trimesh.Scene()
    scene.add_geometry(hand, node_name="hand", geom_name="hand")
    T = np.eye(4)
    T[:3, 3] = cmc_root
    scene.add_geometry(thumb, node_name="thumb", geom_name="thumb", transform=T)
    Tc = np.eye(4)
    Tc[:3, :3] = Rcoin
    scene.graph.update(frame_from=scene.graph.base_frame, frame_to="coinRest", matrix=Tc)

    meta = {
        "thumb": {
            "pivot": [float(v) for v in cmc_root],
            "flickAxis": [float(v) for v in axis],
            "flickAngle": flick_angle,
            "note": "axis in thumb-local space (= root space orientation); positive angle lifts the tip",
        },
        "coinRest": {
            "position": [0.0, 0.0, 0.0],
            "quaternion": quat_from_matrix(Rcoin),
            "note": "coin local +Z is the face normal",
        },
        "coin": {"radius": 0.5, "thickness": 0.06},
        "triangles": {"hand": int(len(hand.faces)), "thumb": int(len(thumb.faces))},
    }
    glb = trimesh.exchange.gltf.export_glb(scene, include_normals=True)
    glb = inject_extras(glb, {"tossOfTime": meta})
    with open(os.path.join(OUT_DIR, "hand.glb"), "wb") as fh:
        fh.write(glb)
    with open(os.path.join(OUT_DIR, "hand.json"), "w") as fh:
        json.dump(meta, fh, indent=2)
    print(json.dumps(meta, indent=2))
    print("hand bounds", hand.bounds.round(3).tolist())


if __name__ == "__main__":
    main()
