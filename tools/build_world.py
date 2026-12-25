"""Turn the cached geodata into the compact files the game loads (public/data)."""
import json

import networkx as nx
import numpy as np
import shapely
from PIL import Image
from rasterio.features import rasterize
from rasterio.transform import from_bounds
from scipy.interpolate import splev, splprep
from scipy.ndimage import (distance_transform_edt, gaussian_filter, gaussian_filter1d,
                           map_coordinates, minimum_filter, zoom)
from scipy.spatial import cKDTree
from shapely.geometry import LineString, Point

from common import CACHE, DATA, INNER, LAKE_LEVEL, features, grid_rc, name

FULL = 42195.0
STEP = 4.0
STEEPEST = 0.1  # the watches never showed more for long
EASE = 33.0  # metres of smoothing along the road
X0, Y0, X1, Y1 = INNER
W, H = (X1 - X0) // 10, (Y1 - Y0) // 10
START, NORTH, TOUSHE, FAR = (-1408, 201), (566, 2449), (-1912, -1807), (-4707, -5619)
# Heights read off the running watches in two race films (scenery-log.csv): watch kilometre, metres above sea level.
# Satellite heights see tree tops and blur a road cut into a hillside; these were measured on the asphalt.
# Where the film shows one steady slope between two readings, points in between are filled in along it.
WATCH = 0.987  # a watch reads 28.95 km on this 28.57 km line
SEEN = dict(
    loop=[(0.25, 763), (0.5, 763), (0.62, 762.7), (0.75, 762), (0.88, 761.5), (1.0, 761), (1.1, 759), (1.4, 756), (1.65, 757), (2.2, 759), (6.6, 814), (11.7, 773), (12.25, 768.5), (13.7, 763),
          (15.5, 827), (15.8, 845), (16.0, 854), (16.2, 859), (16.35, 857), (16.6, 843), (16.85, 832), (17.1, 825), (17.9, 782), (18.5, 765), (20.65, 770), (20.8, 770), (21.1, 772), (21.9, 771.5), (22.9, 755),
          (23.15, 736), (23.65, 708), (23.85, 699), (24.7, 651), (25.1, 646), (25.45, 649), (25.8, 652), (26.1, 661), (28.35, 765), (28.65, 775), (28.95, 764)],
    spur=[(26.0, 650), (26.6, 642), (27.2, 636), (27.8, 630), (28.5, 624), (29.3, 616), (32.0, 470), (32.9, 424)])


# ---------- roads ----------
def road_graph():
    g = nx.Graph()
    for r, geom in features("segment"):
        refs = {x.get("ref") for x in (r.get("routes") or [])}
        if not (refs & {"21", "21甲"} or name(r) in ("山明橋", "水秀橋")):
            continue
        c = shapely.get_coordinates(geom)
        pts = [tuple(np.round(p, 1)) for p in c]
        d = np.r_[0, np.cumsum(np.hypot(*np.diff(c, axis=0).T))]
        f = d / d[-1]
        for a, b, fa, fb in zip(pts, pts[1:], f, f[1:]):
            m, flags = (fa + fb) / 2, set()
            for q in r["road_flags"] or []:
                lo, hi = q["between"] or (0, 1)
                if lo <= m <= hi:
                    flags |= set(q["values"])
            g.add_edge(a, b, w=np.hypot(a[0] - b[0], a[1] - b[1]),
                       t="is_tunnel" in flags, b="is_bridge" in flags)
    return g


def trace(g, *stops):
    near = lambda p: min(g.nodes, key=lambda n: (n[0] - p[0]) ** 2 + (n[1] - p[1]) ** 2)
    out = []
    for a, b in zip(stops, stops[1:]):
        q = nx.shortest_path(g, near(a), near(b), "w")
        out += q if not out else q[1:]
    return out


def smooth_line(g, pts):
    """Resample to STEP metres with rounded corners; carry tunnel/bridge flags."""
    p = np.array(pts)
    d = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
    q = np.linspace(0, d[-1], int(d[-1] / 2))
    x, y = np.interp(q, d, p[:, 0]), np.interp(q, d, p[:, 1])
    sx, sy = (gaussian_filter1d(v, 2.5, mode="nearest") for v in (x, y))
    for _ in range(200):  # the map draws hairpins with a few points; a road two lanes wide cannot turn tighter than about 15 m
        a = np.unwrap(np.arctan2(np.diff(sy), np.diff(sx)))
        bend = np.r_[0, np.abs(np.diff(a)), 0] / 2
        w = gaussian_filter1d((gaussian_filter1d(bend, 1) > 1 / 15).astype(float), 3)
        if w.max() < .05:
            break
        w = np.minimum(w * 2, 1)
        sx += w * (gaussian_filter1d(sx, 1.5, mode="nearest") - sx)
        sy += w * (gaussian_filter1d(sy, 1.5, mode="nearest") - sy)
    sx[[0, -1]], sy[[0, -1]] = x[[0, -1]], y[[0, -1]]
    e = [g.edges[a, b] for a, b in zip(pts, pts[1:])]
    i = np.clip(np.searchsorted(d, q, side="right") - 1, 0, len(e) - 1)
    t, b = np.array([k["t"] for k in e])[i], np.array([k["b"] for k in e])[i]
    s = np.r_[0, np.cumsum(np.hypot(np.diff(sx), np.diff(sy)))]
    n = int(round(s[-1] / STEP))
    u = np.linspace(0, s[-1], n + 1)
    pick = np.clip(np.searchsorted(s, u), 0, len(s) - 1)
    return dict(xy=np.c_[np.interp(u, s, sx), np.interp(u, s, sy)], t=t[pick], b=b[pick], len=s[-1])


def runs(mask):
    k = np.flatnonzero(np.diff(np.r_[0, mask.astype(int), 0]))
    return list(zip(k[::2], k[1::2] - 1))


def nudge(at, seen, noise=2.0):
    """Smooth correction (kriging) that carries satellite heights onto the heights measured on the road."""
    x, r = np.array(seen, float).T
    k = lambda a, b: sum(s ** 2 * np.exp(-0.5 * (np.subtract.outer(a, b) / reach) ** 2) for s, reach in ((5, 700), (5, 180)))
    return k(at, x) @ np.linalg.solve(k(x, x) + noise ** 2 * np.eye(len(x)), r)


def profile(road, dem, ends=(None, None), seen=()):
    """Road height: DEM along the line, bridged over tunnels/bridges, set to the measured points, then graded."""
    h = map_coordinates(dem, grid_rc(*road["xy"].T), order=1)
    step = road["len"] / (len(h) - 1)
    for i, j in runs(road["t"]) + runs(road["b"]):
        i, j = max(i - 4, 0), min(j + 4, len(h) - 1)
        h[i:j + 1] = np.linspace(h[i], h[j], j - i + 1)
    for k, e in zip((0, -1), ends):
        if e is not None:
            h[k] = e
    h = np.maximum(h, LAKE_LEVEL + 5.0) if h.min() > 700 else h
    # EASE is the one free number: chosen so the loop climbs what the organiser states (about 615 m)
    g = gaussian_filter1d(h, EASE / step, mode="nearest")
    at = step * np.arange(len(h))
    out = g
    for _ in range(4):  # limiting the grade shifts the heights, so measure and limit again until both hold
        fix = nudge(at, [(m, y - np.interp(m, at, out)) for m, y in seen]) if seen else 0
        want = out + fix + (0 if seen else gaussian_filter1d(g - out, 200 / step))
        grade = gaussian_filter1d(np.clip(np.diff(want) / step, -STEEPEST, STEEPEST), 12 / step, mode="nearest")
        out = want[0] + np.r_[0, np.cumsum(grade)] * step
        for k, e in zip((0, -1), ends):  # meet the neighbouring road over the last 150 m
            if e is not None:
                out = out + (e - out[k]) * np.exp(-((at - at[k]) / 75) ** 2)
    return out


# ---------- main ----------
def main():
    DATA.mkdir(parents=True, exist_ok=True)
    cop, srtm = np.load(CACHE / "cop.npy"), np.load(CACHE / "srtm.npy")
    dem = gaussian_filter(np.minimum(cop, srtm), 1.0)
    low = gaussian_filter(minimum_filter(np.minimum(cop, srtm), 3), 1.5)
    tr = from_bounds(*INNER, W, H)

    # lakes
    lakes = {name(r): geom for r, geom in features("water") if name(r) in ("日月潭", "頭社水庫", "明潭水庫", "明湖水庫")}
    fine = from_bounds(*INNER, W * 4, H * 4)
    def sdf(poly):  # metres, negative inside, computed at 2.5 m
        m = rasterize([poly], (H * 4, W * 4), transform=fine).astype(bool)
        d = (distance_transform_edt(~m) - distance_transform_edt(m)).astype(np.float32) * 2.5
        return d.reshape(H, 4, W, 4).mean((1, 3))
    lake = sdf(lakes["日月潭"])
    pond = sdf(lakes["頭社水庫"])
    pond_level = float(np.median(np.minimum(cop, srtm)[pond < -15]))

    # roads
    g = road_graph()
    ring = smooth_line(g, trace(g, START, NORTH, (1697, 2038), (2144, 153), (1681, -401), (-1009, -1964), TOUSHE))
    spur = smooth_line(g, trace(g, TOUSHE, FAR))
    home = smooth_line(g, trace(g, TOUSHE, (-1376, -501), (-1419, 130), START))
    at = lambda p: float(map_coordinates(low, np.array(grid_rc(*p)).reshape(2, 1), order=1)[0])
    loop = [(k * 1000 * WATCH, y) for k, y in SEEN["loop"]]
    hs, ht = 764.0, 653.0  # start arch and the 29K/42K split, from the same films
    ring["h"] = profile(ring, low, (hs, ht), [q for q in loop if q[0] < ring["len"]])
    home["h"] = profile(home, low, (ht, hs), [(m - ring["len"], y) for m, y in loop if m >= ring["len"]])
    spur["h"] = profile(spur, low, (ht, None), [((k - 25.9) * 1000 * WATCH, y) for k, y in SEEN["spur"]])
    turn = (FULL - ring["len"] - home["len"]) / 2
    assert 6300 < turn < spur["len"] - 40, (turn, spur["len"])
    print("ring %.0f spur %.0f turn %.0f home %.0f" % (ring["len"], spur["len"], turn, home["len"]))

    # terrain pulled toward the graded road so cut and fill stay believable
    base = dem.copy()
    pts = np.vstack([r["xy"] for r in (ring, spur, home)])
    hh = np.concatenate([r["h"] for r in (ring, spur, home)])
    keep = ~np.concatenate([r["t"] | r["b"] for r in (ring, spur, home)])
    cx, cy = X0 + 5 + 10 * np.arange(W), Y1 - 5 - 10 * np.arange(H)
    gx, gy = np.meshgrid(cx, cy)
    d, i = cKDTree(pts).query(np.c_[gx.ravel(), gy.ravel()], distance_upper_bound=160)
    ok = np.isfinite(d)
    i[~ok] = 0
    here = map_coordinates(dem, grid_rc(*pts.T), order=1)
    res = np.where(keep, hh - here, 0)
    hole = np.concatenate([r["t"] for r in (ring, spur, home)])  # the hill over a tunnel moves with its two mouths
    res[hole] = np.interp(np.flatnonzero(hole), np.flatnonzero(~hole), res[~hole])
    keep |= hole
    res = gaussian_filter1d(res, 6)
    delta = (np.where(ok, np.exp(-(np.minimum(d, 999) / 45) ** 2), 0) * res[i] * keep[i]).reshape(H, W)
    base += gaussian_filter(delta, 1.0)

    # shores
    def carve(base, s, level):
        inside = level - np.minimum(-s * 0.16, 18) - 0.4
        ramp = level + 0.2 + s * 0.35
        out = np.where(s < 0, inside, base)
        k = np.clip(s / 25, 0, 1)
        land = np.where(s < 60, np.maximum(ramp * (1 - k) + base * k, level + 0.15 + np.minimum(s, 6) * 0.12), base)
        return np.where(s >= 0, land, out)
    base = carve(base, lake, LAKE_LEVEL)
    base = carve(base, pond, pond_level)
    (np.clip(base * 20, 0, 65535)).astype("<u2").tofile(DATA / "height.bin")
    far = np.load(CACHE / "far.npy")
    (far * 16).astype("<u2").tofile(DATA / "far.bin")

    # colour + cover
    b2, b3, b4, b8 = (np.load(CACHE / f"B0{k}.npy").astype(np.float32) / 10000 for k in (2, 3, 4, 8))
    ndvi = (b8 - b4) / np.maximum(b8 + b4, 1e-3)
    rgb = np.stack([b4, b3, b2], -1)
    rgb = np.clip(rgb * 3.4, 0, 1) ** (1 / 1.9)
    shore = (lake < 12) | (pond < 12)
    near = distance_transform_edt(shore, return_distances=False, return_indices=True)
    rgb = np.where(shore[..., None], rgb[near[0], near[1]], rgb)  # bleed land colour under water edge
    Image.fromarray((rgb * 255).astype(np.uint8)).save(DATA / "colour.jpg", quality=88)

    def mask(kind, pick, buf=0):
        g_ = [geom.buffer(buf) for r, geom in features(kind) if geom.geom_type in ("Polygon", "MultiPolygon") and pick(r)]
        return rasterize(g_, (H, W), transform=tr).astype(np.float32) if g_ else np.zeros((H, W), np.float32)
    built = np.maximum(mask("building", lambda r: True, 6), 0)
    roads = [geom.buffer(6) for r, geom in features("segment")
             if geom.geom_type == "LineString" and r["class"] in ("primary", "secondary", "tertiary", "residential", "unclassified", "service")]
    paved = rasterize(roads, (H, W), transform=tr).astype(np.float32)
    bright = gaussian_filter((b3 + b4), 0.7)
    tree = np.clip((ndvi - 0.62) / 0.16, 0, 1) * np.clip((0.135 - bright) / 0.05, 0, 1)
    tree *= (1 - built) * (1 - 0.7 * paved) * (~shore)
    field = np.clip((ndvi - 0.35) / 0.2, 0, 1) * (1 - tree) * (1 - built)
    cover = np.stack([tree, field, np.maximum(built, np.clip((0.4 - ndvi) / 0.2, 0, 1) * ~shore)], -1)
    Image.fromarray((np.clip(cover, 0, 1) * 255).astype(np.uint8)).save(DATA / "cover.png")

    # route: a list of road spans, each with direction
    def pack(r):
        return dict(len=round(r["len"], 2), n=len(r["h"]),
                    p=np.round(np.c_[r["xy"], r["h"]], 2).ravel().tolist(),
                    tunnels=[[int(a), int(b)] for a, b in runs(r["t"])],
                    bridges=[[int(a), int(b)] for a, b in runs(r["b"])])
    route = dict(total=FULL, turn=turn, roads=dict(ring=pack(ring), spur=pack(spur), home=pack(home)),
                 spans=[["ring", 0, ring["len"]], ["spur", 0, turn], ["spur", turn, 0], ["home", 0, home["len"]]])
    route["lake"] = LAKE_LEVEL
    route["pond"] = pond_level
    prof = np.concatenate([ring["h"], spur["h"][: int(turn / STEP)], spur["h"][: int(turn / STEP)][::-1], home["h"]])
    route["gain"] = float(np.maximum(np.diff(prof), 0).sum())
    print("gain %.0f min %.0f max %.0f" % (route["gain"], prof.min(), prof.max()),
          "steepest", [round(float(np.abs(np.diff(r["h"])).max() / STEP), 3) for r in (ring, spur, home)])
    json.dump(route, open(DATA / "route.json", "w"), separators=(",", ":"))

    # everything drawn from footprints
    line = shapely.MultiLineString([r["xy"] for r in (ring, spur, home)])
    shapely.prepare(line)
    b_out = []
    for r, geom in features("building"):
        for poly in getattr(geom, "geoms", [geom]):
            dist = line.distance(poly)
            if dist > 420 or poly.area < 18:
                continue
            if dist < 5.5:
                continue
            ring_ = shapely.simplify(poly, 0.6).exterior.coords[:-1]
            fl = r["num_floors"] or (r["height"] and max(1, round(r["height"] / 3.3))) or 0
            b_out.append([name(r), r["class"] or "", int(fl), [round(v, 1) for c in ring_ for v in c[:2]]])
    piers = [[round(v, 1) for c in shapely.get_coordinates(geom) for v in c]
             for r, geom in features("infrastructure") if r["class"] == "pier" and lakes["日月潭"].buffer(30).intersects(geom)]
    pylons = [list(np.round(geom.coords[0], 1)) for r, geom in features("infrastructure") if r["class"] == "pylon"]
    cable = [np.round(shapely.get_coordinates(geom), 1).tolist() for r, geom in features("infrastructure") if r["class"] == "gondola"]
    paths = [np.round(shapely.get_coordinates(shapely.simplify(geom, 1)), 1).ravel().tolist() for r, geom in features("segment")
             if r["class"] in ("residential", "unclassified", "service", "tertiary", "secondary") and 4 < line.distance(geom) < 300
             or (r["class"] in ("residential", "unclassified", "service", "tertiary") and line.distance(geom) <= 4)]
    json.dump(dict(buildings=b_out, piers=piers, pylons=pylons, cable=cable, paths=paths), open(DATA / "places.json", "w"),
              ensure_ascii=False, separators=(",", ":"))
    shore_line = [np.round(shapely.get_coordinates(shapely.simplify(q, 2)), 1).ravel().tolist()
                  for q in [lakes["日月潭"].exterior, *lakes["日月潭"].interiors]]
    json.dump(shore_line, open(DATA / "shore.json", "w"), separators=(",", ":"))
    print("buildings", len(b_out), "piers", len(piers), "paths", len(paths), "pond", pond_level)


if __name__ == "__main__":
    main()
