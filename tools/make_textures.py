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


def facade():
    """Four 512 px storeys of a Taiwanese street: shop, flats, hotel, sheet metal."""
    r = np.random.default_rng(51)
    sheet = Image.new("RGB", (1024, 1024))
    for k in range(4):
        base = [(196, 190, 178), (206, 200, 190), (188, 170, 146), (150, 160, 164)][k]
        im = Image.new("RGB", (1024, 1024), base)
        d = ImageDraw.Draw(im)
        if k < 3:
            for y in range(0, 1024, 16):
                for x in range(-(y // 16 % 2) * 16, 1024, 32):
                    s = .93 + r.random() * .1
                    d.rectangle([x + 1, y + 1, x + 30, y + 14], fill=tuple(int(v * s) for v in base))
        else:
            for x in range(0, 1024, 32):
                d.rectangle([x, 0, x + 13, 1024], fill=(176, 186, 188))
                d.rectangle([x + 14, 0, x + 17, 1024], fill=(108, 116, 120))
        for w in range(2):
            x0 = w * 512
            if k == 0:  # shop front with roller shutter / glass
                d.rectangle([x0 + 30, 230, x0 + 482, 1024], fill=(40, 44, 48))
                d.rectangle([x0 + 20, 60, x0 + 492, 215], fill=[(176, 44, 36), (30, 96, 72)][w])
                for q in range(5):
                    d.rectangle([x0 + 70 + q * 76, 100, x0 + 122 + q * 76, 176], fill=(240, 232, 210))
                if w:
                    for y in range(240, 1010, 22):
                        d.rectangle([x0 + 36, y, x0 + 476, y + 16], fill=(150, 154, 156))
                else:
                    d.rectangle([x0 + 44, 250, x0 + 250, 1000], fill=(74, 88, 92))
                    d.rectangle([x0 + 262, 250, x0 + 468, 1000], fill=(96, 104, 100))
            elif k == 1:
                d.rectangle([x0 + 90, 250, x0 + 422, 740], fill=(96, 98, 98))
                for q in range(2):
                    d.rectangle([x0 + 102 + q * 160, 262, x0 + 250 + q * 160, 728], fill=(52 + 20 * q, 66, 74))
                for q in range(9):
                    d.rectangle([x0 + 90 + q * 40, 250, x0 + 95 + q * 40, 740], fill=(150, 150, 146))
                d.rectangle([x0 + 70, 742, x0 + 442, 770], fill=(168, 162, 152))
                d.rectangle([x0 + 330, 800, x0 + 440, 890], fill=(206, 206, 200))
            elif k == 2:
                d.rectangle([x0 + 40, 170, x0 + 472, 800], fill=(44, 58, 66))
                d.rectangle([x0 + 250, 170, x0 + 262, 800], fill=(170, 164, 150))
                d.rectangle([x0 + 24, 640, x0 + 488, 812], fill=(120, 134, 138))
                d.rectangle([x0 + 24, 632, x0 + 488, 646], fill=(216, 210, 198))
                d.rectangle([x0, 900, x0 + 512, 1024], fill=(170, 152, 128))
            elif w:
                d.rectangle([x0 + 140, 300, x0 + 372, 600], fill=(60, 70, 76))
        a = np.asarray(im, np.float32) / 255
        stain = gaussian_filter(r.random((8, 1024)), (2, 5), mode="wrap")
        stain = np.asarray(Image.fromarray((stain * 255).astype(np.uint8)).resize((1024, 1024), 3), np.float32) / 255
        a *= (.72 + .56 * stain)[..., None]
        sheet.paste(Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8)).resize((512, 512), 1), (k % 2 * 512, k // 2 * 512))
    sheet.save(OUT / "facade.jpg", quality=90)


CELL, SS = 512, 3


if __name__ == "__main__":
    for f in (tiles, facade):
        f()
        print(f.__name__)
