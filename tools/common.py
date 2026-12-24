"""Shared map frame: metres east/north of 23.85N 120.915E (middle of the lake)."""
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq
import shapely
import shapely.wkb
from pyproj import Transformer

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "tools" / ".cache"
DATA = ROOT / "public" / "data"
CRS = "+proj=tmerc +lat_0=23.85 +lon_0=120.915 +k=1 +x_0=0 +y_0=0 +ellps=WGS84 +units=m"
INNER = (-6000, -9500, 6000, 5500)  # 10 m grid
OUTER = (-24000, -24000, 24000, 24000)
OUTER_N = 400  # 120 m grid
LAKE_LEVEL = 747.6

_t = Transformer.from_crs(4326, CRS, always_xy=True)


def project(geom):
    return shapely.transform(geom, lambda c: np.column_stack(_t.transform(c[:, 0], c[:, 1])))


def features(kind):
    for r in pq.read_table(CACHE / f"{kind}.parquet").to_pylist():
        yield r, project(shapely.wkb.loads(r["geometry"]))


def name(r):
    return (r["names"] or {}).get("primary") or ""


def grid_rc(x, y):
    """Fractional row/col in the inner 10 m grid (cell centres)."""
    return (INNER[3] - np.asarray(y)) / 10 - 0.5, (np.asarray(x) - INNER[0]) / 10 - 0.5
