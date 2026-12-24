"""Read the CC0 MakeHuman data (npm package `ara3d-data`) and shape people with it.

Units here are decimetres, y up, facing +z, as in MakeHuman.
"""
import gzip
import json
import struct
from functools import lru_cache
from pathlib import Path

import numpy as np

DATA = Path(__file__).parent / ".cache/npm/ara3d-data/package/assets"


@lru_cache(None)
def pack(name):
    d = gzip.open(DATA / name).read()
    n = struct.unpack("<I", d[4:8])[0]
    head = json.loads(d[8:8 + n])
    kinds = {"Uint32Array": "<u4", "Uint16Array": "<u2", "Uint8Array": "u1", "Float32Array": "<f4"}
    start = 8 + n
    return head["meta"], {a["name"]: np.frombuffer(d, kinds[a["type"]], a["length"], start + a["offset"]) for a in head["arrays"]}


@lru_cache(None)
def base():
    meta, a = pack("base.pack")
    n = meta["vertexCount"]
    W = np.zeros((n, len(meta["bones"])), np.float32)
    rows = np.repeat(np.arange(n), np.diff(a["wOff"].astype(int)))
    W[rows, a["wBone"]] = a["wVal"]
    return dict(v=a["positions"].reshape(-1, 3).astype(float), f=a["faceVerts"].reshape(-1, 4).astype(int), ft=a["faceUVs"].reshape(-1, 4).astype(int),
                uv=a["uvs"].reshape(-1, 2), W=W, bones=meta["bones"], joints=meta["joints"], regions=a["regions"])


def target(name):
    meta, a = pack("targets.pack")
    o, n, unit = meta["targets"][name]
    # vertex numbers and 16-bit offsets are stored as steps from the one before
    axis = lambda c: np.cumsum((a[c + "hi"][o:o + n].astype(int) << 8) | a[c + "lo"][o:o + n]).astype(np.uint16).astype(np.int16) * unit
    return np.cumsum(a["idx"][o:o + n].astype(int)), np.stack([axis(c) for c in "xyz"], 1)


def person(gender=1., age=.5, muscle=.5, weight=.5, height=.5, asian=1., ideal=.5, extra=()):
    """Vertices of the base mesh for 0..1 settings (gender 1 = male; age .5 = 25 years, 1 = 90)."""
    v = base()["v"].copy()

    def add(name, w):
        if w > 1e-4:
            i, d = target(name)
            v[i] += d * w
    G = {"male": gender, "female": 1 - gender}
    A = {"young": 1 - max(0, age - .5) * 2, "old": max(0, age - .5) * 2}
    tri = lambda x, n: {f"min{n}": max(0, 1 - 2 * x), f"max{n}": max(0, 2 * x - 1), f"average{n}": 1 - abs(2 * x - 1)}
    M, W = tri(muscle, "muscle"), tri(weight, "weight")
    for g, gw in G.items():
        for a, aw in A.items():
            add(f"macrodetails/asian-{g}-{a}", gw * aw * asian)
            add(f"macrodetails/caucasian-{g}-{a}", gw * aw * (1 - asian))
            for m, mw in M.items():
                for w, ww in W.items():
                    k = gw * aw * mw * ww
                    add(f"macrodetails/universal-{g}-{a}-{m}-{w}", k)
                    add(f"macrodetails/height/{g}-{a}-{m}-{w}-{'max' if height > .5 else 'min'}height", k * abs(height - .5) * 2)
                    add(f"macrodetails/proportions/{g}-{a}-{m}-{w}-idealproportions", k * ideal)
    for name, w in extra:
        add(name, w)
    return v


def fit(name, v):
    """Clothes, shoes and hair are pinned to three body vertices each, so they follow any shape."""
    meta, a = pack(f"proxies/{name}.pack")
    r, w = a["refs"].reshape(-1, 3).astype(int), a["weights"].reshape(-1, 3)
    s = np.array([abs(v[i, k] - v[j, k]) / d for k, (i, j, d) in enumerate(meta["scale"])])
    p = np.einsum("nk,nkc->nc", w, v[r]) + a["offsets"].reshape(-1, 3) * s
    size, fv, ft = a["faceSizes"].astype(int), a["faceVerts"].astype(int), a["faceUVs"].astype(int)
    if len(fv) == 4 * len(size):
        fv, ft = fv.reshape(-1, 4), ft.reshape(-1, 4)
    W = np.einsum("nk,nkb->nb", w, base()["W"][r])
    return dict(v=p, f=fv, ft=ft, size=size, uv=a["uvs"].reshape(-1, 2), W=W, hide=a.get("deleteVerts", np.zeros(0, int)).astype(int), meta=meta)


def joint(v, name):
    return v[base()["joints"][name]].mean(0)
