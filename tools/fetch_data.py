"""Download the open geodata the world is built from into tools/.cache.

Overture Maps (OpenStreetMap, ODbL) roads, buildings, water and piers;
Copernicus DEM GLO-30 and SRTM heights; Sentinel-2 L2A colour, November 2025.
"""
import sys
from pathlib import Path

import numpy as np
import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as fs
import pyarrow.parquet as pq
import rasterio
from rasterio.transform import from_bounds
from rasterio.warp import Resampling, reproject

from common import CACHE, CRS, INNER, OUTER, OUTER_N

RELEASE = "2026-12-16.0"
S2 = "S2A_50QRM_20251122_0_L2A"
S2_URL = f"/vsicurl/https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/50/Q/RM/2025/11/{S2}"
COP = "/vsicurl/https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N{0}_00_E{1}_00_DEM/Copernicus_DSM_COG_10_N{0}_00_E{1}_00_DEM.tif"
SRTM = "/vsigzip//vsicurl/https://s3.amazonaws.com/elevation-tiles-prod/skadi/N23/N23E120.hgt.gz"
BBOX = (120.85, 23.76, 120.97, 23.90)


def overture(theme, kind):
    s3 = fs.S3FileSystem(anonymous=True, region="us-west-2")
    d = ds.dataset(f"overturemaps-us-west-2/release/{RELEASE}/theme={theme}/type={kind}/", filesystem=s3)
    b = lambda k: pc.field("bbox", k)
    f = (b("xmin") < BBOX[2]) & (b("xmax") > BBOX[0]) & (b("ymin") < BBOX[3]) & (b("ymax") > BBOX[1])
    pq.write_table(d.to_table(filter=f), CACHE / f"{kind}.parquet")


def warp(url, band, bounds, w, h, dtype, method=Resampling.cubic):
    out = np.zeros((h, w), dtype)
    with rasterio.open(url) as r:
        reproject(rasterio.band(r, band), out, dst_transform=from_bounds(*bounds, w, h), dst_crs=CRS, resampling=method)
    return out


def heights():
    x0, y0, x1, y1 = INNER
    w, h = (x1 - x0) // 10, (y1 - y0) // 10
    np.save(CACHE / "cop.npy", warp(COP.format(23, 120), 1, INNER, w, h, np.float32, Resampling.cubic_spline))
    np.save(CACHE / "srtm.npy", warp(SRTM, 1, INNER, w, h, np.float32, Resampling.cubic_spline))
    far = np.zeros((OUTER_N, OUTER_N), np.float32)
    for lat in (23, 24):
        for lon in (120, 121):
            far = np.maximum(far, warp(COP.format(lat, lon), 1, OUTER, OUTER_N, OUTER_N, np.float32, Resampling.average))
    np.save(CACHE / "far.npy", far)


def colour():
    x0, y0, x1, y1 = INNER
    w, h = (x1 - x0) // 10, (y1 - y0) // 10
    for b in ("B02", "B03", "B04", "B08"):
        np.save(CACHE / f"{b}.npy", warp(f"{S2_URL}/{b}.tif", 1, INNER, w, h, np.uint16))


JOBS = {
    "segment": lambda: overture("transportation", "segment"),
    "building": lambda: overture("buildings", "building"),
    "water": lambda: overture("base", "water"),
    "land_use": lambda: overture("base", "land_use"),
    "land": lambda: overture("base", "land"),
    "infrastructure": lambda: overture("base", "infrastructure"),
    "place": lambda: overture("places", "place"),
    "heights": heights,
    "colour": colour,
}

if __name__ == "__main__":
    CACHE.mkdir(exist_ok=True)
    for name in sys.argv[1:] or JOBS:
        JOBS[name]()
        print("ok", name)
