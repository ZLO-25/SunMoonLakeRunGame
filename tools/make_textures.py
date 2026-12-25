"""Paint every texture the game uses. Nothing here is copied from photographs or map imagery."""
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy.ndimage import distance_transform_edt, gaussian_filter
from scipy.spatial import cKDTree

from common import ROOT

OUT = ROOT / "public" / "tex"
OUT.mkdir(parents=True, exist_ok=True)
N = 1024


def fbm(n, seed, lo=2, hi=None, power=1.0):
    """Tileable noise from a band-limited random spectrum, 0..1."""
    r = np.random.default_rng(seed)
    f = np.fft.fftfreq(n) * n
    k = np.hypot(*np.meshgrid(f, f))
    amp = np.where((k >= lo) & (k <= (hi or n / 2)), 1 / np.maximum(k, 1) ** power, 0)
    v = np.fft.ifft2(np.fft.fft2(r.standard_normal((n, n))) * amp).real
    v = (v - v.mean()) / v.std()
    return np.clip(v * 0.22 + 0.5, 0, 1)


def cells(n, count, seed, k=2):
    """Tileable worley noise: distances to the k nearest points and the nearest id."""
    p = np.random.default_rng(seed).random((count, 2)) * n
    tiles = np.vstack([p + [i * n, j * n] for i in (-1, 0, 1) for j in (-1, 0, 1)])
    y, x = np.mgrid[0:n, 0:n]
    d, i = cKDTree(tiles).query(np.c_[x.ravel(), y.ravel()], k=k)
    return d.reshape(n, n, k), (i[:, 0] % count).reshape(n, n)


def mix(a, b, t):
    t = np.asarray(t)[..., None]
    return np.asarray(a) * (1 - t) + np.asarray(b) * t


def normal(h, strength):
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    v = np.dstack([-gx, gy, np.ones_like(h)])
    return v / np.linalg.norm(v, axis=2, keepdims=True) * 0.5 + 0.5


def save(name, rgb, h=None, strength=6.0, q=88):
    Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8)).save(OUT / f"{name}.jpg", quality=q)
    if h is not None:
        Image.fromarray((normal(h, strength) * 255).astype(np.uint8)).save(OUT / f"{name}_n.jpg", quality=q)


def tiles():
    # glazed barrel roof tiles, neutral so a vertex colour can tint them
    n = 512
    y, x = np.mgrid[0:n, 0:n] / n
    u, v = (x * 8) % 1, (y * 8) % 1
    barrel = np.sqrt(np.clip(1 - ((u - .5) / .32) ** 2, 0, 1))
    pan = np.clip(1 - barrel * 4, 0, 1) * .15
    lip = np.clip((v - .86) / .14, 0, 1)
    h = barrel + pan - lip * .35
    c = (.42 + .58 * barrel - .32 * lip * (barrel > .1))[..., None] * (.86 + .28 * fbm(n, 41, 3, 90, .8))[..., None]
    save("tile", np.repeat(c, 3, 2), h, 8)




if __name__ == "__main__":
    tiles()
