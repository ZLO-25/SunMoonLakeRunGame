"""Blender: photograph sprays of real leaves into public/tex/foliage.webp and foliage_n.webp.

Broad leaves, undergrowth and grass come from scanned CC0 plants by Poly Haven; conifer sprays,
palm fronds and silvergrass are modelled here needle by needle. Every cell is lit by an even white
sky, so it stores leaf colour with the shade leaves cast on each other. Cells whose source mesh is
used directly in the game (fern, shrub, weeds, grass) hold that plant's own texture instead.
Run after fetch_data.py:  python tools/blender/foliage.py [cell names]
"""
import math
import sys
from pathlib import Path

import bpy
import numpy as np
from PIL import Image, ImageFilter
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

ROOT = Path(__file__).resolve().parents[2]
SRC, WORK, OUT = ROOT / "tools/.cache/polyhaven", ROOT / "tools/.cache/foliage", ROOT / "public/tex"
CELL, GRID, ROWS = 768, 4, 5
CELLS = ["broad", "broad2", "bamboo", "needle", "larch", "palm", "fern", "silver",
         "broadB", "broad2B", "shrub", "crofton", "grass", "weed", "larchgreen", "leafy",
         "taro", "herb", "frond", "vine"]
TEXTURE_LIGHT = np.array([1.0, 1.04, .86])
LEAFY = {"broad", "broadB", "broad2", "broad2B", "leafy"}
TEXTURE = {"fern": "fern_02", "shrub": "shrub_02", "grass": "grass_medium_01", "weed": "weed_plant_02", "herb": "anthurium_botany_01"}


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def load(name):
    """All triangles of a scanned plant: corner positions, corner uvs, material index, images."""
    bpy.ops.import_scene.gltf(filepath=str(SRC / name / f"{name}.gltf"))
    P, T, M, names, at = [], [], [], [], {}
    for ob in [o for o in bpy.data.objects if o.type == "MESH"]:
        me = ob.data
        me.calc_loop_triangles()
        n = len(me.loop_triangles)
        lo, vi, mi = np.empty(n * 3, np.int32), np.empty(len(me.loops), np.int32), np.empty(n, np.int32)
        me.loop_triangles.foreach_get("loops", lo)
        me.loop_triangles.foreach_get("material_index", mi)
        me.loops.foreach_get("vertex_index", vi)
        co, uv = np.empty(len(me.vertices) * 3, np.float32), np.empty(len(me.loops) * 2, np.float32)
        me.vertices.foreach_get("co", co)
        me.uv_layers[0].data.foreach_get("uv", uv)
        w = np.array(ob.matrix_world)
        co = co.reshape(-1, 3) @ w[:3, :3].T + w[:3, 3]
        slot = []
        for m in me.materials:
            if m.name not in at:
                at[m.name] = len(names)
                names.append(m.name)
            slot.append(at[m.name])
        P.append(co[vi[lo]].reshape(-1, 3, 3)), T.append(uv.reshape(-1, 2)[lo].reshape(-1, 3, 2)), M.append(np.array(slot)[mi])
        ob["_"] = 0
    return np.concatenate(P), np.concatenate(T), np.concatenate(M), names


def whole_leaves(P, inside):
    """Grow or drop a selection of triangles so that no leaf is cut in half."""
    q = np.unique(np.round(P.reshape(-1, 3) * 2e4).astype(np.int64), axis=0, return_inverse=True)[1].reshape(-1, 3)
    n = q.max() + 1
    lab = connected_components(coo_matrix((np.ones(len(q) * 2), (np.r_[q[:, 0], q[:, 1]], np.r_[q[:, 1], q[:, 2]])), (n, n)), False)[1][q[:, 0]]
    share = np.bincount(lab, inside) / np.maximum(np.bincount(lab), 1)
    return share[lab] > .5


def mesh(name, P, T, mats, mi, col=None):
    me = bpy.data.meshes.new(name)
    n = len(P)
    me.from_pydata(P.reshape(-1, 3).tolist(), [], np.arange(n * 3).reshape(-1, 3).tolist())
    me.uv_layers.new().data.foreach_set("uv", np.asarray(T, np.float32).ravel())
    if col is not None:
        c = np.ones((n * 3, 4), np.float32)
        c[:, :3] = np.repeat(col, 3, 0)
        me.color_attributes.new("Color", "FLOAT_COLOR", "POINT").data.foreach_set("color", c.ravel())
    for m in mats:
        me.materials.append(m)
    me.polygons.foreach_set("material_index", np.asarray(mi, np.int32))
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def plain(translucent=.35):
    m = bpy.data.materials.new("plain")
    m.use_nodes = True
    N, L = m.node_tree.nodes, m.node_tree.links
    N.clear()
    a, d, t, x, o = (N.new("ShaderNode" + k) for k in ("VertexColor", "BsdfDiffuse", "BsdfTranslucent", "MixShader", "OutputMaterial"))
    a.layer_name, x.inputs[0].default_value = "Color", translucent
    for s in (d, t):
        L.new(a.outputs[0], s.inputs[0])
    L.new(d.outputs[0], x.inputs[1]), L.new(t.outputs[0], x.inputs[2]), L.new(x.outputs[0], o.inputs[0])
    return m


def shoot(name, frame):
    """Orthographic portrait from -y; frame = (centre x, bottom z, width). Colour, then normals."""
    sc = bpy.context.scene
    sc.render.engine, sc.cycles.samples, sc.cycles.use_denoising = "CYCLES", 40, False
    sc.cycles.transparent_max_bounces, sc.cycles.max_bounces = 16, 5
    sc.render.film_transparent, sc.view_settings.view_transform = True, "Standard"
    sc.render.resolution_x = sc.render.resolution_y = CELL
    sc.render.image_settings.file_format, sc.render.image_settings.color_mode = "PNG", "RGBA"
    w = bpy.data.worlds.new("w")
    sc.world, w.use_nodes = w, True
    w.node_tree.nodes["Background"].inputs[0].default_value = (1, 1, 1, 1)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    sc.collection.objects.link(cam)
    sc.camera, cam.data.type, cam.data.ortho_scale = cam, "ORTHO", frame[2]
    cam.location, cam.rotation_euler = (frame[0], -30, frame[1] + frame[2] / 2), (math.pi / 2, 0, 0)
    sc.render.filepath = str(WORK / f"{name}.png")
    bpy.ops.render.render(write_still=True)
    # normals: swap every material for one that shows its facing, keeping the leaf cut-outs
    for m in bpy.data.materials:
        if not m.use_nodes or not m.users:
            continue
        N, L = m.node_tree.nodes, m.node_tree.links
        out = next(n for n in N if n.type == "OUTPUT_MATERIAL")
        g, ma, e = N.new("ShaderNodeNewGeometry"), N.new("ShaderNodeVectorMath"), N.new("ShaderNodeEmission")
        ma.operation, ma.inputs[1].default_value, ma.inputs[2].default_value = "MULTIPLY_ADD", (.5, .5, .5), (.5, .5, .5)
        L.new(g.outputs["Normal"], ma.inputs[0]), L.new(ma.outputs[0], e.inputs[0])
        bsdf = next((n for n in N if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf and bsdf.inputs["Alpha"].is_linked:
            t, x = N.new("ShaderNodeBsdfTransparent"), N.new("ShaderNodeMixShader")
            L.new(bsdf.inputs["Alpha"].links[0].from_socket, x.inputs[0]), L.new(t.outputs[0], x.inputs[1]), L.new(e.outputs[0], x.inputs[2])
            L.new(x.outputs[0], out.inputs[0])
        else:
            L.new(e.outputs[0], out.inputs[0])
    sc.view_settings.view_transform, sc.cycles.samples = "Raw", 12
    sc.render.filepath = str(WORK / f"{name}_n.png")
    bpy.ops.render.render(write_still=True)


def crop(name, source, spots, radius):
    """Leafy pieces of a scanned tree's crown laid over each other; spots are fractions of its bounding box."""
    reset()
    P, T, M, names = load(source)
    lo, hi = P.min((0, 1)), P.max((0, 1))
    leaf = np.array(["leaves" in n for n in names])[M]
    P, T, M = P[leaf], T[leaf], M[leaf]
    out = []
    for k, at in enumerate(spots):
        c, s = math.cos(k * 1.9), math.sin(k * 1.9)
        Q = (P - (lo + (hi - lo) * np.array(at))) @ np.array([[c, s, 0], [-s, c, 0], [0, 0, 1]])
        d = np.linalg.norm(Q.mean(1) / [1, .8, 1], axis=1)
        near = d < radius * 1.2
        keep = whole_leaves(Q[near], d[near] < radius * .96)
        out.append((Q[near][keep], T[near][keep], M[near][keep]))
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    P, T, M = (np.concatenate(q) for q in zip(*out))
    print(name, "triangles", len(P))
    mesh(name, P, T, [bpy.data.materials[n] for n in names], M)
    shoot(name, (0, -radius, radius * 2))


def plant(name, source, pick):
    """One plant from a row of them."""
    reset()
    P, T, M, names = load(source)
    x = np.sort(np.unique(np.round(P[..., 0], 3)))
    cuts = [x[0] - 1, *((x[1:] + x[:-1]) / 2)[np.diff(x) > .008], x[-1] + 1]
    mid = P[..., 0].mean(1)
    keep = (mid > cuts[pick]) & (mid < cuts[pick + 1])
    print(name, "plants", len(cuts) - 1, "triangles", keep.sum())
    P, T, M = P[keep], T[keep], M[keep]
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    mesh(name, P, T, [bpy.data.materials[n] for n in names], M)
    lo, hi = P.min((0, 1)), P.max((0, 1))
    shoot(name, ((lo[0] + hi[0]) / 2, lo[2], max(hi[0] - lo[0], hi[2] - lo[2]) * 1.02))


# ---------- modelled sprays ----------
def blades(root, tip, face, width, rows=2, droop=0.0, taper=(1, .75, 0)):
    """Thin leaves from root to tip as strips of triangles: (n,3) arrays in, triangles out."""
    n, along = len(root), tip - root
    side = np.cross(along, face)
    side *= (np.asarray(width).reshape(-1, 1) / 2) / np.maximum(np.linalg.norm(side, axis=1, keepdims=True), 1e-9)
    k = np.linspace(0, 1, rows + 1)
    sag = np.zeros((n, 3))
    sag[:, 2] = -np.linalg.norm(along, axis=1) * droop
    mid = [root + along * u + sag * u * u for u in k]
    wide = np.interp(k, np.linspace(0, 1, len(taper)), taper)
    out = []
    for j in range(rows):
        a, b, c, d = mid[j] - side * wide[j], mid[j] + side * wide[j], mid[j + 1] + side * wide[j + 1], mid[j + 1] - side * wide[j + 1]
        out += [np.stack([a, b, c], 1), np.stack([a, c, d], 1)]
    return np.concatenate(out), 2 * rows


def model(name, parts, frame):
    reset()
    P = np.concatenate([p for p, _ in parts])
    C = np.concatenate([c for _, c in parts])
    print(name, "triangles", len(P))
    mesh(name, P, np.zeros((len(P), 3, 2)), [plain()], np.zeros(len(P)), np.clip(C, 0, 1))
    shoot(name, frame)


def tint(r, n, a, b, spread=.12):
    t = r.random((n, 1))
    return (np.array(a) * (1 - t) + np.array(b) * t) * (1 + r.normal(0, spread, (n, 1)))


def spray(name, seed, flat, needle, step, cols, twig=(.09, .05, .03)):
    """A conifer bough one metre long: side shoots, shoots on those, needles on every shoot."""
    r = np.random.default_rng(seed)
    parts, stems = [], []
    shoots = []
    n1 = 44
    for i in range(n1):
        u = (i + .5) / n1
        s = -1 if i % 2 else 1
        L = .47 * (1 - u) ** .7 * (.8 + .3 * r.random()) * min(1, .5 + u * 4) + .05
        a = math.radians(58 - 22 * u + r.normal(0, 5))
        root = np.array([.012 * math.sin(u * 7), r.normal(0, .015), u * .92])
        d = np.array([s * math.sin(a), r.normal(0, .16), math.cos(a)])
        stems.append((root, root + d * L, .004))
        m = max(3, int(L / .024))
        for j in range(m):
            v = (j + .6) / m
            q = root + d * L * v + np.array([0, 0, -.10 * L * v * v])
            t = -1 if j % 2 else 1
            b = math.radians(48 + r.normal(0, 8))
            ax = np.array([d[2], 0, -d[0]]) * t
            e = d * math.cos(b) + ax * math.sin(b) + np.array([0, r.normal(0, .28), -.08])
            e /= np.linalg.norm(e)
            shoots.append((q, e, .105 * (1 - .55 * v) * (.75 + .5 * r.random())))
    shoots.append((np.array([0, 0, .9]), np.array([0, 0, 1.]), .1))
    stems.append((np.array([0, 0, 0.]), np.array([.0, 0, .93]), .012))
    for q, e, L in shoots:
        stems.append((q, q + e * L, .0012))
        n = max(4, int(L / step))
        v = (np.arange(n) + .5) / n
        for s in (-1, 1):
            p = q + e * L * v[:, None]
            if flat:  # two ranks, like a feather
                sd = np.cross(e, [0, 1, 0])
                out = sd * s + e * .55 + r.normal(0, .12, (n, 3))
            else:  # all round the shoot
                out = r.normal(0, 1, (n, 3))
                out -= (out @ e)[:, None] * e
                out = out / np.linalg.norm(out, axis=1, keepdims=True) * .75 + e * .8
            out /= np.linalg.norm(out, axis=1, keepdims=True)
            ln = 1.15 * needle * (1 - .55 * np.abs(v - .45) * 1.4) * (.85 + .3 * r.random(n))
            P, k = blades(p, p + out * ln[:, None], np.tile([0, -1., .2], (n, 1)) + r.normal(0, .35, (n, 3)), np.full(n, .0042), 1, taper=(1, .6))
            parts.append((P, np.tile(tint(r, n, *cols), (k, 1))))
    a, b, w = np.array([s[0] for s in stems]), np.array([s[1] for s in stems]), np.array([s[2] for s in stems])
    P, k = blades(a, b, np.tile([0, -1., 0], (len(a), 1)), w, 1, taper=(1, .4))
    parts.append((P, np.tile(np.array(twig), (len(P), 1))))
    model(name, parts, (0, 0, 1.03))


def bamboo():
    """Side branches of a bamboo culm: hanging lance-shaped leaves in tufts of five to seven."""
    r = np.random.default_rng(12)
    parts = []
    for i in range(30):
        a = math.radians(r.uniform(-72, 72))
        L = .30 + .55 * r.random()
        d = np.array([math.sin(a), r.normal(0, .3), math.cos(a) + .1])
        S, _ = blades(np.zeros((1, 3)), (d * L)[None], np.array([[0, -1., 0]]), [.004], 5, .25, (1, .5))
        parts.append((S, np.tile([.20, .21, .06], (len(S), 1))))
        for v in np.linspace(.3, 1, 8):
            q = d * L * v + np.array([0, 0, -L * .25 * v * v])
            m = r.integers(4, 7)
            e = np.stack([d[0] + r.normal(0, .75, m), r.normal(0, .6, m), d[2] * .4 + r.normal(-.25, .45, m)], 1)
            e /= np.linalg.norm(e, axis=1, keepdims=True)
            P, k = blades(np.tile(q, (m, 1)), q + e * (.10 + .09 * r.random((m, 1))), np.stack([r.normal(0, .6, m), np.full(m, -1.), r.normal(.3, .5, m)], 1), .013 + .008 * r.random(m), 4, .22, (.35, 1, .85, .5, 0))
            c = tint(r, m, (.10, .17, .03), (.22, .27, .06))
            old = r.random(m) < .06
            c[old] = (.42, .34, .13)
            parts.append((P, np.tile(c, (k, 1))))
    model("bamboo", parts, (0, 0, 1.0))


def palm():
    r = np.random.default_rng(3)
    n = 62
    u = np.linspace(.08, .99, n)
    axis = lambda t: np.stack([np.zeros_like(t), -.10 * t ** 2, t], 1)
    parts = []
    for s in (-1, 1):
        L = .42 * np.sin(np.clip(u * 1.05 + .16, 0, 1) * math.pi) ** .55 * (.92 + .12 * r.random(n)) + .03
        a = np.radians(62 - 34 * u + r.normal(0, 3, n))
        d = np.stack([s * np.sin(a), r.normal(-.12, .08, n), np.cos(a)], 1)
        root = axis(u)
        for fold in (-1, 1):  # each leaflet is folded along its rib
            P, k = blades(root, root + d * L[:, None], np.tile([fold * .9, -1., 0], (n, 1)), np.full(n, .024), 5, .16, (.5, 1, .95, .8, .45, 0))
            parts.append((P, np.tile(tint(r, n, (.055, .13, .025), (.10, .19, .04)) * (1 if fold > 0 else .85), (k, 1))))
    t = np.linspace(0, .97, 12)
    P, _ = blades(axis(t[:-1]), axis(t[1:]), np.tile([0, -1., 0], (11, 1)), .016 - .012 * t[:-1], 1, taper=(1, 1))
    parts.append((P, np.tile([.20, .23, .07], (len(P), 1))))
    model("palm", parts, (0, 0, 1.0))


def silver():
    """Miscanthus in early November: arching blades, some already straw, and silky plumes."""
    r = np.random.default_rng(8)
    n = 150
    a, out = r.random(n) * math.tau, r.random(n) ** .6
    root = np.stack([np.cos(a) * .06, np.sin(a) * .06, np.zeros(n)], 1)
    ln = .5 + .42 * r.random(n)
    d = np.stack([np.cos(a) * out * .75, np.sin(a) * out * .4, np.ones(n)], 1)
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    face = np.stack([np.cos(a) * .4, np.full(n, -1.), r.normal(0, .2, n)], 1)
    P, k = blades(root, root + d * ln[:, None], face, .009 + .005 * r.random(n), 7, .10 + .5 * out.mean() * .5, (.7, 1, 1, .95, .85, .65, .4, 0))
    c = tint(r, n, (.085, .13, .03), (.17, .19, .055))
    dry = r.random(n) < .13
    c[dry] = tint(r, dry.sum(), (.26, .21, .10), (.34, .28, .14))
    parts = [(P, np.tile(c, (k, 1)))]
    for _ in range(9):
        x, top = r.normal(0, .15), .78 + .2 * r.random()
        lean = np.array([x * 1.2, r.normal(0, .05), top])
        S, _ = blades(np.zeros((1, 3)), lean[None], np.array([[0, -1., 0]]), [.005], 6, taper=(1, .6))
        parts.append((S, np.tile([.34, .30, .13], (len(S), 1))))
        bend = np.sign(x + 1e-6)
        for q in range(17):  # silky racemes
            u = q / 16
            base = lean * (.80 + .20 * u)
            w = np.array([(r.normal(0, .5) + bend * .45), r.normal(0, .3), 1.1]) * (.115 - .05 * u)
            m = 85
            v = r.random(m) ** .8
            p = base + w * v[:, None] + np.stack([bend * .02 * v ** 2, 0 * v, -.02 * v ** 2], 1)
            hair = r.normal(0, 1, (m, 3)) * .5 + w / np.linalg.norm(w)
            hair = hair / np.linalg.norm(hair, axis=1, keepdims=True) * (.010 + .009 * r.random((m, 1)))
            H, k = blades(p, p + hair, np.tile([0, -1., 0], (m, 1)), np.full(m, .0013), 1, taper=(1, .5))
            parts.append((H, np.tile(tint(r, m, (.40, .33, .26), (.60, .53, .44), .06), (k, 1))))
    model("silver", parts, (0, 0, 1.03))


def frond():
    """A metre of forked scrambling fern, the kind that hangs over every cut bank."""
    r = np.random.default_rng(21)
    parts = []
    axis = lambda t: np.stack([.03 * np.sin(t * 5), -.12 * t ** 2, t], 1)
    n = 30
    for s in (-1, 1):
        u = np.linspace(.10, .985, n) + (.012 if s > 0 else 0)
        root = axis(u)
        L = .44 * np.sin(np.clip(u * .93 + .10, 0, 1) * math.pi) ** .7 + .02
        a = np.radians(74 - 30 * u + r.normal(0, 3, n))
        d = np.stack([s * np.sin(a), r.normal(-.10, .10, n), np.cos(a)], 1)
        for q, e, w in zip(root, d, L):
            m = max(5, int(w / .0105))
            v = (np.arange(m) + .5) / m
            p = q + e * w * v[:, None] + np.array([0, 0, -.10 * w]) * v[:, None] ** 2
            base = tint(r, 1, (.075, .15, .025), (.15, .22, .04), .10)
            for t in (-1, 1):  # comb of narrow lobes
                side = np.cross(e, [0, -1., 0]) * t
                ln = .034 * np.sin(np.clip(v * .9 + .14, 0, 1) * math.pi) ** .6 + .004
                P, k = blades(p, p + (side * .95 + e * .35 + r.normal(0, .06, (m, 3))) * ln[:, None], np.tile([0, -1., .1], (m, 1)), np.full(m, .0098), 1, taper=(1, .55))
                parts.append((P, np.tile(base * (1 + r.normal(0, .08, (m, 1))), (k, 1))))
            S, _ = blades(q[None], (q + e * w * .97)[None], np.array([[0, -1., 0]]), [.0035], 2, taper=(1, .7, .3))
            parts.append((S, np.tile([.16, .16, .04], (len(S), 1))))
    t = np.linspace(0, .98, 14)
    P, _ = blades(axis(t[:-1]), axis(t[1:]), np.tile([0, -1., 0], (13, 1)), .012 - .009 * t[:-1], 1, taper=(1, 1))
    parts.append((P, np.tile([.17, .12, .05], (len(P), 1))))
    model("frond", parts, (0, 0, 1.0))


def taro():
    """One leaf of giant taro: an arrow-shaped heart, puckered between pale ribs."""
    nu, nv = 330, 141
    u, v = np.meshgrid(np.linspace(0, 1, nu), np.linspace(-1, 1, nv), indexing="ij")
    wide = .47 * np.interp(u, [0, .06, .16, .30, .45, .65, .85, .95, 1], [.30, .62, .88, 1, .96, .74, .36, .14, 0])
    lobe = .16 * np.abs(v) ** 1.5 * np.interp(u, [0, .3], [1, 0]) - .10 * np.exp(-(v * 5) ** 2) * np.interp(u, [0, .12], [-1, 0])
    wave = 1 + .03 * np.sin(u * 46)
    rib = (u - np.abs(v) * .34 * np.where(u < .2, -.4, 1)) * 11
    f = np.abs(rib % 1 - .5) * 2  # 1 on a side rib, 0 between two
    x, y = v * wide * wave, .035 * (1 - f) * np.minimum(1, np.abs(v) * 4) * -1 + .12 * np.abs(v) ** 1.6 * wide
    P = np.stack([x, y, .10 + .88 * u - lobe], -1)
    a, b, c, d = P[:-1, :-1], P[1:, :-1], P[1:, 1:], P[:-1, 1:]
    T = np.concatenate([np.stack([a, b, c], 2).reshape(-1, 3, 3), np.stack([a, c, d], 2).reshape(-1, 3, 3)])
    pale = np.clip(np.maximum((f - .90) * 11, (.035 - np.abs(v)) * 40), 0, 1)
    col = np.array([.060, .135, .022]) * (1 - pale[..., None]) + np.array([.17, .25, .07]) * pale[..., None]
    col = (col * (1 + .12 * np.sin(u * 9 + v * 3))[..., None])[:-1, :-1].reshape(-1, 3)
    S, _ = blades(np.array([[0, .02, 0.]]), np.array([[0, .0, .2]]), np.array([[0, -1., 0]]), [.022], 2, taper=(1, .9, .7))
    model("taro", [(T, np.tile(col, (2, 1))), (S, np.tile([.15, .20, .06], (len(S), 1)))], (0, 0, 1.0))


def vine():
    """A curtain of heart-shaped creeper leaves on thin stems, thinning towards the bottom edge."""
    r = np.random.default_rng(33)
    parts = []
    n = 620
    x, z = r.uniform(-.47, .47, n), 1 - r.random(n) ** .85 * .98
    keep = r.random(n) < np.clip((z + .12) * 1.5, .15, 1) * np.clip((.5 - np.abs(x)) * 9, .1, 1)
    x, z = x[keep], z[keep]
    n = len(x)
    q = np.stack([x, r.uniform(-.09, .09, n), z], 1)
    size = .055 + .055 * r.random(n)
    a = r.normal(0, .8, n)
    d = np.stack([np.sin(a), r.normal(-.45, .25, n), -np.cos(a)], 1)
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    face = np.stack([r.normal(0, .45, n), np.full(n, -1.), r.normal(.5, .35, n)], 1)
    c = tint(r, n, (.06, .13, .025), (.17, .25, .05), .12)
    old = r.random(n) < .05
    c[old] = (.34, .27, .08)
    for fold in (-1, 1):
        P, k = blades(q, q + d * size[:, None], face + np.array([.35 * fold, 0, 0]), size * .92, 5, .12, (.45, 1, .96, .72, .36, 0))
        parts.append((P, np.tile(c * (1 if fold > 0 else .86), (k, 1))))
    for _ in range(26):
        t = np.linspace(0, 1, 9)
        x0 = r.uniform(-.42, .42)
        p = np.stack([x0 + .05 * np.sin(t * 6 + x0 * 9), .02 + 0 * t, 1 - t * r.uniform(.5, 1)], 1)
        P, _ = blades(p[:-1], p[1:], np.tile([0, -1., 0], (8, 1)), np.full(8, .004), 1, taper=(1, 1))
        parts.append((P, np.tile([.15, .14, .05], (len(P), 1))))
    model("vine", parts, (0, 0, 1.0))


JOBS = {
    "broad": lambda: crop("broad", "island_tree_02", [(.30, .30, .74), (.55, .35, .80), (.70, .6, .72)], .46),
    "broadB": lambda: crop("broadB", "island_tree_02", [(.72, .45, .70), (.35, .6, .76), (.42, .3, .78)], .46),
    "broad2": lambda: crop("broad2", "tree_small_02", [(.42, .35, .84), (.55, .5, .88), (.52, .62, .72)], .52),
    "broad2B": lambda: crop("broad2B", "tree_small_02", [(.62, .62, .66), (.40, .6, .80)], .52),
    "bamboo": bamboo,
    "crofton": lambda: plant("crofton", "shrub_01", 1),
    "leafy": lambda: crop("leafy", "pachira_aquatica_01", [(.93, .5, .60), (.93, .5, .78), (.70, .5, .55)], .36),
    "needle": lambda: spray("needle", 1, False, .016, .0030, ((.035, .085, .025), (.075, .14, .035))),
    "larch": lambda: spray("larch", 2, True, .017, .0024, ((.36, .15, .04), (.26, .19, .05))),
    "larchgreen": lambda: spray("larchgreen", 4, True, .017, .0024, ((.12, .15, .035), (.26, .18, .05))),
    "palm": palm, "silver": silver, "frond": frond, "vine": vine, "taro": taro,
}


def bleed(im):
    """Spread leaf colour into the empty space, so mipmaps carry no dark or white rims."""
    a = im.getchannel("A")
    rgb, base = im.convert("RGB"), a.point(lambda x: 255 if x > 100 else 0)
    whole = np.asarray(rgb)[np.asarray(a) > 100]
    out = Image.new("RGB", im.size, tuple(int(q) for q in whole.mean(0)))
    for rad in (48, 16, 5, 2):
        small = Image.composite(rgb, Image.new("RGB", im.size), base).filter(ImageFilter.GaussianBlur(rad))
        w = np.asarray(base.filter(ImageFilter.GaussianBlur(rad)), np.float32)[..., None] / 255
        lay = np.asarray(small, np.float32) / np.maximum(w, 1e-3)
        out = Image.composite(Image.fromarray(np.clip(lay, 0, 255).astype(np.uint8)), out, Image.fromarray(np.uint8(np.clip(w[..., 0] * 9, 0, 1) * 255)))
    out = Image.composite(rgb, out, base).convert("RGBA")
    out.putalpha(a)
    return out


def sheet():
    W, H = CELL * GRID, CELL * ROWS
    A, N = Image.new("RGBA", (W, H)), Image.new("RGB", (W, H), (128, 128, 255))
    for i, name in enumerate(CELLS):
        at = (i % GRID * CELL, i // GRID * CELL)
        if name in TEXTURE:
            s = TEXTURE[name]
            im = Image.open(next((SRC / s / "textures").glob("*diff*"))).convert("RGB").resize((CELL, CELL), Image.LANCZOS)
            c = np.asarray(im, np.float32)
            a = np.asarray(Image.open(next((SRC / s / "textures").glob("*alpha*"))).convert("L").resize((CELL, CELL)))[..., None] > 100
            c = c * TEXTURE_LIGHT * 68 / ((c * a).sum() / 3 / a.sum())  # the darkest scans come up to the level of the rest
            im = Image.fromarray(np.uint8(np.clip(c, 0, 255)))
            im = bleed(Image.merge("RGBA", (*im.split(), Image.open(next((SRC / s / "textures").glob("*alpha*"))).convert("L").resize((CELL, CELL), Image.LANCZOS))))
        else:
            im = bleed(Image.open(WORK / f"{name}.png").convert("RGBA"))
            if name in LEAFY:  # one tree mixes several cells, so bring them to a common green
                c, a = np.asarray(im, np.float32)[..., :3], np.asarray(im)[..., 3:] > 100
                c = c * (np.array([66, 80, 44]) / (c * a).sum((0, 1)) * a.sum()) ** .8
                im = Image.merge("RGBA", (*Image.fromarray(np.uint8(np.clip(c, 0, 255))).split(), im.getchannel("A")))
            q = np.asarray(Image.open(WORK / f"{name}_n.png").convert("RGBA"), np.float32) / 255
            a, q = q[..., 3:], q[..., :3] * 2 - 1
            n = np.stack([q[..., 0], q[..., 2], -q[..., 1]], -1)  # right, up, towards the camera
            n *= np.where(n[..., 2:] < 0, -1, 1)
            n = n * a + np.array([0, 0, 1]) * (1 - a)
            n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-6)
            N.paste(Image.fromarray(np.uint8(n * 127.5 + 127.5)), at)
        A.paste(im, at)
    A.save(OUT / "foliage.webp", quality=86, alpha_quality=92, method=6)
    N.resize((W // 2, H // 2), Image.LANCZOS).save(OUT / "foliage_n.webp", quality=82, method=6)
    print("sheet", (OUT / "foliage.webp").stat().st_size, (OUT / "foliage_n.webp").stat().st_size)


if __name__ == "__main__":
    WORK.mkdir(parents=True, exist_ok=True)
    for job in sys.argv[1:] or JOBS:
        if job != "sheet":
            JOBS[job]()
    if not sys.argv[1:] or "sheet" in sys.argv:
        sheet()
