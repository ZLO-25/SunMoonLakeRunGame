"""Eight runners from CC0 MakeHuman bodies, with running kit, moved by motion capture.

Writes public/assets/people.bin + people.json (meshes, three levels of detail, and one skinning
matrix per bone, frame and person) and public/tex/people/*.webp (skin, hair and shoe layers).
Motion: CMU Graphics Lab Motion Capture Database takes, read from the npm package `ara3d`.
Run after fetch_data.py:  python tools/people.py
"""
import base64
import json
import math
import re
import sys
from concurrent.futures import ProcessPoolExecutor
from multiprocessing import get_context
from pathlib import Path

import bpy
import numpy as np
from PIL import Image, ImageFilter
from scipy.spatial import cKDTree

import mh
import people_light

ROOT = Path(__file__).resolve().parents[1]
OUT, TEX = ROOT / "public/assets", ROOT / "public/tex/people"
SKIN, TOP, BOTTOM, SHOE, HAIR, CAP, LENS, EYE, BROW, TIGHTS = range(10)
DM = .1  # MakeHuman works in decimetres

BONES = ["Hips", "Spine", "Spine1", "Spine2", "Neck", "Head"] + [s + b for s in ("Left", "Right") for b in ("Shoulder", "Arm", "ForeArm", "Hand", "UpLeg", "Leg", "Foot", "Toe")]
PARENT = dict(Spine="Hips", Spine1="Spine", Spine2="Spine1", Neck="Spine2", Head="Neck")
HEAD = dict(Hips="root", Spine="spine05", Spine1="spine03", Spine2="spine02", Neck="neck01", Head="head")
FROM = {"root": "Hips", "pelvis": "Hips", "spine05": "Spine", "spine04": "Spine", "spine03": "Spine1", "spine02": "Spine2", "spine01": "Spine2", "breast": "Spine2",
        "neck01": "Neck", "neck02": "Neck", "neck03": "Neck", "clavicle": "Shoulder", "shoulder01": "Shoulder", "upperarm01": "Arm", "upperarm02": "Arm",
        "lowerarm01": "ForeArm", "lowerarm02": "ForeArm", "wrist": "Hand", "metacarpal": "Hand", "finger": "Hand", "upperleg01": "UpLeg", "upperleg02": "UpLeg",
        "lowerleg01": "Leg", "lowerleg02": "Leg", "foot": "Foot", "toe": "Toe"}
for S, k in (("Left", "L"), ("Right", "R")):
    PARENT.update({S + "Shoulder": "Spine2", S + "Arm": S + "Shoulder", S + "ForeArm": S + "Arm", S + "Hand": S + "ForeArm", S + "UpLeg": "Hips", S + "Leg": S + "UpLeg", S + "Foot": S + "Leg", S + "Toe": S + "Foot"})
    HEAD.update({S + b: f"{j}.{k}" for b, j in dict(Shoulder="clavicle", Arm="upperarm01", ForeArm="lowerarm01", Hand="wrist", UpLeg="upperleg01", Leg="lowerleg01", Foot="foot", Toe="toe2-1").items()})


def bone_map():
    m = np.zeros((len(mh.base()["bones"]), len(BONES)))
    for i, b in enumerate(mh.base()["bones"]):
        stem, _, side = b["name"].partition(".")
        to = next((v for k, v in FROM.items() if stem.startswith(k)), "Head")
        side = {"L": "Left", "R": "Right"}.get(side, "")
        m[i, BONES.index(side + to if side + to in BONES else to)] = 1
    return m


BM = bone_map()


# ---------- meshes ----------
class Part:
    """Triangles with everything stored per vertex: position, uv, weights; one zone and texture layer."""

    def __init__(self, v, f, uv, W, zone, layer=0):
        self.v, self.f, self.uv, self.W, self.zone, self.layer = np.asarray(v, float), np.asarray(f, int), np.asarray(uv, float), np.asarray(W, float), zone, layer

    def normals(self):
        # weld seams so shading runs across them
        _, inv = np.unique(np.round(self.v, 4), axis=0, return_inverse=True)
        inv = inv.ravel()
        a, b, c = (self.v[self.f[:, k]] for k in range(3))
        fn, n = np.cross(b - a, c - a), np.zeros((inv.max() + 1, 3))
        for k in range(3):
            np.add.at(n, inv[self.f[:, k]], fn)
        n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
        return n[inv]

    def clip(self, s):
        """Keep the side where the per-vertex value s is positive, cutting triangles cleanly."""
        ALL, F, add, n = np.c_[self.v, self.uv, self.W], [], [], len(self.v)
        made = {}

        def cut(i, j):
            k = (min(i, j), max(i, j))
            if k not in made:
                t = s[i] / (s[i] - s[j])
                add.append(ALL[i] * (1 - t) + ALL[j] * t)
                made[k] = n + len(add) - 1
            return made[k]
        for t in self.f:
            pos = s[t] > 0
            if pos.all():
                F.append(t)
                continue
            if not pos.any():
                continue
            poly = []
            for q in range(3):
                i, j = t[q], t[(q + 1) % 3]
                if s[i] > 0:
                    poly.append(i)
                if (s[i] > 0) != (s[j] > 0):
                    poly.append(cut(i, j))
            F += [[poly[0], poly[q], poly[q + 1]] for q in range(1, len(poly) - 1)]
        A = np.r_[ALL, np.array(add)] if add else ALL
        return Part(A[:, :3], np.array(F).reshape(-1, 3), A[:, 3:5], A[:, 5:], self.zone, self.layer).tidy()

    def tidy(self):
        used, inv = np.unique(self.f, return_inverse=True)
        return Part(self.v[used], inv.reshape(-1, 3), self.uv[used], self.W[used], self.zone, self.layer)

    def smooth(self, n, k=.5, pin=None):
        _, inv = np.unique(np.round(self.v, 4), axis=0, return_inverse=True)
        inv = inv.ravel()
        m = inv.max() + 1
        p = np.zeros((m, 3))
        p[inv] = self.v
        e = np.unique(np.sort(np.r_[self.f[:, [0, 1]], self.f[:, [1, 2]], self.f[:, [2, 0]]], 1), axis=0)
        e = np.unique(np.sort(inv[e], 1), axis=0)
        deg = np.bincount(e.ravel(), minlength=m)[:, None]
        for _ in range(n):
            s = np.zeros_like(p)
            np.add.at(s, e[:, 0], p[e[:, 1]])
            np.add.at(s, e[:, 1], p[e[:, 0]])
            q = p + (s / np.maximum(deg, 1) - p) * k
            if pin is not None:
                q[inv[pin]] = p[inv[pin]]
            p = q
        self.v = p[inv]
        return self


def tris(f):
    t = np.r_[f[:, [0, 1, 2]], f[:, [0, 2, 3]]]
    return t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]


def split(v, f, uv, ft, W, zone, layer):
    """MakeHuman keeps uv corners apart from vertices; pair them up."""
    key = np.stack([f.ravel(), ft.ravel()], 1)
    u, inv = np.unique(key, axis=0, return_inverse=True)
    W = W / np.maximum(W.sum(1, keepdims=True), 1e-9)
    return Part(v[u[:, 0]], tris(inv.reshape(-1, 4)), uv[u[:, 1]], W[u[:, 0]], zone, layer).tidy()


def proxy(name, v, zone, layer, keep=None):
    p = mh.fit(name, v)
    f, ft = p["f"], p["ft"]
    if keep is not None:
        k = keep(p["v"])[f].all(1)
        f, ft = f[k], ft[k]
    return split(p["v"], f, p["uv"], ft, p["W"] @ BM, zone, layer), p["hide"]


def component(v, f, seed):
    """Vertices joined to the vertex nearest seed."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    r, c = f[:, :3].ravel(), f[:, 1:].ravel()
    lab = connected_components(coo_matrix((np.ones(len(r)), (r, c)), (len(v), len(v))), False)[1]
    return lab == lab[np.linalg.norm(v - seed, axis=1).argmin()]


def J(v, bone, side=""):
    return mh.joint(v, HEAD[bone] + "____head")


def sheet(fn, nu, nv, W, zone):
    u, w = np.meshgrid(np.linspace(0, 1, nu), np.linspace(0, 1, nv))
    p = np.array([fn(a, b) for a, b in zip(u.ravel(), w.ravel())])
    i = np.array([a + b * nu for b in range(nv - 1) for a in range(nu - 1)])
    f = np.r_[np.c_[i, i + 1, i + nu + 1], np.c_[i, i + nu + 1, i + nu]]
    return Part(p, f, np.c_[u.ravel(), w.ravel()], np.tile(W, (len(p), 1)), zone)


def loose_fist(v):
    """Bend the fingers the way runners hold them; the source body stands with them spread."""
    b, v = mh.base(), v.copy()
    names = [q["name"] for q in b["bones"]]
    for side in "LR":
        at = lambda n: mh.joint(v0, f"{n}.{side}____head")
        v0 = v.copy()
        wrist = at("wrist")
        palm = np.cross(at("finger2-1") - wrist, at("finger5-1") - wrist) * (1 if side == "L" else -1)
        for n in range(1, 6):
            M, spread = np.eye(4), (3 - n) * 3.
            for k, bend in ((1, 58 if n > 1 else 16), (2, 72 if n > 1 else 26), (3, 42 if n > 1 else 34)):
                name = f"finger{n}-{k}"
                o, tip = at(name), mh.joint(v0, f"{name}.{side}____tail")
                axis = np.cross(tip - o, palm)
                if (np.cross(axis, tip - o) @ palm) < 0:
                    axis = -axis
                R = rot(axis, bend)
                if k == 1:
                    R = rot(palm, spread * (1 if side == "L" else -1)) @ R
                T = np.eye(4)
                T[:3, :3], T[:3, 3] = R, o - R @ o
                M = M @ T
                w = b["W"][:, names.index(f"{name}.{side}")][:, None]
                v += w * (np.c_[v0, np.ones(len(v0))] @ M[:3].T - v0)
    return v


def one(bone):
    return np.eye(len(BONES))[BONES.index(bone)]


def dress(v, top, bottom, hair, skin, hair_layer, shoe_layer, eye_layer, female):
    b = mh.base()
    n_body = b["f"].max() + 1
    parts, hide = [], np.zeros(len(v), bool)
    waist, knee, hip, neck = J(v, "Spine")[1], J(v, "LeftLeg"), J(v, "LeftUpLeg"), J(v, "Neck")
    shoulder = J(v, "LeftArm")

    # shirt: a real fitted T-shirt; a singlet is the same shirt cut along the shoulder seam
    name = "outfit_female_casualsuit01" if female else "outfit_male_casualsuit04"
    p = mh.fit(name, v)
    chest = component(p["v"], p["f"], J(v, "Spine2") + [0, 0, 1.2])
    shirt, h = proxy(name, v, TOP, 0, lambda q: chest)
    out = shirt.normals()
    low = np.clip((waist + 1.2 - shirt.v[:, 1]) / 2.2, 0, 1)
    shirt.v += out * (.045 + (.24 if female else .17) * low[:, None])
    shirt.v[:, 1] -= 1.15 * low ** 1.5  # long enough to stay over the waistband at full stride
    shirt.smooth(3, .5)
    arm = sum(shirt.W[:, BONES.index(s + "Arm")] for s in ("Left", "Right"))
    if top == "singlet":
        lift = np.clip((shirt.v[:, 1] - shoulder[1] + .5) / .6, 0, 1)
        edge = .62 if female else .72
        shirt = shirt.clip(np.minimum(.30 - arm, (shoulder[0] * edge - np.abs(shirt.v[:, 0])) * lift + (1 - lift)))
    upper = v[:, 1] > waist - .35
    edge = np.sort(np.r_[shirt.f[:, [0, 1]], shirt.f[:, [1, 2]], shirt.f[:, [2, 0]]], 1)
    weld = np.unique(np.round(shirt.v, 4), axis=0, return_inverse=True)[1].ravel()
    e, times = np.unique(np.sort(weld[edge], 1), axis=0, return_counts=True)
    hem = shirt.v[np.isin(weld, e[times == 1])]
    near, rim = cKDTree(shirt.v).query(v)[0], cKDTree(hem).query(v)[0]
    covered = (near < .55) & (rim > near + (.2 if top == "singlet" else .3))
    hide |= upper & covered
    parts.append(shirt)

    # shorts: trousers cut above the knee and let out; tights: leggings to the ankle
    cut = knee[1] + (hip[1] - knee[1]) * (.66 if female else .50)
    if bottom == "tights":
        name = "outfit_female_sportsuit01"
        p = mh.fit(name, v)
        legs = component(p["v"], p["f"], knee + [0, 0, .5])
        low_part, h = proxy(name, v, TIGHTS, 0, lambda q: legs)
        low_part.v += low_part.normals() * .03
        cut = J(v, "LeftFoot")[1] + .45
        low_part = low_part.clip(low_part.v[:, 1] - cut)
        parts.append(low_part)
        hide[h] |= ((v[:, 1] < waist + .3) & (v[:, 1] > cut + .35))[h]
    name = "outfit_male_casualsuit04"
    p = mh.fit(name, v)
    legs = component(p["v"], p["f"], knee + [0, 0, .5])
    low_part, h = proxy(name, v, BOTTOM, 0, lambda q: legs)
    if bottom == "tights":
        cut = knee[1] + (hip[1] - knee[1]) * .74
    low_part = low_part.clip(low_part.v[:, 1] - cut)
    low_part.smooth(5, .5)
    t = np.clip((hip[1] - .1 - low_part.v[:, 1]) / (hip[1] - cut), 0, 1)[:, None]
    side = np.sign(low_part.v[:, :1])
    k = np.clip((hip[1] - low_part.v[:, 1:2]) / (hip[1] - knee[1]), 0, 1)
    axis = np.c_[side * (hip[0] + (knee[0] - hip[0]) * k), low_part.v[:, 1:2], hip[2] + (knee[2] - hip[2]) * k]
    away = low_part.v - axis
    away /= np.maximum(np.linalg.norm(away, axis=1, keepdims=True), 1e-6)
    away[:, 0] = np.where(away[:, 0] * side[:, 0] < 0, away[:, 0] * .3, away[:, 0])  # room, but not between the legs
    low_part.v += away * (.07 + .26 * t ** 1.3)
    parts.append(low_part)
    if bottom != "tights":
        hide[h] |= ((v[:, 1] < waist + .3) & (v[:, 1] > cut + .55))[h]

    shoe, h = proxy("shoes_shoes05", v, SHOE, shoe_layer)
    hide[h] = True
    parts.append(shoe)

    f = b["f"]
    keep = ~hide[f].all(1) & (f < n_body).all(1)
    body = split(v, f[keep], b["uv"], b["ft"][keep], b["W"] @ BM, SKIN, skin)
    parts.append(body)

    for name, zone, layer in (("eyes_low-poly", EYE, eye_layer), ("eyebrows_eyebrow0%s" % ("12" if female else "01"), BROW, eye_layer + (2 if female else 1))):
        parts.append(proxy(name, v, zone, layer)[0])
    parts.append(proxy("hair_" + hair, v, HAIR, hair_layer)[0])

    # cap: the scalp above a tilted line, let out over the hair, with a curved visor
    eye, W = (v[13606:13614].mean(0) + v[13614:13622].mean(0)) / 2, one("Head")
    head = v[:n_body][(b["W"] @ BM)[:n_body, BONES.index("Head")] > .8]
    top_y, back, front = head[:, 1].max(), head[:, 2].min(), head[head[:, 1] > eye[1] + .45][:, 2].max()
    mid = (back + front) / 2
    whole = split(v, f, b["uv"], b["ft"], b["W"] @ BM, CAP, 0)
    line = eye[1] + .36 - (mid + .9 - whole.v[:, 2]) * .16
    on = (whole.W[:, BONES.index("Head")] > .8) & (whole.v[:, 1] > eye[1] - .4)
    cap = whole.clip(np.where(on, whole.v[:, 1] - line, -1.))
    cap = Part(cap.v, cap.f, cap.uv, np.tile(W, (len(cap.v), 1)), CAP)
    cap.v += cap.normals() * .13
    cap.smooth(3)
    c0, wide = np.array([0, 0, mid]), np.abs(cap.v[:, 0]).max()
    long = cap.v[:, 2].max() - mid

    def visor(a, r):
        th = (a - .5) * 2.35
        reach = .72 * max(math.cos(th * .95), 0) ** .55
        y = eye[1] + .41 + .16 * (long * math.cos(th) - .9) * .5
        return c0 + [wide * .985 * math.sin(th) * (1 + .04 * r), y - .10 * r - .13 * math.sin(th) ** 2 * (1 + r), long * .99 * math.cos(th) + reach * r]
    parts += [cap, sheet(visor, 15, 4, W, CAP)]

    face = v[:n_body][(np.abs(v[:n_body, 1] - eye[1]) < .12) & (v[:n_body, 2] > eye[2] - .9)]
    half = np.abs(face[:, 0]).max()

    def lens(a, r):
        th = (a - .5) * 2.75
        dip = .075 * math.exp(-(th / .12) ** 2) * (r < .5)
        h = max(.155 - .13 * max(abs(th) - .55, 0) ** 1.2, .035) - .05 * math.exp(-(th / .13) ** 2)
        near = max(0, abs(math.sin(th))) ** 2.2
        return np.array([half * 1.05 * math.sin(th), eye[1] + .06 + (r - .5) * 2 * h + dip, eye[2] + .47 - near * 1.05])
    parts.append(sheet(lens, 21, 3, W, LENS))

    return [q for q in parts if len(q.f)]


def thin(part, ratio):
    """Blender's edge-collapse, then normals and weights taken from the full mesh."""
    n = part.normals()
    if ratio >= 1:
        return part, n
    _, first, inv = np.unique(np.round(part.v, 4), axis=0, return_index=True, return_inverse=True)
    inv = inv.ravel()
    f = inv[part.f]
    ok = (f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 0] != f[:, 2])
    me = bpy.data.meshes.new("m")
    me.from_pydata(part.v[first].tolist(), [], f[ok].tolist())
    lay = me.uv_layers.new()
    lay.data.foreach_set("uv", part.uv[part.f[ok].ravel()].ravel()) if len(me.loops) == ok.sum() * 3 else None
    ob = bpy.data.objects.new("m", me)
    bpy.context.scene.collection.objects.link(ob)
    m = ob.modifiers.new("d", "DECIMATE")
    m.ratio = ratio
    out = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    out.calc_loop_triangles()
    v = np.array([p.co for p in out.vertices])
    loops = np.array([t.loops for t in out.loop_triangles])
    vi = np.array([l.vertex_index for l in out.loops])
    uv = np.zeros(len(out.loops) * 2)
    out.uv_layers[0].data.foreach_get("uv", uv)
    key = np.c_[vi, np.round(uv.reshape(-1, 2) * 4096)].astype(int)
    u, ix, iv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    q = Part(v[vi[ix]], iv.ravel()[loops], uv.reshape(-1, 2)[ix], part.W[cKDTree(part.v).query(v[vi[ix]])[1]], part.zone, part.layer)
    near = cKDTree(part.v).query(q.v)[1]
    bpy.data.objects.remove(ob)
    own = q.normals()
    nn = n[near]
    nn[(own * nn).sum(1) < 0] = own[(own * nn).sum(1) < 0]
    return q, nn


# ---------- motion ----------
def quat(q):
    x, y, z, w = np.moveaxis(q / np.linalg.norm(q, axis=-1, keepdims=True), -1, 0)
    return np.stack([1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
                     2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)], -1).reshape(*x.shape, 3, 3)


def rot(axis, deg):
    a = np.array(axis, float)
    return quat(np.r_[a / np.linalg.norm(a) * math.sin(math.radians(deg) / 2), math.cos(math.radians(deg) / 2)])


def align(a, b):
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b)
    return quat(np.r_[np.cross(a, b), 1 + a @ b])


def take(name):
    """One captured loop: world rotation of every bone, per frame, from a reference pose."""
    s = (mh.DATA.parents[2] / "ara3d/package/dist/index.js").read_text()
    s = s[re.search(name + r":\{duration:[\d.]+,loop:!0,travel:\[[^\]]*\],frames:", s).start():]
    names = re.findall(r"`(\w+)`", s[:s.index("]", s.index("bones:["))])
    raw = lambda k: np.frombuffer(base64.b64decode(re.search(k + r":`([^`]*)`", s).group(1)), "<i2").astype(float)
    q = raw("rot").reshape(-1, len(names), 4)
    q /= np.linalg.norm(q, axis=-1, keepdims=True)
    hips = raw("hips").reshape(-1, 3) / 1e4
    dirs = {k: np.array([float(x) for x in d.split(",")]) for k, d in re.findall(r"(\w+):\[([-\d.,e]+)\]", re.search(r"dir:\{(.*?)\}", s).group(1))}
    return dict(names=names, q=q[:-1], hips=hips[:-1], dirs=dirs)


def resample(q, n, amp=1.):
    """n even frames of the loop; amp < 1 pulls every joint towards its average, for an easier stride."""
    F = len(q)
    x = np.arange(n) / n * F
    i, t = x.astype(int), (x % 1)[:, None, None]
    a, b = q[i % F], q[(i + 1) % F].copy()
    b[(a * b).sum(-1) < 0] *= -1
    out = a * (1 - t) + b * t
    if amp < 1:
        ref = q[:1].repeat(F, 0)
        m = (q * np.sign((q * ref).sum(-1, keepdims=True))).mean(0)[None]
        out = out * np.sign((out * m).sum(-1, keepdims=True))
        out = m * (1 - amp) + out * amp
    return out / np.linalg.norm(out, axis=-1, keepdims=True)


STAND = {"LeftUpLeg": rot([0, 0, 1], -17), "LeftLeg": rot([0, 0, 1], -17), "RightUpLeg": rot([0, 0, 1], 17), "RightLeg": rot([0, 0, 1], 17)}


def posed(kind, t):
    """Volunteers: standing, holding out a cup, clapping. Same reference pose as the captured takes."""
    s = math.sin(t * math.tau)
    R = {b: np.eye(3) for b in BONES}
    R.update(STAND)
    lean = rot([0, 0, 1], 1.6 * s)
    for b in ("Spine", "Spine1", "Spine2", "Neck", "Head"):
        R[b] = lean
    down = lambda side, out, fwd, bend, turn=0: (rot([1, 0, 0], -fwd) @ rot([0, 0, 1], -side * (90 - out)), rot([0, 1, 0], -side * turn) @ rot([1, 0, 0], -fwd - bend) @ rot([0, 0, 1], -side * (90 - out * .6)))
    A = {"Left": down(1, 9, 2, 12), "Right": down(-1, 9, 2, 12)}
    if kind == "offer":
        A["Right"] = down(-1, 14, 48 + 5 * s, 38, 8)
        R["Head"] = rot([0, 1, 0], 14 * s) @ rot([1, 0, 0], 6)
    if kind == "cheer":
        c = abs(math.sin(t * math.tau * 3))
        A = {"Left": down(1, 20, 34, 82, 30 + 16 * c), "Right": down(-1, 20, 34, 82, 30 + 16 * c)}
        R["Head"] = rot([0, 1, 0], 10 * s)
    for S, (a, f) in A.items():
        R[S + "Arm"], R[S + "ForeArm"], R[S + "Hand"], R[S + "Shoulder"] = a, f, f, np.eye(3)
    return R


def motions():
    run, walk = take("run"), take("walk")
    clips, frames = {}, []
    for name, src, n, amp in (("run", run, 24, 1.), ("jog", run, 24, .80), ("walk", walk, 24, 1.)):
        q = quat(resample(src["q"], n, amp))
        hip = src["hips"][(np.arange(n) / n * len(src["hips"])).astype(int)]
        clips[name] = [len(frames), n]
        for i in range(n):
            R = dict(zip(src["names"], q[i]))
            for S in ("Left", "Right"):
                pitch = math.degrees(math.asin(np.clip(-(R[S + "Foot"] @ [0, 0, 1])[1], -1, 1)))
                R[S + "Toe"] = R[S + "Foot"] @ rot([1, 0, 0], -np.clip(pitch, 0, 38))
            frames.append((R, hip[i] * [1, 1, 0], "ground" if name == "walk" else "run"))
    for name in ("stand", "offer", "cheer"):
        clips[name] = [len(frames), 12]
        frames += [(posed(name, i / 12), np.zeros(3), "ground") for i in range(12)]
    return clips, frames, run["dirs"]


def skeleton(v, parts, frames, dirs):
    """3x4 matrices [frame][bone] that carry the rest shape to each frame, in metres."""
    P = {b: J(v, b) * DM for b in BONES}
    A = {}
    for b in BONES:
        A[b] = np.eye(3)
        nxt = {"Arm": "ForeArm", "ForeArm": "Hand", "UpLeg": "Leg", "Leg": "Foot"}
        S, stem = ("Left", b[4:]) if b.startswith("Left") else ("Right", b[5:]) if b.startswith("Right") else ("", b)
        if stem in nxt:
            A[b] = align(P[S + nxt[stem]] - P[b], dirs[b])
        elif stem == "Hand":
            A[b] = align(P[b] - P[S + "ForeArm"], dirs[b])
    sole = np.concatenate([p.v for p in parts if p.zone == SHOE]) * DM
    Ws = np.concatenate([p.W for p in parts if p.zone == SHOE])
    out, lows = [], []
    for R, hip, _ in frames:
        M, at = {}, {}
        for b in BONES:
            par = PARENT.get(b)
            G = (R[b] if b in R else R[par] if par in R else np.eye(3)) @ A[b]
            M[b] = G
            at[b] = P[b] + hip * [1, 0, 0] if par is None else at[par] + M[par] @ (P[b] - P[par])
        m = np.stack([np.c_[M[b], at[b] - M[b] @ P[b]] for b in BONES])
        y = np.einsum("nb,bj,nj->n", Ws, m[:, 1], np.c_[sole, np.ones(len(sole))])
        out.append(m)
        lows.append(np.sort(y)[:6].mean())
    out, lows, kind = np.array(out), np.array(lows), np.array([k for *_, k in frames])
    hy = np.array([h[1] for _, h, _ in frames])
    lift = -lows  # stand on whichever foot is lower
    air = kind == "run"
    for i in np.unique(np.where(air)[0] // 24):  # running has a flight phase: follow the captured hips
        k = np.arange(i * 24, i * 24 + 24)
        path = hy[k] * P["Hips"][1] / 1.0754
        lift[k] = np.maximum(-lows[k], path + np.median((-lows[k] - path)[np.argsort(path)[:8]]))
    out[:, :, 1, 3] += lift[:, None]
    return out


TALL = [1.72, 1.69, 1.79, 1.67, 1.61, 1.57, 1.66, 1.56]
PEOPLE = [  # gender, age, muscle, weight, height, asian, top, bottom, hair, skin, extra face targets
    (1, .50, .62, .30, .56, 1.0, "singlet", "shorts", "short02", "young_asian_male", {}),
    (1, .62, .55, .48, .46, .95, "tee", "shorts", "short01", "middleage_asian_male", {"nose/nose-scale-horiz-incr": .4}),
    (1, .53, .74, .52, .64, .85, "tee", "shorts", "short04", "young_asian_male", {"chin/chin-width-incr": .5}),
    (1, .72, .46, .64, .42, 1.0, "tee", "shorts", "short01", "middleage_asian_male", {"cheek/l-cheek-volume-incr": .4, "cheek/r-cheek-volume-incr": .4}),
    (0, .50, .55, .34, .52, 1.0, "singlet", "shorts", "ponytail01", "young_asian_female", {}),
    (0, .58, .52, .44, .46, .95, "tee", "tights", "rehmanpolanski_hair_bun_brown", "young_asian_female", {"nose/nose-scale-horiz-incr": .3}),
    (0, .54, .60, .40, .62, .80, "tee", "shorts", "ponytail01", "young_asian_female", {"chin/chin-width-decr": .4}),
    (0, .70, .46, .56, .40, 1.0, "tee", "tights", "rehmanpolanski_hair_bun_brown", "middleage_asian_female", {}),
]
SKINS = ["young_asian_male", "middleage_asian_male", "young_asian_female", "middleage_asian_female"]
HAIRS = ["short02", "short01", "short04", "ponytail01", "rehmanpolanski_hair_bun_brown"]
LAYERS = [f"skin_{s}" for s in SKINS] + [f"hair_{h}" for h in HAIRS] + ["shoe", "eye", "brow_01", "brow_12"]


def textures():
    TEX.mkdir(parents=True, exist_ok=True)
    T = mh.DATA / "textures"
    for old in TEX.glob("*"):
        old.unlink()
    for i, n in enumerate(LAYERS):
        kind, _, rest = n.partition("_")
        if kind == "skin":
            im = Image.open(T / f"{n}.jpg").convert("RGB")
        elif kind == "hair":
            im = Image.open(T / f"{n}_dye.png").convert("RGBA")
            # spread the strands' colour outwards so mip levels do not pick up a white rim
            a = im.getchannel("A")
            flat = Image.composite(im.convert("RGB"), Image.new("RGB", im.size, (150,) * 3), a.point(lambda x: 255 if x > 40 else 0))
            im = Image.composite(im.convert("RGB"), flat.filter(ImageFilter.GaussianBlur(8)), a.point(lambda x: 255 if x > 40 else 0)).convert("RGBA")
            im.putalpha(a)
        elif kind == "shoe":
            im = Image.open(T / "outfit_shoes05.jpg").convert("L")
            box = tuple(int(c * im.width) for c in (.42, .47, .58, .56))  # plain tongue, no emblem
            im.paste(im.crop(box).filter(ImageFilter.GaussianBlur(im.width // 40)), box)
            im = im.point(lambda x: min(255, int(x * 1.15))).convert("RGB")
        elif kind == "eye":
            im = Image.open(T / "eyes_darkbrown.png").convert("RGB")
        else:
            im = Image.new("RGBA", (1024, 1024), (30, 22, 18, 0))
            im.putalpha(Image.open(T / f"eyebrows_eyebrow0{rest}.png").convert("RGBA").getchannel("A").resize((1024, 1024)))
        im.resize((1024, 1024), Image.LANCZOS).save(TEX / f"{i:02d}.webp", quality=84, method=6)


def build(job):
    """One person: record, the arrays of each level of detail, and bone matrices."""
    (g, age, mus, wei, hei, asian, top, bottom, hair, skin, extra), tall = job
    bpy.ops.wm.read_factory_settings(use_empty=True)
    clips, frames, dirs = motions()
    targets = mh.pack("targets.pack")[0]["targets"]
    v = mh.person(g, age, mus, wei, hei, asian, .55, [(k, w) for k, w in extra.items() if k in targets])
    body = v[:mh.base()["f"].max() + 1, 1]
    v = v * (tall / DM / (body.max() - body.min()))
    v[:, 1] += .22 - v[:len(body), 1].min()  # soles on the ground
    v = loose_fist(v)
    parts = dress(v, top, bottom, hair, SKINS.index(skin), len(SKINS) + HAIRS.index(hair), LAYERS.index("shoe"), LAYERS.index("eye"), g < .5)
    M = skeleton(v, parts, frames, dirs)
    eye_y = (v[13606:13622, 1].mean())
    skull = v[:13380][(mh.base()["W"] @ BM)[:13380, BONES.index("Head")] > .8]
    mid = (skull[:, 2].min() + skull[skull[:, 1] > eye_y + .45][:, 2].max()) / 2
    rec = dict(female=g < .5, tall=tall, bib=round(float((J(v, "Spine2")[1] - (.55 if g < .5 else .35)) * DM), 4), cap=[round(float((eye_y + .36 - (mid + .9) * .16) * DM), 4), .16], lods=[])
    for lod, budget in enumerate(({SKIN: 7500, TOP: 2600, BOTTOM: 1300, TIGHTS: 700, SHOE: 1400, HAIR: 2600, CAP: 420, LENS: 90, EYE: 170, BROW: 90},
                                  {SKIN: 2600, TOP: 1200, BOTTOM: 600, TIGHTS: 460, SHOE: 1000, HAIR: 1300, CAP: 420, LENS: 60},
                                  {SKIN: 420, TOP: 200, BOTTOM: 130, TIGHTS: 80, SHOE: 150, HAIR: 150, CAP: 70})):
        V, N, U, B, WW, Z, F, n = [], [], [], [], [], [], [], 0
        for zone in range(10):
            same = [p for p in parts if p.zone == zone]
            total = sum(len(p.f) for p in same)
            if not total or zone not in budget:
                continue
            for p in same:
                q, nn = thin(p, min(1, budget[zone] / total))
                if not len(q.f):
                    continue
                ix = np.argsort(-q.W, 1)[:, :4]
                w = np.take_along_axis(q.W, ix, 1)
                w = w / w.sum(1, keepdims=True)
                w8 = np.floor(w * 255).astype(int)
                w8[:, 0] += 255 - w8.sum(1)
                V.append(q.v * DM), N.append(nn), U.append(q.uv), B.append(ix), WW.append(w8)
                Z.append(np.tile([zone, q.layer], (len(q.v), 1)))
                F.append(q.f + n)
                n += len(q.v)
        V, N, U, B, WW, Z, F = map(np.concatenate, (V, N, U, B, WW, Z, F))
        assert n < 65536
        rec["lods"].append(dict(verts=n, tris=len(F), pos=np.round(V * 1e4).astype("<i2"), nor=np.round(N * 127).astype("i1"), uv=np.round(np.clip(U, 0, 1) * 65535).astype("<u2"),
                                bone=B.astype("u1"), weight=WW.astype("u1"), zone=Z.astype("u1"), index=F.astype("<u2")))
    return rec, M


def main():
    TEX.mkdir(parents=True, exist_ok=True)
    clips, frames, _ = motions()
    meta, blob = dict(bones=len(BONES), frames=len(frames), clips=clips, layers=len(LAYERS), people=[]), bytearray()

    def put(a):
        while len(blob) % 4:
            blob.append(0)
        at = len(blob)
        blob.extend(a.tobytes())
        return at
    with ProcessPoolExecutor(4, get_context("fork")) as pool:
        done = list(pool.map(build, zip(PEOPLE, TALL)))
    for rec, _ in done:
        for lod in rec["lods"]:
            lod.update({k: put(a) for k, a in lod.items() if isinstance(a, np.ndarray)})
        meta["people"].append(rec)
        print(rec["tall"], [l["tris"] for l in rec["lods"]])
    meta["matrices"] = put(np.array([M for _, M in done]).astype("<f4"))
    (OUT / "people.bin").write_bytes(blob)
    (OUT / "people.json").write_text(json.dumps(meta))
    print("bytes", len(blob), "clips", clips)
    people_light.main()
    if "--no-textures" not in sys.argv:
        textures()


if __name__ == "__main__":
    main()
