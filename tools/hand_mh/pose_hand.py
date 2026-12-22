#!/usr/bin/env python3
"""Stage 1 of the marble hand pipeline.

Extracts the right hand + lower forearm from the CC0 MakeHuman base mesh
(tools/hand_mh/src/base.obj, default.mhskel, default_weights.mhw), poses it into
the coin-flick fist with dual-quaternion skinning (no candy-wrapper collapse at
the knuckles) and writes the posed quad cage in the *hand frame*:

    origin at the wrist joint,  +Y along the middle finger metacarpal,
    +Z radial (thumb / index side),  +X palm side.

Output: cage.npz  (verts, quads, thumb_w, joints)  -> consumed by bake_hand.py
"""
import json
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "src")
OUT = os.environ.get("HAND_CAGE", os.path.join(HERE, "build", "cage.npz"))

# ---------------------------------------------------------------- pose (degrees)
# per finger: (mcp_flex, pip_flex, dip_flex, mcp_spread)  spread + = toward radial
POSE = {
    "finger2": (78, 86, 34, -3),   # index
    "finger3": (78, 98, 58, 0),    # middle
    "finger4": (86, 100, 58, 3),   # ring
    "finger5": (92, 98, 54, 7),    # pinky
}
# thumb: rotations of each thumb bone in the hand frame, as (axis, deg) lists
THUMB = json.loads(os.environ.get("HAND_THUMB", "null")) or {
    "finger1-1": [["x", 26], ["y", 14], ["z", -6]],
    "finger1-2": [["b", 20]],
    "finger1-3": [["b", 22]],
}
WRIST = json.loads(os.environ.get("HAND_WRIST", "null")) or [["x", 15], ["z", 10]]  # radial deviation, extension (deg)


# ---------------------------------------------------------------- io
def load_obj(path):
    V, F, grp = [], [], []
    g = None
    for line in open(path):
        if line.startswith("v "):
            V.append([float(x) for x in line.split()[1:4]])
        elif line.startswith("g "):
            g = line.split()[1]
        elif line.startswith("f "):
            idx = [int(t.split("/")[0]) - 1 for t in line.split()[1:]]
            F.append(idx)
            grp.append(g)
    return np.array(V), F, grp


def norm(v):
    return v / np.linalg.norm(v, axis=-1, keepdims=True)


def axis_angle(axis, deg):
    axis = norm(np.asarray(axis, float))
    a = np.radians(deg)
    K = np.array([[0, -axis[2], axis[1]], [axis[2], 0, -axis[0]], [-axis[1], axis[0], 0]])
    return np.eye(3) + np.sin(a) * K + (1 - np.cos(a)) * K @ K


def mat_to_quat(R):
    t = np.trace(R)
    if t > 0:
        s = np.sqrt(t + 1.0) * 2
        return np.array([0.25 * s, (R[2, 1] - R[1, 2]) / s, (R[0, 2] - R[2, 0]) / s, (R[1, 0] - R[0, 1]) / s])
    i = np.argmax(np.diag(R))
    if i == 0:
        s = np.sqrt(1.0 + R[0, 0] - R[1, 1] - R[2, 2]) * 2
        return np.array([(R[2, 1] - R[1, 2]) / s, 0.25 * s, (R[0, 1] + R[1, 0]) / s, (R[0, 2] + R[2, 0]) / s])
    if i == 1:
        s = np.sqrt(1.0 + R[1, 1] - R[0, 0] - R[2, 2]) * 2
        return np.array([(R[0, 2] - R[2, 0]) / s, (R[0, 1] + R[1, 0]) / s, 0.25 * s, (R[1, 2] + R[2, 1]) / s])
    s = np.sqrt(1.0 + R[2, 2] - R[0, 0] - R[1, 1]) * 2
    return np.array([(R[1, 0] - R[0, 1]) / s, (R[0, 2] + R[2, 0]) / s, (R[1, 2] + R[2, 1]) / s, 0.25 * s])


def qmul(a, b):  # (w,x,y,z), broadcast
    w1, x1, y1, z1 = np.moveaxis(a, -1, 0)
    w2, x2, y2, z2 = np.moveaxis(b, -1, 0)
    return np.stack([w1 * w2 - x1 * x2 - y1 * y2 - z1 * z2,
                     w1 * x2 + x1 * w2 + y1 * z2 - z1 * y2,
                     w1 * y2 - x1 * z2 + y1 * w2 + z1 * x2,
                     w1 * z2 + x1 * y2 - y1 * x2 + z1 * w2], -1)


def main():
    V, F, grp = load_obj(os.path.join(SRC, "base.obj"))
    skel = json.load(open(os.path.join(SRC, "default.mhskel")))
    W = json.load(open(os.path.join(SRC, "default_weights.mhw")))["weights"]
    J = {k: V[v].mean(0) for k, v in skel["joints"].items()}
    bones = skel["bones"]

    def head(b):
        return J[bones[b]["head"]]

    def tail(b):
        return J[bones[b]["tail"]]

    # --- hand frame from the rest skeleton
    wrist = head("wrist.R")
    along = norm(head("finger3-1.R") - wrist)
    radial0 = head("finger2-1.R") - head("finger5-1.R")
    palm = norm(np.cross(along, radial0))  # verified visually: nails are on -X
    radial = norm(np.cross(palm, along))
    # sanity: palm normal should point away from the dorsal knuckle bumps
    Hrot = np.stack([palm, along, radial])  # rows: world -> hand (x=palm,y=along,z=radial)

    def to_hand(p):
        return (np.asarray(p) - wrist) @ Hrot.T

    Vh = to_hand(V)
    Jh = {k: to_hand(v) for k, v in J.items()}

    def H(b):
        return Jh[bones[b]["head"]]

    def T(b):
        return Jh[bones[b]["tail"]]

    hand_bones = ["wrist.R"] + [b for b in bones if b.endswith(".R") and (b.startswith("finger") or b.startswith("metacarpal"))]
    arm_bones = ["lowerarm01.R", "lowerarm02.R"]
    use = arm_bones + hand_bones

    nV = len(V)
    Wm = np.zeros((nV, len(use)))
    for j, b in enumerate(use):
        for i, w in W.get(b, []):
            Wm[i, j] = w
    tot = Wm.sum(1)

    # --- region: body faces whose verts belong mostly to the hand/forearm
    body = np.array([g == "body" for g in grp])
    sel_v = tot > 0.6
    keep = [f for f, b in zip(F, body) if b and all(sel_v[i] for i in f)]
    # cut the forearm: keep faces with all verts above y > CUT (hand frame)
    CUT = float(os.environ.get("HAND_CUT", "-1.9"))
    keep = [f for f in keep if all(Vh[i, 1] > CUT for i in f)]
    used = np.unique(np.concatenate(keep))
    remap = -np.ones(nV, int)
    remap[used] = np.arange(len(used))
    quads = np.array([[remap[i] for i in f] for f in keep if len(f) == 4])
    tris = [f for f in keep if len(f) != 4]
    if tris:
        print("warning: non-quad faces", len(tris))
    P = Vh[used]
    Wu = Wm[used]
    Wu /= np.maximum(Wu.sum(1, keepdims=True), 1e-9)

    # --- forward kinematics (rotations about joint heads, in hand frame)
    rot = {b: np.eye(3) for b in use}

    def frame_axis(b, key):
        y = norm(T(b) - H(b))
        if key == "x":
            return np.array([1.0, 0, 0])
        if key == "y":
            return np.array([0, 1.0, 0])
        if key == "z":
            return np.array([0, 0, 1.0])
        if key == "b":  # flex axis for this bone: rotates its direction toward the palm side
            ax = np.cross(y, np.array([1.0, 0, 0]))
            return norm(ax)
        raise KeyError(key)

    for f, (m, p, d, s) in POSE.items():
        b1, b2, b3 = f + "-1.R", f + "-2.R", f + "-3.R"
        rot[b1] = axis_angle(frame_axis(b1, "b"), m) @ axis_angle([1, 0, 0], s)
        rot[b2] = axis_angle(frame_axis(b2, "b"), p)
        rot[b3] = axis_angle(frame_axis(b3, "b"), d)
    Rw = np.eye(3)
    for k, deg in WRIST:
        Rw = axis_angle(frame_axis("wrist.R", k), deg) @ Rw
    rot["wrist.R"] = Rw

    # global transforms: G_b(x) = R_b x + t_b ; local rotations are in rest-frame
    # coordinates about the bone head (all axes defined in rest pose).
    def fk(rot):
        G = {}

        def glob(b):
            if b in G:
                return G[b]
            par = bones[b]["parent"]
            if par in use:
                Rp, tp = glob(par)
            else:
                Rp, tp = np.eye(3), np.zeros(3)
            h = H(b)
            R = Rp @ rot[b]
            t = Rp @ (h - rot[b] @ h) + tp
            G[b] = (R, t)
            return G[b]

        for b in use:
            glob(b)
        return G

    # ---- thumb IK -------------------------------------------------------
    # flexion axis of the thumb = normal of MakeHuman's thumb rotation plane
    pl = [Jh[k] for k in skel["planes"]["finger1-2.R____plane"]]
    t_ax = norm(np.cross(pl[1] - pl[0], pl[2] - pl[1]))
    # sign: positive flexion must move the thumb tip toward the palm (+X) / ulnar (-Z)
    tip0 = T("finger1-3.R")
    test = axis_angle(t_ax, 20) @ (tip0 - H("finger1-2.R"))
    if (test - (tip0 - H("finger1-2.R"))) @ np.array([0.3, 0, -1.0]) < 0:
        t_ax = -t_ax
    thumb_dir0 = norm(tip0 - H("finger1-3.R"))
    nail0 = norm(np.cross(t_ax, thumb_dir0))  # dorsal side of the distal phalanx
    # nail should be on the side opposite the flexion direction
    if nail0 @ (axis_angle(t_ax, 20) @ thumb_dir0 - thumb_dir0) > 0:
        nail0 = -nail0

    G0 = fk(rot)
    idx = {b: (G0[b][0] @ H(b) + G0[b][1], G0[b][0] @ T(b) + G0[b][1]) for b in ("finger2-1.R", "finger2-2.R", "finger2-3.R")}
    pip, dip = idx["finger2-2.R"]
    tipI = idx["finger2-3.R"][1]
    cfg = json.loads(os.environ.get("HAND_THUMB_TGT", "null")) or {}
    tgt = np.array(cfg.get("tip", (dip + np.array([0.02, -0.06, 0.13])).tolist()))
    want_nail = norm(np.array(cfg.get("nail", [0.0, 0.25, 1.0])))
    if "tip" in cfg:  # targets are given in the (un-bent) hand frame
        tgt = G0["wrist.R"][0] @ tgt
    want_nail = G0["wrist.R"][0] @ want_nail
    IPF = float(cfg.get('ip', 35))
    IPW = float(cfg.get('ipw', 0.002))
    from scipy.optimize import minimize
    from scipy.spatial.transform import Rotation as Rot

    def thumb_rot(x):
        r = dict(rot)
        r["finger1-1.R"] = Rot.from_rotvec(x[:3]).as_matrix()
        r["finger1-2.R"] = axis_angle(t_ax, x[3])
        r["finger1-3.R"] = axis_angle(t_ax, x[4])
        return r

    def seg_dist(p, a, b):
        ab = b - a
        t = np.clip((p - a) @ ab / (ab @ ab), 0, 1)
        return np.linalg.norm(p - (a + t * ab))

    def cost(x):
        G = fk(thumb_rot(x))
        R3, t3 = G["finger1-3.R"]
        tip = R3 @ tip0 + t3
        ip = R3 @ H("finger1-3.R") + t3
        nail = R3 @ nail0
        c = 40 * np.sum((tip - tgt) ** 2)
        c += 2.0 * (1 - nail @ want_nail)
        c += 0.15 * np.sum(x[:3] ** 2) + 1e-5 * (x[3] ** 2 + x[4] ** 2)
        c += 0.01 * max(0, x[3] - 60) ** 2 + 0.01 * max(0, -x[3]) ** 2
        c += 0.01 * max(0, x[4] - 75) ** 2 + 0.01 * max(0, -x[4]) ** 2
        c += IPW * (x[4] - IPF) ** 2
        # keep the thumb out of the index finger (radii ~0.09)
        for p in (ip, 0.5 * (ip + tip), tip):
            for a, b in idx.values():
                d = seg_dist(p, a, b)
                c += 200 * max(0, 0.17 - d) ** 2
        return c

    x0 = np.array([0.0, 0.0, 0.0, 25.0, 30.0])
    best = None
    for seed in ([0, 0, 0], [0.4, 0, 0], [0, 0.4, 0], [0, 0, 0.4], [-0.4, 0, 0], [0, -0.4, 0], [0, 0, -0.4]):
        x0[:3] = seed
        r = minimize(cost, x0, method="Nelder-Mead", options=dict(maxiter=6000, xatol=1e-5, fatol=1e-8))
        if best is None or r.fun < best.fun:
            best = r
    xs = best.x
    rot = thumb_rot(xs)
    G = fk(rot)
    Rw_inv = G["wrist.R"][0].T  # wrist head is the origin
    G = {b: (Rw_inv @ R_, Rw_inv @ t_) for b, (R_, t_) in G.items()}
    R3, t3 = G["finger1-3.R"]
    print("thumb IK cost", round(best.fun, 5), "x", xs.round(3), "tip", (R3 @ tip0 + t3).round(3),
          "target", tgt.round(3), "nail", (R3 @ nail0).round(3))
    print("index pip", pip.round(3), "dip", dip.round(3), "tip", tipI.round(3))

    # --- dual quaternion skinning
    Q = np.array([mat_to_quat(G[b][0]) for b in use])
    for i in range(1, len(Q)):  # keep hemisphere consistent
        if Q[i] @ Q[0] < 0:
            Q[i] = -Q[i]
    Tt = np.array([G[b][1] for b in use])
    Dq = 0.5 * qmul(np.concatenate([np.zeros((len(use), 1)), Tt], 1), Q)
    q0 = Wu @ Q
    qe = Wu @ Dq
    n = np.linalg.norm(q0, axis=1, keepdims=True)
    q0 /= n
    qe /= n
    w, v = q0[:, :1], q0[:, 1:]
    we, ve = qe[:, :1], qe[:, 1:]
    Pr = P + 2 * np.cross(v, np.cross(v, P) + w * P)
    trans = 2 * (w * ve - we * v + np.cross(v, ve))
    Pp = Pr + trans

    thumb_idx = [use.index(b) for b in ("finger1-1.R", "finger1-2.R", "finger1-3.R")]
    thumb_w = Wu[:, thumb_idx].sum(1)

    joints = {}
    for b in use:
        R, t = G[b]
        joints[b] = (R @ H(b) + t, R @ T(b) + t)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    np.savez(OUT, verts=Pp, rest=P, quads=quads, thumb_w=thumb_w,
             joint_names=np.array(list(joints.keys())),
             joint_heads=np.array([v[0] for v in joints.values()]),
             joint_tails=np.array([v[1] for v in joints.values()]),
             thumb_R=G["finger1-1.R"][0],
             bone_names=np.array(use),
             bone_parents=np.array([bones[b]["parent"] if bones[b]["parent"] in use else "" for b in use]),
             rest_heads=np.array([H(b) for b in use]),
             rest_tails=np.array([T(b) for b in use]),
             pose_R=np.array([G[b][0] for b in use]),
             pose_t=np.array([G[b][1] for b in use]),
             mh_weights=Wu)
    print("verts", len(Pp), "quads", len(quads), "bounds", Pp.min(0).round(3), Pp.max(0).round(3))
    for b in ("finger1-1.R", "finger1-2.R", "finger1-3.R", "finger2-2.R", "finger2-3.R"):
        print(b, joints[b][0].round(3), joints[b][1].round(3))


if __name__ == "__main__":
    main()
