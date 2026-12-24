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


def asphalt():
    d, i = cells(N, 26000, 1)
    tone = np.random.default_rng(2).random(26000)[i]
    stone = np.clip(1 - d[..., 0] / 3.4, 0, 1)
    wear = fbm(N, 3, 1, 12, 1.4)
    c = mix([.20, .20, .205], [.37, .365, .355], tone * stone)
    c = c * (0.82 + 0.36 * wear[..., None])
    cr, _ = cells(N, 26, 9)
    crack = np.clip(1 - np.abs(cr[..., 1] - cr[..., 0] + (fbm(N, 5, 8, 120, 1) - .5) * 26) / 1.6, 0, 1) * (fbm(N, 6, 1, 6) > .56)
    c *= 1 - 0.45 * crack[..., None]
    save("asphalt", c, stone * .5 - crack, 2.2)


def concrete():
    a, b = fbm(N, 11, 1, 40, 1.3), fbm(N, 12, 60, 400, .4)
    streak = gaussian_filter(np.random.default_rng(4).random((1, N)), (0, 3), mode="wrap").repeat(N, 0)
    streak = (streak - streak.min()) / np.ptp(streak)
    c = mix([.47, .465, .44], [.66, .65, .62], a * .7 + b * .3)
    moss = np.clip((fbm(N, 14, 2, 90, 1.1) + (streak - .5) * .45 - .58) * 2.6, 0, 1)
    c = mix(c, mix([.16, .19, .10], [.30, .33, .17], b), moss * .55)
    y = np.arange(N)
    joint = np.minimum(y % 512, 512 - y % 512)[:, None] < 3
    c = c * np.where(joint | joint.T, .55, 1)[..., None]
    save("wall", c, b * .5 + a - joint * 1.0 - joint.T * 1.0, 2.0)


def ground():
    # leaf litter with soil showing through
    r = np.random.default_rng(21)
    im = Image.new("RGB", (N, N), (58, 46, 32))
    dr = ImageDraw.Draw(im)
    pal = [(92, 70, 42), (118, 90, 52), (74, 58, 36), (62, 66, 34), (134, 104, 62), (84, 84, 44), (50, 40, 28)]
    for _ in range(15000):
        x, y, a, l = r.random() * N, r.random() * N, r.random() * 6.3, 7 + r.random() * 13
        w, c = l * (.25 + r.random() * .2), np.array(pal[r.integers(len(pal))]) * (.6 + r.random() * .6)
        ca, sa = np.cos(a), np.sin(a)
        q = [(-l, 0), (-l * .3, w), (l * .4, w * .8), (l, 0), (l * .4, -w * .8), (-l * .3, -w)]
        for ox in (-N, 0, N):
            for oy in (-N, 0, N):
                if -30 < x + ox < N + 30 and -30 < y + oy < N + 30:
                    dr.polygon([(x + ox + u * ca - v * sa, y + oy + u * sa + v * ca) for u, v in q], fill=tuple(int(k) for k in c))
    c = np.asarray(im, np.float32) / 255
    c = c * (.7 + .6 * fbm(N, 22, 2, 60, 1)[..., None])
    save("litter", c, c.mean(2), 5)
    # grass verge
    im = Image.new("RGB", (N, N), (44, 52, 24))
    dr = ImageDraw.Draw(im)
    for k in range(42000):
        x, y, a, l = r.random() * N, r.random() * N, r.random() * 6.3, 8 + r.random() * 20
        g = .45 + .75 * k / 42000 * r.random() ** .4
        c = np.array([86, 104, 42] if r.random() < .82 else [138, 126, 70]) * g * (.8 + .4 * r.random())
        for ox in (-N, 0, N):
            for oy in (-N, 0, N):
                if -30 < x + ox < N + 30 and -30 < y + oy < N + 30:
                    dr.line([(x + ox, y + oy), (x + ox + l * np.cos(a), y + oy + l * np.sin(a))], fill=tuple(int(v) for v in c), width=2)
    c = np.asarray(im, np.float32) / 255 * (.75 + .5 * fbm(N, 23, 1, 20, 1.2)[..., None])
    save("grass", c, c.mean(2), 5)


def bark():
    n = 512
    y, x = np.mgrid[0:n, 0:n] / n
    w = np.asarray(Image.fromarray(fbm(n, 31, 2, 60, .8)).resize((n, n * 5), 3))[:n]  # stretched along the trunk
    ridge = np.clip(np.abs(((x * 13 + (w - .5) * 5) % 1) - .5) * 2.6, 0, 1)
    fine = fbm(n, 32, 20, 200, .5)
    h = ridge * .7 + fine * .3
    c = mix([.17, .14, .11], [.46, .41, .34], h)
    c = mix(c, [.30, .35, .20], np.clip(fbm(n, 33, 2, 20, 1) * 2.2 - 1.2, 0, 1) * .6)
    save("bark", c, h, 5)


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


# ---------- foliage atlas ----------
CELL, SS = 512, 3


def leaf(d, x, y, a, l, w, col, r, curve=0.0, rib=True):
    t = np.linspace(0, 1, 9)
    wid = w * np.sin(np.pi * t ** .8) ** .8
    ang = a + curve * t
    px = x + np.cumsum(np.r_[0, np.cos(ang[1:]) * l / 8])
    py = y + np.cumsum(np.r_[0, np.sin(ang[1:]) * l / 8])
    nx, ny = -np.sin(ang), np.cos(ang)
    up = list(zip(px + nx * wid, py + ny * wid))
    mid = list(zip(px, py))
    dn = list(zip(px - nx * wid, py - ny * wid))
    c = np.array(col, float)
    f = lambda k: tuple(int(v) for v in np.clip(c * k, 0, 255)) + (255,)
    d.polygon(up + mid[::-1], fill=f(1.08))
    d.polygon(dn + mid[::-1], fill=f(.82))
    if rib:
        d.line(mid, fill=f(1.32), width=max(1, int(w * .12)))


def vary(col, r, v=.18):
    return np.array(col) * (1 + (r.random() - .5) * 2 * v) * (1 + (r.random(3) - .5) * .14)


def cell(kind, seed):
    r = np.random.default_rng(seed)
    n = CELL * SS
    im = Image.new("RGBA", (n, n), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    S = SS
    if kind in ("broad", "broad2", "cherry"):
        pal = dict(broad=[(58, 76, 34), (76, 94, 42), (44, 62, 30)], broad2=[(80, 94, 46), (100, 110, 56), (64, 80, 38)],
                   cherry=[(108, 104, 44), (142, 104, 46), (96, 104, 48)])[kind]
        twigs = []
        for a in np.linspace(-1.4, 1.4, 15) - np.pi / 2:
            L = n * (.76 + .18 * r.random()) * (1 - .22 * abs(a + np.pi / 2))
            twigs.append((a, L))
            d.line([(n / 2, n * .97), (n / 2 + L * np.cos(a), n * .97 + L * np.sin(a))], fill=(70, 56, 40, 255), width=5 * S)
        todo = [(t, a, L, s) for a, L in twigs for t in np.linspace(.12, 1, 27) for s in (-1, 1)]
        r.shuffle(todo)
        for t, a, L, s in todo:
            a, L, t = float(a), float(L), float(t)
            x, y = n / 2 + L * t * np.cos(a), n * .97 + L * t * np.sin(a)
            l = n * (.044 + .026 * r.random())
            leaf(d, x, y, a + s * (.5 + .7 * r.random()), l, l * (.2 if kind != "broad2" else .26), vary(pal[r.integers(3)], r, .28), r, .3 * s)
    elif kind == "bamboo":
        for a in np.linspace(-1.15, 1.15, 8) - np.pi / 2:
            L = n * (.74 + .2 * r.random()) * (1 - .2 * abs(a + np.pi / 2))
            d.line([(n / 2, n * .98), (n / 2 + L * np.cos(a), n * .98 + L * np.sin(a))], fill=(120, 124, 62, 255), width=3 * S)
            for t in np.linspace(.25, 1, 11):
                for s in (-1, 1):
                    l = n * (.15 + .09 * r.random())
                    leaf(d, n / 2 + L * t * np.cos(a), n * .98 + L * t * np.sin(a), a + s * (.3 + .55 * r.random()), l, l * .075,
                         vary([(104, 122, 48), (126, 138, 62), (84, 104, 42)][r.integers(3)], r, .25), r, .35 * s)
    elif kind in ("needle", "larch"):
        pal = [(44, 66, 34), (58, 80, 40), (36, 56, 32)] if kind == "needle" else [(150, 92, 40), (168, 112, 50), (126, 74, 36)]
        d.line([(n / 2, n * .98), (n / 2, n * .06)], fill=(74, 54, 38, 255), width=5 * S)
        for t in np.linspace(.04, .97, 26):
            for s in (-1, 1):
                L = n * .47 * (1 - t) ** .55 * (.8 + .3 * r.random())
                a = -np.pi / 2 + s * (1.05 + .2 * r.random())
                x, y = n / 2, n * (.98 - .9 * t)
                for q in np.linspace(0, 1, max(5, int(L / (7 * S)))):
                    for z in (-1, 1):
                        l = n * .045 * (1.1 - .5 * q)
                        leaf(d, x + L * q * np.cos(a), y + L * q * np.sin(a) + q * q * n * .03, a + z * .75, l, l * .13, vary(pal[r.integers(3)], r, .3), r, 0, False)
    elif kind == "palm":
        d.line([(n / 2, n * .99), (n / 2, n * .03)], fill=(130, 134, 70, 255), width=5 * S)
        for t in np.linspace(.03, .98, 40):
            for s in (-1, 1):
                l = n * .47 * np.sin(np.pi * (.12 + .8 * t)) ** .7
                leaf(d, n / 2, n * (.98 - .92 * t), -np.pi / 2 + s * (1.0 + .12 * r.random()), l, l * .034 + S, vary((74, 98, 40), r, .25), r, .35 * s)
    elif kind == "fern":
        for a in np.linspace(-1.35, 1.35, 9) - np.pi / 2 + r.normal(0, .06, 9):
            L = n * (.62 + .3 * r.random())
            bend = (a + np.pi / 2) * .5
            for t in np.linspace(.08, 1, 34):
                aa = a + bend * t
                x, y = n / 2 + L * t * np.cos(aa), n * .98 + L * t * np.sin(aa)
                for s in (-1, 1):
                    l = n * .12 * np.sin(np.pi * (.15 + .82 * t)) ** .8
                    leaf(d, x, y, aa + s * 1.15, l, l * .13, vary((76, 104, 40), r, .3), r, 0, False)
    elif kind == "silver":  # Miscanthus: blades with pale November plumes
        for _ in range(95):
            x = n * (.5 + r.normal(0, .07))
            a = -np.pi / 2 + r.normal(0, .3)
            l = n * (.45 + .35 * r.random())
            leaf(d, x, n * .99, a, l, 4.5 * S, vary([(112, 116, 58), (146, 134, 78), (88, 102, 46)][r.integers(3)], r, .25), r, (a + np.pi / 2) * 2.0, False)
        for _ in range(9):
            x, a, l = n * (.5 + r.normal(0, .06)), -np.pi / 2 + r.normal(0, .16), n * (.7 + .18 * r.random())
            ex, ey = x + l * np.cos(a), n * .99 + l * np.sin(a)
            d.line([(x, n * .99), (ex, ey)], fill=(168, 150, 100, 255), width=2 * S)
            for _ in range(230):
                q = r.random()
                px, py = ex - q * n * .2 * np.cos(a), ey - q * n * .2 * np.sin(a)
                z = a + r.normal(0, .5)
                ll = n * .05 * (.5 + r.random())
                k = .8 + .3 * r.random()
                d.line([(px, py), (px + ll * np.cos(z), py + ll * np.sin(z))], fill=(int(176 * k), int(162 * k), int(138 * k), 255), width=S)
    a = np.asarray(im.resize((CELL, CELL), Image.LANCZOS), np.float32) / 255
    alpha = a[..., 3]
    solid = alpha > .55
    idx = distance_transform_edt(~solid, return_distances=False, return_indices=True)
    rgb = a[..., :3][idx[0], idx[1]]
    alpha[[0, -1]] = 0
    alpha[:, [0, -1]] = 0
    return np.dstack([rgb, alpha])


ATLAS = ["broad", "broad2", "bamboo", "needle", "larch", "palm", "fern", "silver"]


def foliage():
    rows = [np.hstack([cell(k, 60 + i) for i, k in enumerate(ATLAS[j:j + 4], j)]) for j in (0, 4)]
    Image.fromarray((np.clip(np.vstack(rows), 0, 1) * 255).astype(np.uint8), "RGBA").save(OUT / "foliage.png")


if __name__ == "__main__":
    for f in (asphalt, concrete, ground, bark, tiles, facade, foliage):
        f()
        print(f.__name__)
