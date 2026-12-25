"""Blender: grow the roadside species and export them to public/assets/trees.glb.

Run with the bpy module:  python tools/blender/trees.py
Run foliage.py first: leaf cards index into public/tex/foliage.webp (4 x 5 cells), and ferns, weeds
and grass are scanned CC0 plants by Poly Haven, thinned out here. Vertex colour red is
sky exposure (inner leaves are darker), green marks foliage so the shader can bend it.
"""
import math
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "tools/.cache/polyhaven"
CELLS = ["broad", "broad2", "bamboo", "needle", "larch", "palm", "fern", "silver",
         "broadB", "broad2B", "shrub", "crofton", "grass", "weed", "larchgreen", "leafy",
         "taro", "herb", "frond", "vine"]
ROWS = 5
C = {n: i for i, n in enumerate(CELLS)}


class Tree:
    def __init__(self, name, seed):
        self.name, self.r = name, np.random.default_rng(seed)
        self.v, self.f, self.uv, self.col, self.nrm, self.mat = [], [], [], [], [], []

    def tube(self, pts, radii, sides=7, tint=1.0, vscale=1.2):
        base, along = len(self.v), 0.0
        for k, (p, rad) in enumerate(zip(pts, radii)):
            a, b = pts[max(k - 1, 0)], pts[min(k + 1, len(pts) - 1)]
            d = (b - a).normalized()
            x = d.cross(Vector((0.13, 0.97, 0.2))).normalized()
            y = d.cross(x)
            along += (p - pts[k - 1]).length if k else 0
            for s in range(sides + 1):
                t = s / sides * math.tau
                n = x * math.cos(t) + y * math.sin(t)
                self.v.append(p + n * rad)
                self.nrm.append(n)
                self.uv.append((s / sides * max(1, round(rad * 5)), along / vscale))
                self.col.append((tint, 0.0, 0.0, 1))
        w = sides + 1
        for k in range(len(pts) - 1):
            for s in range(sides):
                q = base + k * w + s
                self.f.append((q, q + 1, q + 1 + w, q + w))
                self.mat.append(0)

    def card(self, p, up, face, size, cell, centre, light, droop=0.0, aspect=1.0, soft=0.75):
        """A bent leaf card rooted at p, growing along up."""
        up, side = up.normalized(), up.cross(face).normalized()
        out = side.cross(up).normalized()
        cu, cv = cell % 4, ROWS - 1 - cell // 4
        base = len(self.v)
        for j in range(3):
            t = j / 2
            c = p + up * size * t - Vector((0, 0, 1)) * droop * size * t * t
            for s in (-1, 1):
                q = c + side * s * size * 0.5 * aspect + out * size * 0.07 * (1 - abs(2 * t - 1))
                self.v.append(q)
                away = (q - centre).normalized() if centre is not None else out
                self.nrm.append((away * soft + out * (1 - soft) + Vector((0, 0, 0.15))).normalized())
                self.uv.append(((cu + 0.5 + s * 0.495) / 4, (cv + 0.004 + t * 0.992) / ROWS))
                self.col.append((light, 1.0, 0.0, 1))
        for j in range(2):
            q = base + j * 2
            self.f.append((q, q + 1, q + 3, q + 2))
            self.mat.append(1)

    def scan(self, source, picks, cell, ratio, scale=1.0, gather=0.0):
        """Scanned plants thinned to a share of their triangles, planted side by side."""
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=str(SRC / source / f"{source}.gltf"))
        new = [o for o in bpy.data.objects if o not in before]
        obs = sorted((o for o in new if o.type == "MESH"), key=lambda o: o.name)
        bpy.context.view_layer.update()
        cu, cv = cell % 4, ROWS - 1 - cell // 4
        for k, i in enumerate(picks):
            ob = obs[i]
            m = ob.modifiers.new("d", "DECIMATE")
            m.ratio = ratio
            me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
            me.calc_loop_triangles()
            p = np.array([ob.matrix_world @ v.co for v in me.vertices]) * scale
            a = k * 2.4
            p[:, :2] += np.array([math.cos(a), math.sin(a)]) * gather * (k > 0) - (p[:, :2].max(0) + p[:, :2].min(0)) / 2
            p[:, 2] -= p[:, 2].min() + .02
            high = p[:, 2].max()
            for t in me.loop_triangles:
                base = len(self.v)
                for v, l in zip(t.vertices, t.loops):
                    uv, n = me.uv_layers[0].data[l].uv, Vector(me.vertices[v].normal)
                    self.v.append(Vector(p[v]))
                    self.nrm.append((n * (1 if n.z > -.1 else -1) + Vector((0, 0, .7))).normalized())
                    self.uv.append(((cu + min(max(uv.x, .003), .997)) / 4, (cv + min(max(uv.y, .003), .997)) / ROWS))
                    self.col.append((min(1, .5 + .55 * p[v][2] / high), 1.0, 0.0, 1))
                self.f.append((base, base + 1, base + 2))
                self.mat.append(1)
        for o in new:
            bpy.data.objects.remove(o)
        return self

    def build(self, mats):
        me = bpy.data.meshes.new(self.name)
        me.from_pydata([tuple(p) for p in self.v], [], self.f)
        for m in mats:
            me.materials.append(m)
        me.polygons.foreach_set("material_index", self.mat)
        me.polygons.foreach_set("use_smooth", [True] * len(self.f))
        li = np.empty(len(me.loops), np.int32)
        me.loops.foreach_get("vertex_index", li)
        me.uv_layers.new(name="UVMap").data.foreach_set("uv", np.array(self.uv, np.float32)[li].ravel())
        ca = me.color_attributes.new("Color", "FLOAT_COLOR", "POINT")
        ca.data.foreach_set("color", np.array(self.col, np.float32).ravel())
        me.normals_split_custom_set_from_vertices([tuple(n) for n in self.nrm])
        ob = bpy.data.objects.new(self.name, me)
        bpy.context.collection.objects.link(ob)
        print(self.name, "tris", sum(len(f) - 2 for f in self.f))
        return ob


def rand_dir(r, flat=1.0):
    a, z = r.random() * math.tau, r.random() * 2 - 1
    q = math.sqrt(1 - z * z)
    return Vector((q * math.cos(a), q * math.sin(a), z * flat)).normalized()


def curve(p, d, length, n, r, wander, lift):
    out = [p.copy()]
    for _ in range(n):
        d = (d + Vector(r.normal(0, wander, 3)) + Vector((0, 0, lift))).normalized()
        out.append(out[-1] + d * length / n)
    return out


def broadleaf(name, seed, height, spread, cells, cards, lobes, size=1.5, trunk=0.22, fork=0.38):
    t = Tree(name, seed)
    r = t.r
    stem = curve(Vector((0, 0, -0.6)), Vector((r.normal(0, .06), r.normal(0, .06), 1)), height * fork + 0.6, 5, r, .06, .05)
    t.tube(stem, [trunk * k for k in (1.5, 1.05, .95, .88, .82, .75)], 8)
    top = stem[-1]
    centre = Vector((top.x, top.y, height * (fork + 1) / 2))
    blobs = []
    for k in range(lobes):
        a = k * 2.4 + r.random() * .6
        q = 0.25 + 0.75 * (k / lobes)
        tip = Vector((top.x + math.cos(a) * spread * (1.05 - .55 * q) * (.55 + .5 * r.random()),
                      top.y + math.sin(a) * spread * (1.05 - .55 * q) * (.55 + .5 * r.random()),
                      height * (fork + (.93 - fork) * q)))
        start = stem[3 + k % 3]
        mid = start.lerp(tip, .5) + Vector((0, 0, -.06 * height)) + Vector(r.normal(0, .15, 3))
        t.tube([start, mid, tip], [trunk * .5, trunk * .3, trunk * .08], 5, .8)
        blobs.append((tip, spread * (.42 + .22 * r.random())))
    for k in range(cards):
        c, rad = blobs[k % lobes]
        d = rand_dir(r)
        d.z = abs(d.z) * .9 - .25 if r.random() < .8 else d.z
        d.normalize()
        p = c + Vector((d.x, d.y, d.z * .72)) * rad * (.45 + .5 * r.random() ** .5)
        out = (p - centre)
        rel = min(1.0, math.hypot(out.x / spread, out.y / spread, out.z / (height * (1 - fork) * .55)))
        light = min(1, .34 + .5 * rel + .22 * max(-.6, (p.z - centre.z) / (height * .4)))
        grow = (d * .7 + out.normalized() * .4 + Vector(r.normal(0, .55, 3))).normalized()
        t.card(p - grow * size * .35, grow, rand_dir(r), size * (.8 + .45 * r.random()), cells[k % len(cells)], centre - Vector((0, 0, height * .12)), light, .15)
    return t


def grown(name, seed, source, height, cells, cards, size, bark, turn=0.0, squeeze=1.0, weld_at=.004):
    """A tree on the skeleton of a scanned one: its real trunk and limbs, thinned out, and a spray of
    leaves wherever the scan carries a tuft."""
    t = Tree(name, seed)
    r = t.r
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(SRC / source / f"{source}.gltf"))
    bpy.context.view_layer.update()
    ob = next(o for o in bpy.data.objects if o not in before and o.type == "MESH")
    me = ob.data
    names = [m.name for m in me.materials]
    n = len(me.polygons)
    mi, vi, start = np.empty(n, np.int32), np.empty(len(me.loops), np.int32), np.empty(n, np.int32)
    me.polygons.foreach_get("material_index", mi), me.loops.foreach_get("vertex_index", vi), me.polygons.foreach_get("loop_start", start)
    co = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get("co", co)
    w = np.array(ob.matrix_world)
    co = co.reshape(-1, 3) @ w[:3, :3].T + w[:3, 3]
    k = height / co[:, 2].max()
    c, q = math.cos(turn), math.sin(turn)
    co = co @ np.array([[c, q, 0], [-q, c, 0], [0, 0, 1]]) * [k * squeeze, k * squeeze, k]
    tri = vi[start[:, None] + np.arange(3)]
    is_leaf = np.array(["leaves" in m for m in names])[mi]
    # limbs: weld, thin out, and wrap in the shared bark by height and angle
    trunk = tri[np.array([("leaves" not in m and "branches" not in m) for m in names])[mi]]
    used, idx = np.unique(trunk, return_inverse=True)
    weld, inv = np.unique(np.round(co[used] / (weld_at * height / 10)).astype(int), axis=0, return_inverse=True)
    pos = np.zeros((len(weld), 3))
    pos[inv.ravel()] = co[used]
    f = inv.ravel()[idx.reshape(-1, 3)]
    f = f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 0] != f[:, 2])]
    f = f[np.unique(np.sort(f, 1), axis=0, return_index=True)[1]]
    m2 = bpy.data.meshes.new("limbs")
    m2.from_pydata(pos.tolist(), [], f.tolist())
    m2.validate()
    o2 = bpy.data.objects.new("limbs", m2)
    bpy.context.collection.objects.link(o2)
    d = o2.modifiers.new("d", "DECIMATE")
    d.ratio = min(1, bark / len(f))
    print(name, "limb triangles", len(f))
    m3 = bpy.data.meshes.new_from_object(o2.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    m3.calc_loop_triangles()
    foot = np.median(pos[pos[:, 2] < height * .02], 0) if (pos[:, 2] < height * .02).any() else np.zeros(3)
    P = np.array([v.co for v in m3.vertices]) - [foot[0], foot[1], .12]
    N = np.array([v.normal for v in m3.vertices])
    ang = np.arctan2(N[:, 1], N[:, 0])
    for v in range(len(P)):
        t.v.append(Vector(P[v])), t.nrm.append(Vector(N[v])), t.col.append((1, 0, 0, 1))
        t.uv.append((ang[v] / math.tau * 3, P[v][2] / 1.6))
    for g in m3.loop_triangles:
        a = [ang[v] for v in g.vertices]
        if max(a) - min(a) < math.pi:
            t.f.append(tuple(g.vertices))
        else:  # across the seam of the bark
            base = len(t.v)
            for v in g.vertices:
                t.v.append(Vector(P[v])), t.nrm.append(Vector(N[v])), t.col.append((1, 0, 0, 1))
                t.uv.append(((ang[v] + (math.tau if ang[v] < 0 else 0)) / math.tau * 3, P[v][2] / 1.6))
            t.f.append((base, base + 1, base + 2))
        t.mat.append(0)
    # leaf tufts: one spray per occupied cell, fullest first
    L = co[tri[is_leaf]].mean(1) - [foot[0], foot[1], .12]
    lo_cell, hi_cell = size * .1, size * 1.2
    for _ in range(12):
        g = (lo_cell + hi_cell) / 2
        cell, inv, cnt = np.unique(np.floor(L / g).astype(int), axis=0, return_inverse=True, return_counts=True)
        full = cnt > .12 * np.median(cnt)
        if full.sum() > cards:
            lo_cell = g
        else:
            hi_cell = g
    tuft = np.stack([np.bincount(inv.ravel(), L[:, a]) / cnt for a in range(3)], 1)[full]
    centre = tuft.mean(0)
    print(name, "tufts", len(tuft), "cell", round(g, 2))
    for i, p in enumerate(tuft):
        v = tuft - p
        dist = np.linalg.norm(v, axis=1) + 1e-6
        near = dist < size * 2.6
        cover = ((v[:, 2] / dist > .35) & near).sum() / max(1, near.sum() * .33)  # how much of the crown hangs above it
        out = -(v[near] / dist[near, None]).sum(0)
        out = Vector(out / (np.linalg.norm(out) + 1e-6)) * .8 + Vector(p - centre).normalized() * .5 + Vector((0, 0, .25))
        light = float(np.clip(1.05 - .62 * cover, .30, 1))
        up = (out + Vector(r.normal(0, .5, 3))).normalized()
        t.card(Vector(p) - up * size * .45, up, rand_dir(r), size * (.8 + .4 * r.random()), cells[i % len(cells)], Vector(centre - [0, 0, height * .1]), light, .15)
    for o in list(bpy.data.objects):
        if o not in before:
            bpy.data.objects.remove(o)
    return t


def bamboo(name, seed):
    t = Tree(name, seed)
    r = t.r
    for _ in range(11):
        a, q = r.random() * math.tau, r.random() ** .5 * 1.1
        lean = Vector((math.cos(a), math.sin(a), 0))
        p, h = lean * q + Vector((0, 0, -.4)), 9 + 4 * r.random()
        pts = [p + Vector((0, 0, h * k / 7)) + lean * (2.6 + r.random()) * (k / 7) ** 2.6 for k in range(8)]
        t.tube(pts, [.055 - .0055 * k for k in range(8)], 5, 1.0, .5)
        for k in range(20):
            u = .30 + .70 * (k + r.random()) / 20
            i = min(int(u * 7), 6)
            c = pts[i].lerp(pts[i + 1], u * 7 - i)
            d = (rand_dir(r, .3) + lean * .5 + Vector((0, 0, .1))).normalized()
            t.card(c, d, rand_dir(r), 1.1 + .5 * r.random(), 2, Vector((0, 0, h * .5)), min(1, .4 + .6 * u), .35)
    return t


def palm(name, seed):
    t = Tree(name, seed)
    r = t.r
    h = 9.5
    stem = curve(Vector((0, 0, -.4)), Vector((.02, .01, 1)), h, 7, r, .015, .03)
    t.tube(stem, [.13, .09, .085, .082, .08, .078, .075, .09], 8, 1.15, .45)
    t.tube([stem[-1], stem[-1] + Vector((0, 0, .9))], [.1, .06], 7, .9)
    top = stem[-1] + Vector((0, 0, .8))
    for k in range(13):
        a, e = k * 2.4, -.05 + 1.2 * (k / 13)
        d = Vector((math.cos(a) * math.cos(e), math.sin(a) * math.cos(e), math.sin(e)))
        t.card(top, d, Vector((0, 0, 1)).cross(d) + d * .01, 2.5 + .4 * r.random(), 5, top - Vector((0, 0, 1.2)), .75 + .25 * k / 13, .62 - .36 * k / 13, .5)
        t.card(top, d, Vector((0, 0, 1)), 2.5, 5, top - Vector((0, 0, 1.2)), .8, .62 - .36 * k / 13, .5)
    return t


def conifer(name, seed, h, cells, width, start, whorls):
    t = Tree(name, seed)
    r = t.r
    t.tube([Vector((0, 0, -.5)), Vector((0, 0, h * .3)), Vector((0, 0, h * .7)), Vector((0, 0, h))], [.26, .19, .1, .02], 7)
    for k in range(whorls):
        u = k / (whorls - 1)
        z = h * (start + (1 - start) * u ** .95) - .3
        w = width * (1 - u) ** .75 + .45
        n = 8 if u < .8 else 5
        for j in range(n):
            a = j / n * math.tau + k * 1.1 + r.normal(0, .15)
            d = Vector((math.cos(a), math.sin(a), .12 + .5 * u + r.normal(0, .08)))
            face = Vector((0, 0, 1)).cross(d) * (.35 + r.normal(0, .3)) + Vector((0, 0, 1))
            t.card(Vector((0, 0, z)), d, face, w * (.8 + .4 * r.random()), cells[int(r.integers(len(cells)))], Vector((0, 0, z - w * .5)), .55 + .45 * u, .16 + .2 * r.random(), .9, .6)
    return t


def tuft(name, seed, cell, n, size, spread, droop=.1):
    t = Tree(name, seed)
    r = t.r
    for k in range(n):
        a = k / n * math.pi + r.normal(0, .15)
        lean = Vector((r.normal(0, .18), r.normal(0, .18), 1))
        p = Vector((r.normal(0, spread), r.normal(0, spread), -.05))
        t.card(p, lean, Vector((math.cos(a), math.sin(a), 0)), size * (.8 + .4 * r.random()), cell, Vector((0, 0, -size * .8)), .92, droop)
    return t


def bush(name, seed, cells):
    t = Tree(name, seed)
    r = t.r
    for k in range(46):
        d = rand_dir(r)
        d.z = abs(d.z) + .1
        d.normalize()
        p = Vector((d.x * .8, d.y * .8, d.z * .55)) * r.random() ** .5
        t.card(p, d + Vector(r.normal(0, .3, 3)), rand_dir(r), .62 + .3 * r.random(), cells[k % len(cells)], Vector((0, 0, -.4)), .45 + .5 * d.z, .1)
    return t


def thicket(name, seed):
    """The tangle at the foot of the forest: shrubs, creepers and fern grown into one another."""
    t = Tree(name, seed)
    r = t.r
    for k in range(74):
        a, h = r.random() * math.tau, r.random() ** .8
        q = Vector((math.cos(a) * 1.25 * (1 - .45 * h), math.sin(a) * 1.25 * (1 - .45 * h), 2.1 * h + .1))
        out = Vector((math.cos(a), math.sin(a), .35 + .6 * h))
        kind = r.random()
        if kind < .34:
            t.card(q + Vector((0, 0, .45)), Vector((r.normal(0, .15), r.normal(0, .15), -1)) + out * .25, out, 1.0 + .3 * r.random(), C["vine"], Vector((0, 0, .5)), .5 + .5 * h, 0, .95, .5)
        elif kind < .50:
            t.card(q - out * .2, out + Vector((0, 0, .2)), Vector((0, 0, 1)), .85 + .3 * r.random(), C["frond"], Vector((0, 0, .3)), .55 + .45 * h, .38, .8, .5)
        else:
            t.card(q - out * .3, out + Vector(r.normal(0, .45, 3)), rand_dir(r), .85 + .35 * r.random(), [C["broad"], C["leafy"], C["broad2B"], C["broadB"]][k % 4], Vector((0, 0, .4)), .42 + .55 * h, .1)
    return t


def fronds(name, seed):
    """A clump of scrambling fern arching out of a bank."""
    t = Tree(name, seed)
    r = t.r
    for k in range(17):
        a, e = k * 2.4 + r.normal(0, .2), .25 + .95 * r.random()
        d = Vector((math.cos(a) * math.cos(e), math.sin(a) * math.cos(e), math.sin(e)))
        t.card(Vector((d.x * .06, d.y * .06, 0)), d, Vector((0, 0, 1)).cross(d) * r.normal(0, .5) + Vector((0, 0, 1)), 1.0 + .45 * r.random(), C["frond"], Vector((0, 0, -.6)), .6 + .4 * math.sin(e), .5 - .2 * e, .86, .5)
    return t


def taro(name, seed):
    t = Tree(name, seed)
    r = t.r
    for k in range(9):
        a, e = k * 2.4 + r.normal(0, .3), .75 + .6 * r.random()
        d = Vector((math.cos(a) * math.cos(e), math.sin(a) * math.cos(e), math.sin(e)))
        L = .75 + .75 * r.random()
        tip = d * L + Vector((d.x, d.y, 0)) * .15
        t.tube([Vector((0, 0, -.05)), d * L * .5, tip], [.022, .016, .010], 5, 1.0)
        up = Vector((d.x, d.y, -.25 - .5 * r.random()))
        t.card(tip, up, Vector((0, 0, 1)), .62 + .38 * r.random(), C["taro"], Vector((0, 0, -.5)), .72 + .28 * r.random(), .12, 1.0, .35)
    return t


def drape(name, seed):
    """Creeper falling over the lip of a wall; the wall runs along x and faces -y."""
    t = Tree(name, seed)
    r = t.r
    for k in range(9):
        x = -1.3 + 2.6 * k / 8 + r.normal(0, .08)
        t.card(Vector((x, .10, .22)), Vector((r.normal(0, .10), -.10 - .06 * r.random(), -1)), Vector((0, -1, .1)), .8 + .75 * r.random(), C["vine"], None, .8 + .2 * r.random(), 0, .8)
    for k in range(9):
        x = -1.35 + 2.7 * r.random()
        d = Vector((r.normal(0, .5), -1, .55 + .4 * r.random()))
        t.card(Vector((x, .3, .1)), d, Vector((0, 0, 1)), .75 + .35 * r.random(), C["frond"], None, .9, .75, .8)
    return t


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mats = []
    for n in ("bark", "leaf"):
        m = bpy.data.materials.new(n)
        mats.append(m)
    kinds = [
        grown("camphor", 1, "jacaranda_tree", 17.5, [C["broad2"], C["broad2B"], C["broad"]], 460, 1.75, 1500, 0, .72, .035),
        broadleaf("fig", 2, 9.5, 4.6, [C["leafy"], C["broad"], C["broad"]], 340, 9, 1.35, .24, .3),
        grown("laurel", 3, "tree_small_02", 13.5, [C["broad"], C["broadB"], C["leafy"]], 420, 1.6, 1100, 1),
        broadleaf("young", 4, 6.2, 2.5, [C["broad2B"], C["broad"]], 170, 6, 1.05, .1, .34),
        bamboo("bamboo", 5),
        palm("betel", 6),
        conifer("cedar", 7, 16, [C["needle"]], 3.0, .2, 26),
        conifer("cypress", 8, 12, [C["larch"], C["larchgreen"], C["larchgreen"]], 2.4, .14, 25),
        bush("bush", 9, [C["broad"], C["leafy"], C["broad2B"]]),
        Tree("fern", 10).scan("fern_02", [1, 2], C["fern"], .30, 1.35, .35),
        thicket("thicket", 15), fronds("fronds", 16), taro("taro", 17), drape("drape", 18),
        tuft("silver", 11, C["silver"], 5, 1.9, .14),
        tuft("crofton", 12, C["crofton"], 7, .75, .16, .05),
        Tree("weed", 13).scan("weed_plant_02", [0, 1, 2], C["weed"], .10, 1.7, .22),
        Tree("grass", 14).scan("grass_medium_01", [3, 4, 5], C["grass"], .16, 1.5, .16),
    ]
    for k in kinds:
        k.build(mats)
    out = ROOT / "public" / "assets" / "trees.glb"
    bpy.ops.export_scene.gltf(filepath=str(out), export_format="GLB", export_yup=True, export_vertex_color="ACTIVE",
                              export_all_vertex_colors=True, export_materials="EXPORT", export_animations=False)
    print(out, out.stat().st_size)


main()
