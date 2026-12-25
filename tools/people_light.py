"""Bake two things into the runners' vertices, in people.bin itself:

  shade  how much of the sky each spot sees past the body and clothes (armpits, under hems, between the legs)
  tuck   skin that lies under cloth, so the game can pull it in and it never pokes through while running

people.py calls this at the end; alone:  python tools/people_light.py
"""
import json
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import bpy  # noqa: F401  (brings mathutils)
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

OUT = Path(__file__).resolve().parents[1] / "public/assets"
SKIN, TOP, BOTTOM, SHOE, HAIR, CAP, LENS, EYE, BROW, TIGHTS = range(10)
OVER = {SKIN: (TOP, BOTTOM, TIGHTS, SHOE), TIGHTS: (BOTTOM, TOP, SHOE), BOTTOM: (TOP,)}  # what may cover what
REACH, RAYS = .32, 40
KEYS = dict(pos=("<i2", 3), nor=("i1", 3), uv=("<u2", 2), bone=("u1", 4), weight=("u1", 4), index=("<u2", 3))


def sphere(n):
    i = np.arange(n) + .5
    y, a = 1 - 2 * i / n, i * np.pi * (1 + 5 ** .5)
    r = np.sqrt(1 - y * y)
    return np.c_[r * np.cos(a), y, r * np.sin(a)]


def bake(job):
    pos, nor, zone, tri = job
    v, n = pos / 1e4, nor / np.maximum(np.linalg.norm(nor, axis=1, keepdims=True), 1e-6)
    pts = [Vector(p) for p in v]
    body = lambda *kinds: BVHTree.FromPolygons(pts, tri[np.isin(zone[tri[:, 0], 0], kinds)].tolist())
    tree, bald = body(SKIN, TOP, BOTTOM, SHOE, HAIR, TIGHTS), body(SKIN, TOP)  # a cap is worn over the hair, which is not drawn above it
    cloth = {z: BVHTree.FromPolygons(pts, tri[np.isin(zone[tri[:, 0], 0], over)].tolist()) for z, over in OVER.items()}
    dirs, out = sphere(RAYS), np.zeros((len(v), 2), "u1")
    for i in range(len(v)):
        d = dirs + n[i]
        d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-6)
        at, lost = Vector(v[i] + n[i] * .004), 0.
        block = bald if zone[i, 0] == CAP else tree
        for q in d:
            hit = block.ray_cast(at, Vector(q), REACH)[3]
            if hit is not None:
                lost += 1 - hit / REACH
        z = int(zone[i, 0])
        under = z in cloth and (cloth[z].ray_cast(Vector(v[i] - n[i] * .008), Vector(n[i]), .045)[3] is not None)
        out[i] = round(255 * (1 - lost / RAYS)), 255 * under
    return np.c_[zone[:, :2], out]


def main():
    meta, buf = json.loads((OUT / "people.json").read_text()), (OUT / "people.bin").read_bytes()
    read = lambda at, kind, n: np.frombuffer(buf, kind, n, at)
    jobs = []
    for p in meta["people"]:
        for l in p["lods"]:
            a = {k: read(l[k], t, (l["tris"] if k == "index" else l["verts"]) * w).reshape(-1, w) for k, (t, w) in KEYS.items()}
            a["zone"] = read(l["zone"], "u1", l["verts"] * l.get("marks", 2)).reshape(l["verts"], -1)
            l["marks"] = 4
            jobs.append((l, a))
    with ProcessPoolExecutor(4) as pool:
        zones = list(pool.map(bake, [(a["pos"], a["nor"], a["zone"], a["index"]) for _, a in jobs]))
    blob = bytearray()

    def put(a):
        blob.extend(b"\0" * (-len(blob) % 4))
        blob.extend(a.tobytes())
        return len(blob) - a.nbytes
    M = read(meta["matrices"], "<f4", len(meta["people"]) * meta["frames"] * meta["bones"] * 12)
    for (l, a), z in zip(jobs, zones):
        a["zone"] = z
        l.update({k: put(b) for k, b in a.items()})
    meta["matrices"] = put(M)
    (OUT / "people.bin").write_bytes(blob)
    (OUT / "people.json").write_text(json.dumps(meta))
    print("shade", [int(z[:, 2].mean()) for z in zones[:3]], "tucked", [int((z[:, 3] > 0).sum()) for z in zones[:3]], "bytes", len(blob))


if __name__ == "__main__":
    sys.exit(main())
