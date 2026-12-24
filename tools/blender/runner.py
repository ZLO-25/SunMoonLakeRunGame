"""Blender: sculpt one runner, then bake a run, a walk and an idle loop to a vertex animation.

The body is a smooth union of ellipsoid limbs, remeshed and decimated in Blender, bound to a
14-bone skeleton and posed frame by frame. Output is public/assets/runner.bin + runner.json.
"""
import json
import math
from pathlib import Path

import bpy
import numpy as np
from skimage.measure import marching_cubes

ROOT = Path(__file__).resolve().parents[2]
V = lambda *a: np.array(a, float)

# rest pose: x right, y forward, z up, metres. Arms hang slightly out.
J = dict(hip=V(0, 0, .93), chest=V(0, .01, 1.26), neck=V(0, .005, 1.47), head=V(0, .02, 1.62))
for s, k in ((1, "R"), (-1, "L")):
    J["thigh" + k], J["shin" + k] = V(.088 * s, 0, .90), V(.095 * s, .012, .49)
    J["foot" + k], J["toe" + k] = V(.098 * s, -.01, .085), V(.105 * s, .14, .03)
    J["arm" + k], J["fore" + k] = V(.175 * s, 0, 1.415), V(.245 * s, -.01, 1.14)
    J["hand" + k] = V(.285 * s, .02, .90)
BONES = ["hip", "chest", "head"] + [b + k for k in "RL" for b in ("thigh", "shin", "foot", "arm", "fore")]
PARENT = dict(chest="hip", head="chest")
for k in "RL":
    PARENT.update({"thigh" + k: "hip", "shin" + k: "thigh" + k, "foot" + k: "shin" + k, "arm" + k: "chest", "fore" + k: "arm" + k})
PIVOT = {b: J[b] for b in BONES}
PIVOT["head"] = J["neck"]


def cone(p, a, b, ra, rb):
    ab = b - a
    t = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1)
    return np.linalg.norm(p - a - t[:, None] * ab, axis=1) - (ra + (rb - ra) * t)


def ell(p, c, r):
    q = (p - c) / r
    k0, k1 = np.linalg.norm(q, axis=1), np.linalg.norm(q / r, axis=1)
    return k0 * (k0 - 1) / np.maximum(k1, 1e-6)


def shapes():
    """(bone, blend radius, function) for every muscle group."""
    out = [
        ("hip", .05, lambda p: ell(p, V(0, -.012, .945), V(.155, .112, .115))),
        ("hip", .05, lambda p: ell(p, V(0, .0, 1.07), V(.128, .09, .12))),
        ("chest", .06, lambda p: ell(p, V(0, .008, 1.24), V(.152, .104, .17))),
        ("chest", .05, lambda p: ell(p, V(0, -.012, 1.375), V(.165, .082, .085))),
        ("head", .025, lambda p: cone(p, V(0, -.005, 1.42), V(0, .012, 1.55), .056, .05)),
        ("head", .02, lambda p: ell(p, V(0, .012, 1.655), V(.076, .096, .112))),
        ("head", .02, lambda p: ell(p, V(0, .045, 1.59), V(.052, .058, .055))),
        ("head", .012, lambda p: ell(p, V(0, .112, 1.632), V(.013, .018, .024))),
    ]
    for s, k in ((1, "R"), (-1, "L")):
        th, sh, ft = J["thigh" + k], J["shin" + k], J["foot" + k]
        ar, fo, ha = J["arm" + k], J["fore" + k], J["hand" + k]
        out += [
            ("thigh" + k, .05, lambda p, a=th, b=sh: cone(p, a + V(0, 0, -.02), b, .083, .049)),
            ("thigh" + k, .05, lambda p, a=th: ell(p, a + V(.004, .022, -.13), V(.066, .066, .16))),
            ("shin" + k, .03, lambda p, a=sh, b=ft: cone(p, a, b, .049, .033)),
            ("shin" + k, .04, lambda p, a=sh: ell(p, a + V(0, -.028, -.12), V(.045, .046, .115))),
            ("foot" + k, .022, lambda p, a=ft, s=s: cone(p, a + V(0, -.045, -.04), a + V(.008 * s, .13, -.052), .04, .032)),
            ("foot" + k, .02, lambda p, a=ft: cone(p, a, a + V(0, .01, -.04), .036, .042)),
            ("arm" + k, .04, lambda p, a=ar: ell(p, a, V(.055, .054, .058))),
            ("arm" + k, .03, lambda p, a=ar, b=fo: cone(p, a, b, .044, .034)),
            ("fore" + k, .02, lambda p, a=fo, b=ha: cone(p, a, b, .035, .024)),
            ("fore" + k, .015, lambda p, b=ha: ell(p, b + V(0, .012, -.045), V(.022, .036, .052))),
            ("head", .008, lambda p, s=s: ell(p, V(.077 * s, .005, 1.645), V(.012, .021, .03))),
        ]
    return out


def field(p, parts):
    d = None
    for _, k, f in parts:
        e = f(p)
        if d is None:
            d = e
        else:
            h = np.clip(.5 + .5 * (d - e) / k, 0, 1)
            d = d * (1 - h) + e * h - k * h * (1 - h)
    return d


def cloth(p, d):
    """Loose singlet and shorts, and thicker shoe soles."""
    x, y, z = p.T
    ax = np.abs(x)
    shorts = np.clip(1 - np.maximum(z - 1.03, .66 - z) / .01, 0, 1) * (ax < .22)
    flare = np.clip((.93 - z) / .27, 0, 1)
    top = np.clip(1 - np.maximum(z - 1.44, .98 - z) / .01, 0, 1) * (ax < .165)
    shoe = np.clip((.105 - z) / .01, 0, 1)
    return d - .009 * np.minimum(shorts, 1) * (1 + 2.2 * flare) - .008 * top - .007 * shoe


def body(tris):
    s = .0085
    lo, hi = V(-.36, -.2, -.02), V(.36, .28, 1.8)
    ax = [np.arange(a, b, s) for a, b in zip(lo, hi)]
    shape = [len(a) for a in ax]
    parts = shapes()
    d = np.empty(np.prod(shape))
    g = np.stack(np.meshgrid(*ax, indexing="ij"), -1).reshape(-1, 3)
    for i in range(0, len(g), 400000):
        d[i:i + 400000] = cloth(g[i:i + 400000], field(g[i:i + 400000], parts))
    v, f, _, _ = marching_cubes(d.reshape(shape), 0, spacing=(s, s, s))
    me = bpy.data.meshes.new("body")
    me.from_pydata((v + lo).tolist(), [], f.tolist())
    ob = bpy.data.objects.new("body", me)
    bpy.context.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    m = ob.modifiers.new("smooth", "SMOOTH")
    m.factor, m.iterations = .5, 2
    m = ob.modifiers.new("dec", "DECIMATE")
    m.ratio = tris / len(f)
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    me.calc_loop_triangles()
    v = np.array([p.co for p in me.vertices])
    f = np.array([t.vertices for t in me.loop_triangles])
    return v, f


def weights(v):
    parts = shapes()
    d = {b: np.full(len(v), 9.) for b in BONES}
    for b, _, f in parts:
        d[b] = np.minimum(d[b], f(v))
    D = np.stack([d[b] for b in BONES], 1)
    w = np.exp(-np.maximum(D - D.min(1, keepdims=True), 0) / .016)
    # a limb only blends with its own parent or child
    best = D.argmin(1)
    ok = np.zeros((len(BONES), len(BONES)), bool)
    for i, a in enumerate(BONES):
        for j, b in enumerate(BONES):
            ok[i, j] = i == j or PARENT.get(a) == b or PARENT.get(b) == a
    w *= ok[best]
    return w / w.sum(1, keepdims=True)


def rx(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])


def rz(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])


def ry(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])


def key(t, pts):
    """Periodic smooth interpolation through (phase, degrees) keys."""
    ph = np.array([a for a, _ in pts])
    val = np.array([b for _, b in pts], float)
    P = np.r_[ph - 1, ph, ph + 1]
    W = np.r_[val, val, val]
    i = np.searchsorted(P, t % 1, side="right") - 1
    u = (t % 1 - P[i]) / (P[i + 1] - P[i])
    m0 = (W[i + 1] - W[i - 1]) / (P[i + 1] - P[i - 1]) * (P[i + 1] - P[i])
    m1 = (W[i + 2] - W[i]) / (P[i + 2] - P[i]) * (P[i + 1] - P[i])
    h = (2 * u**3 - 3 * u**2 + 1) * W[i] + (u**3 - 2 * u**2 + u) * m0 + (-2 * u**3 + 3 * u**2) * W[i + 1] + (u**3 - u**2) * m1
    return math.radians(h)


GAIT = dict(  # hip flexion, knee flexion, ankle; phase 0 = foot strike
    run=dict(hip=[(0, 32), (.15, 14), (.36, -16), (.5, -8), (.68, 28), (.85, 42)], knee=[(0, 14), (.13, 38), (.34, 18), (.5, 62), (.66, 100), (.86, 42)],
             foot=[(0, 6), (.14, 14), (.34, -26), (.5, -22), (.8, 4)], arm=34, elbow=92, lean=7, bob=.030, twist=9, side=7),
    walk=dict(hip=[(0, 24), (.3, 2), (.52, -14), (.65, 4), (.85, 26)], knee=[(0, 5), (.14, 18), (.4, 6), (.62, 48), (.74, 60), (.92, 10)],
              foot=[(0, 4), (.1, -4), (.42, 10), (.6, -16), (.8, 2)], arm=20, elbow=28, lean=3, bob=.016, twist=5, side=9),
    idle=dict(hip=[(0, 1), (.5, 2)], knee=[(0, 3), (.5, 4)], foot=[(0, -1), (.5, -2)], arm=2, elbow=14, lean=1, bob=.004, twist=1, side=8),
)


def pose(kind, t):
    g = GAIT[kind]
    R = {b: np.eye(3) for b in BONES}
    s = math.sin(t * math.tau)
    c = math.cos(t * math.tau)
    tw = math.radians(g["twist"])
    R["hip"] = rz(tw * .5 * c) @ rx(-math.radians(g["lean"])) @ ry(math.radians(2.5) * s * (kind != "idle"))
    R["chest"] = rz(-tw * 1.5 * c)
    R["head"] = rz(tw * c) @ rx(math.radians(g["lean"] * .7))
    for k, ph in (("R", 0), ("L", .5)):
        sgn = 1 if k == "R" else -1
        R["thigh" + k] = rx(key(t + ph, g["hip"]) + math.radians(g["lean"]))
        R["shin" + k] = rx(-key(t + ph, g["knee"]))
        R["foot" + k] = rx(key(t + ph, g["foot"]))
        sw = math.radians(g["arm"]) * -math.cos((t + ph) * math.tau - .35)
        R["arm" + k] = ry(-sgn * math.radians(g["side"])) @ rx(sw - math.radians(6 if kind == "run" else 0))
        R["fore" + k] = rz(sgn * math.radians(16 if kind == "run" else 4)) @ rx(math.radians(g["elbow"]) + .35 * max(sw, 0))
    M = {}
    for b in BONES:
        par = PARENT.get(b)
        A = np.eye(4)
        A[:3, :3] = R[b]
        A[:3, 3] = PIVOT[b] - R[b] @ PIVOT[b]
        M[b] = A if par is None else M[par] @ A
    return M


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    meta, blob = dict(lods=[]), b""
    for tris in (5200, 1100):
        v, f = body(tris)
        w = weights(v)
        frames = []
        clips = {}
        for kind, n in (("run", 20), ("walk", 20), ("idle", 8)):
            clips[kind] = [len(frames), n]
            for i in range(n):
                M = np.stack([pose(kind, i / n)[b] for b in BONES])
                A = np.einsum("vb,bij->vij", w, M)
                q = np.einsum("vij,vj->vi", A, np.c_[v, np.ones(len(v))])[:, :3]
                low = q[:, 2].min()
                air = GAIT[kind]["bob"] * (1 - math.cos((i / n * 2 - .28) * math.tau)) * (.9 if kind == "run" else .2)
                q[:, 2] -= low - max(air, 0)
                frames.append(q)
        frames = np.array(frames)
        nrm = np.zeros_like(frames)
        a, b, c = (frames[:, f[:, k]] for k in range(3))
        fn = np.cross(b - a, c - a)
        for k in range(3):
            for fr in range(len(frames)):
                np.add.at(nrm[fr], f[:, k], fn[fr])
        nrm /= np.maximum(np.linalg.norm(nrm, axis=2, keepdims=True), 1e-9)
        # game space: x right, y up, -z forward
        G = lambda q: np.stack([q[..., 0], q[..., 2], -q[..., 1]], -1)
        pos16 = np.round(G(frames) * 10000).astype("<i2")
        nor8 = np.round(G(nrm) * 127).astype("i1")
        rec = dict(verts=len(v), tris=len(f), frames=len(frames), clips=clips, at={})
        rest = np.round(G(v) * 10000).astype("<i2")
        for k, arr in (("pos", pos16), ("nor", nor8), ("index", f.astype("<u2")), ("rest", rest)):
            blob += b"\0" * (-len(blob) % 4)
            rec["at"][k] = len(blob)
            blob += arr.tobytes()
        meta["lods"].append(rec)
        print(tris, len(v), len(f), "height", frames[0][:, 2].max().round(2))
    (ROOT / "public/assets/runner.bin").write_bytes(blob)
    (ROOT / "public/assets/runner.json").write_text(json.dumps(meta))
    print(len(blob))


main()
