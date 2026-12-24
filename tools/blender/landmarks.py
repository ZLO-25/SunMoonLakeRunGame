"""Blender: landmarks and race furniture, exported to public/assets/landmarks.glb.

Material names tell the game which shared texture to use: plain, tile, wall, glass, turf.
Vertex colours carry the paint. Every object stands on z = 0 with its front toward -y.
"""
import math
from pathlib import Path

import bpy
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
RED, DARKRED, GOLD, AMBER = (.52, .07, .045), (.30, .04, .03), (.75, .52, .14), (.80, .40, .07)
WHITE, STONE, GREY, DARK = (.80, .79, .75), (.56, .54, .49), (.36, .36, .35), (.07, .075, .08)
CONC, WOOD, GREEN = (.62, .60, .56), (.33, .21, .12), (.12, .30, .19)
MATS = ["plain", "tile", "wall", "glass", "turf"]


class Mesh:
    def __init__(self, name):
        self.name, self.v, self.f, self.c, self.uv, self.m, self.s = name, [], [], [], [], [], []

    def quad(self, pts, col, mat="plain", uv=None, smooth=False):
        b = len(self.v)
        self.v += [tuple(p) for p in pts]
        self.f.append(tuple(range(b, b + len(pts))))
        if uv is None:
            p = np.array(pts, float)
            n = np.cross(p[1] - p[0], p[2] - p[0])
            k = np.argmax(np.abs(n))
            uv = p[:, [(1, 2), (0, 2), (0, 1)][k]] / 4
        self.uv += [tuple(u) for u in uv]
        self.c.append(col)
        self.m.append(MATS.index(mat))
        self.s.append(smooth)

    def box(self, x, y, z, w, d, h, col, mat="plain", a=0.0, taper=1.0):
        """Box centred on x, y with its base at z."""
        ca, sa = math.cos(a), math.sin(a)
        P = lambda i, j, k: (x + (i * w * ca - j * d * sa) * (taper if k else 1) / 2, y + (i * w * sa + j * d * ca) * (taper if k else 1) / 2, z + k * h)
        for q in (((-1, -1, 0), (1, -1, 0), (1, -1, 1), (-1, -1, 1)), ((1, -1, 0), (1, 1, 0), (1, 1, 1), (1, -1, 1)),
                  ((1, 1, 0), (-1, 1, 0), (-1, 1, 1), (1, 1, 1)), ((-1, 1, 0), (-1, -1, 0), (-1, -1, 1), (-1, 1, 1)),
                  ((-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1)), ((-1, 1, 0), (1, 1, 0), (1, -1, 0), (-1, -1, 0))):
            self.quad([P(*k) for k in q], col, mat)

    def lathe(self, x, y, prof, col, n=12, mat="plain", phase=0.0, smooth=True, squash=1.0):
        for (r0, z0), (r1, z1) in zip(prof, prof[1:]):
            for i in range(n):
                a, b = (i / n) * math.tau + phase, ((i + 1) / n) * math.tau + phase
                P = lambda r, t, z: (x + r * math.cos(t), y + r * math.sin(t) * squash, z)
                self.quad([P(r0, a, z0), P(r0, b, z0), P(r1, b, z1), P(r1, a, z1)], col, mat, [(i / n * 4, z0), ((i + 1) / n * 4, z0), ((i + 1) / n * 4, z1), (i / n * 4, z1)], smooth)

    def rod(self, a, b, r, col, n=6):
        a, b = np.array(a, float), np.array(b, float)
        d = (b - a) / np.linalg.norm(b - a)
        x = np.cross(d, (0.1, 0.2, 1) if abs(d[2]) < .9 else (1, 0, 0))
        x /= np.linalg.norm(x)
        y = np.cross(d, x)
        for i in range(n):
            u, w = (x * math.cos(t) + y * math.sin(t) for t in (i / n * math.tau, (i + 1) / n * math.tau))
            self.quad([a + u * r, a + w * r, b + w * r, b + u * r], col, smooth=True)

    def ball(self, c, r, col, n=10):
        r = np.broadcast_to(np.array(r, float), 3)
        P = lambda i, j: (c[0] + r[0] * math.sin(j) * math.cos(i), c[1] + r[1] * math.sin(j) * math.sin(i), c[2] + r[2] * math.cos(j))
        for i in range(n):
            for j in range(n // 2):
                a, b, s, t = i / n * math.tau, (i + 1) / n * math.tau, j / (n // 2) * math.pi, (j + 1) / (n // 2) * math.pi
                self.quad([P(a, t), P(b, t), P(b, s), P(a, s)], col, smooth=True)

    # ---- Chinese roofs ----
    def roof(self, cx, cy, z, w, d, rise, col, ridge=.45, lift=.09, over=1.6, tile=2.4, ridge_col=GOLD):
        """Hipped roof with a sagging slope and lifted corners. ridge = ridge length / width."""
        W, D = w / 2 + over, d / 2 + over
        R, K, N = w / 2 * ridge, 7, 12
        sag = lambda t: t ** 1.55
        def pt(side, u, t):  # u along the eave -1..1, t 0 eave .. 1 ridge
            k = 1 - t
            corner = abs(u) ** 5 * k ** 3 * lift * (w + d) / 2
            x, y = (u * (R + (W - R) * k), -D * k) if side in (0, 2) else (W * k + R * t, u * D * k)
            if side == 2:
                x, y = -x, -y
            if side == 3:
                x, y = -x, -y
            return (cx + x, cy + y, z + rise * sag(t) + corner)
        for side in range(4):
            L = W if side in (0, 2) else D
            for i in range(N):
                for j in range(K):
                    u0, u1, t0, t1 = -1 + 2 * i / N, -1 + 2 * (i + 1) / N, j / K, (j + 1) / K
                    q = [(u0, t0), (u1, t0), (u1, t1), (u0, t1)]
                    S = math.hypot(D, rise)
                    self.quad([pt(side, *k) for k in q], col, "tile", [(k[0] * L * (1 - k[1] * .5) / tile, k[1] * S / tile) for k in q], True)
                u0, u1 = -1 + 2 * i / N, -1 + 2 * (i + 1) / N
                a, b = pt(side, u0, 0), pt(side, u1, 0)
                self.quad([(a[0], a[1], a[2] - .34), (b[0], b[1], b[2] - .34), b, a], ridge_col)
            for j in range(K):  # hip ridges
                self.rod(pt(side, 1, j / K), pt(side, 1, (j + 1) / K), .17, ridge_col, 5)
        self.quad([(cx - W, cy + D, z - .3), (cx + W, cy + D, z - .3), (cx + W, cy - D, z - .3), (cx - W, cy - D, z - .3)], DARKRED)
        top = z + rise
        self.box(cx, cy, top - .15, 2 * R + .6, .42, .75, ridge_col)
        for s in (-1, 1):  # swallowtails
            g = min(1.0, w / 14)
            c = [(cx + s * (R + 1.5 * g * u), cy, top + .35 + 1.25 * g * u * u) for u in np.linspace(0, 1, 6)]
            for k in range(5):
                self.rod(c[k], c[k + 1], (.26 - .035 * k) * (.5 + .5 * g), ridge_col, 5)

    def hall(self, cx, cy, z, w, d, h, roof_col, tiers=2, wall=RED, base=1.4, bays=7):
        self.box(cx, cy, z, w + 6, d + 6, base, STONE, "wall")
        for k in range(6):
            self.box(cx, cy - d / 2 - 3 - .35 * k - .17, z, w * .36, .36, base * (1 - (k + .5) / 6), STONE)
        z += base
        self.box(cx, cy + d * .06, z, w * .92, d * .80, h, wall)
        for i in range(bays + 1):
            x = cx - w / 2 + w * i / bays
            for y in (cy - d / 2, cy + d / 2):
                self.lathe(x, y, [(.42, z), (.36, z + .5), (.36, z + h)], RED, 10)
            if i < bays:
                xm = x + w / bays / 2
                self.box(xm, cy - d * .345, z + .2, w / bays * .72, .16, h * .74, DARKRED)
                for q in range(-2, 3):
                    self.box(xm + q * w / bays * .15, cy - d * .352, z + h * .30, .07, .16, h * .42, GOLD)
        for y in (cy - d / 2, cy + d / 2):
            self.box(cx, y, z + h - .95, w + .7, .4, .55, GREEN)
            self.box(cx, y, z + h - .4, w + .9, .55, .4, GOLD)
        for t in range(tiers):
            k = 1 - .26 * t
            rise = (h * .42 + .5) if t < tiers - 1 else min(h * .72 + d * .12, min(w, d) * .5)
            if t:
                self.box(cx, cy, z + h, w * k * .92, d * k * .86, 2.3, RED)
                self.box(cx, cy, z + h + 1.5, w * k * .96, d * k * .92, .5, GREEN)
                h += 2.3
            self.roof(cx, cy, z + h, w * k, d * k, rise, roof_col, .52 if t == tiers - 1 else .72)
            h += rise * .62 if t < tiers - 1 else 0

    def build(self, mats):
        me = bpy.data.meshes.new(self.name)
        me.from_pydata(self.v, [], self.f)
        for m in mats:
            me.materials.append(m)
        me.polygons.foreach_set("material_index", self.m)
        me.polygons.foreach_set("use_smooth", self.s)
        me.uv_layers.new(name="UVMap").data.foreach_set("uv", np.array(self.uv, np.float32).ravel())
        cols = np.concatenate([np.tile((*c, 1), (len(f), 1)) for c, f in zip(self.c, self.f)])
        ca = me.color_attributes.new("Color", "FLOAT_COLOR", "CORNER")
        ca.data.foreach_set("color", cols.astype(np.float32).ravel())
        ob = bpy.data.objects.new(self.name, me)
        bpy.context.collection.objects.link(ob)
        bpy.context.view_layer.objects.active = ob
        ob.select_set(True)
        m = ob.modifiers.new("weld", "WELD")
        m.merge_threshold = .0005
        bpy.ops.object.modifier_apply(modifier="weld")
        print(self.name, len(self.f))


def wenwu():
    m = Mesh("wenwu")
    m.box(0, 38, -18, 74, 118, 18, STONE, "wall")
    m.hall(0, 0, 0, 34, 11, 6.2, AMBER, 2, bays=9)
    for s in (-1, 1):  # bell and drum towers
        m.hall(s * 26, 3, 0, 9, 9, 7.5, AMBER, 2, bays=3)
        for k in range(4):
            m.hall(s * 27, 24 + k * 13, 0, 9, 11, 4.6, AMBER, 1, bays=3, base=.8)
    m.hall(0, 34, 1.5, 30, 16, 7.5, AMBER, 2, bays=7, base=2.2)
    m.hall(0, 72, 4.0, 36, 18, 8.5, AMBER, 3, bays=9, base=3)
    m.box(0, 72, 0, 44, 28, 4, STONE, "wall")
    # marble balustrade round the forecourt
    for i in range(-14, 15):
        if abs(i) > 3:
            m.box(i * 2.5, -19, 0, .28, .28, 1.3, WHITE)
            m.box(i * 2.5 + (1.25 if i < 0 else -1.25), -19, .75, 2.4, .14, .22, WHITE)
            m.box(i * 2.5 + (1.25 if i < 0 else -1.25), -19, .15, 2.3, .1, .5, WHITE)
    return m


def paifang():
    m = Mesh("paifang")
    for x in (-9, -4.4, 4.4, 9):
        m.box(x, 0, 0, 1.5, 2.4, 1.3, STONE)
        m.lathe(x, 0, [(.5, 1.2), (.46, 8.2 if abs(x) < 5 else 6.2)], RED, 12)
    for x, w, z in ((0, 9.6, 7.0), (-6.7, 5.2, 5.0), (6.7, 5.2, 5.0)):
        m.box(x, 0, z, w, .7, .7, GREEN)
        m.box(x, 0, z + .7, w, .5, 1.3, RED)
        m.box(x, -.28, z + .85, w * .6, .1, 1.0, GOLD)
        m.roof(x, 0, z + 2.1, w, 1.4, 1.5, AMBER, .7, over=.9)
    return m


def lion():
    m = Mesh("lion")
    c = (.55, .13, .06)
    m.box(0, 0, 0, 3.0, 4.2, 2.0, STONE, "wall")
    B = lambda x, y, z, *r: m.ball((x, y, z + 2), r, c, 12)
    B(0, .75, 1.25, .95, 1.15, 1.2), B(0, -.35, 2.0, .92, .85, 1.25), B(0, -.7, 3.45, .95, .9, .92), B(0, -1.45, 3.2, .55, .5, .45)
    for s in (-1, 1):
        B(.55 * s, -1.05, .95, .3, .34, 1.0), B(.55 * s, -1.3, .16, .38, .5, .2), B(.8 * s, .95, .6, .42, .8, .62), B(.72 * s, -.45, 4.05, .2, .22, .26)
        for k in range(7):
            a = -.9 + k * .62
            B(.95 * s * math.cos(a * .5), -.25 + .35 * math.sin(k), 3.45 + 1.0 * math.sin(a) * .9, .3, .3, .3)
    B(0, 1.75, 2.0, .3, .35, .8)
    return m


def cien():
    m = Mesh("cien")
    for k, (r, h) in enumerate(((15, 1.3), (12.5, 1.3), (10.2, 1.4))):
        z = sum((1.3, 1.3, 1.4)[:k])
        m.lathe(0, 0, [(r, z), (r, z + h), (0.01, z + h)], WHITE, 8, "wall", math.pi / 8, False)
        for i in range(48):
            a = i / 48 * math.tau
            m.box((r - .4) * math.cos(a), (r - .4) * math.sin(a), z + h, .16, .16, .9, WHITE)
        m.lathe(0, 0, [(r - .5, z + h + .85), (r - .28, z + h + .85), (r - .28, z + h + 1.0), (r - .5, z + h + 1.0)], WHITE, 48, smooth=False)
    z, r = 4.0, 6.6
    for t in range(9):
        h = 3.55 - .1 * t
        m.lathe(0, 0, [(r, z), (r, z + h)], (.60, .22, .13), 8, "plain", math.pi / 8, False)
        for i in range(8):
            a = i / 8 * math.tau
            ca, sa, q = math.cos(a), math.sin(a), r * math.cos(math.pi / 8)
            m.box(q * ca, q * sa, z + .55, .16, r * .30, h * .56, DARK, a=a)
            m.box((q + .02) * ca, (q + .02) * sa, z + .40, .2, r * .38, .14, WHITE, a=a)
            b = a + math.pi / 8
            m.lathe(r * math.cos(b), r * math.sin(b), [(.24, z), (.24, z + h)], RED, 6)
        # balcony rail and eave
        rr = r + 1.0
        m.lathe(0, 0, [(rr, z + .86), (rr + .1, z + .86), (rr + .1, z + .96), (rr, z + .96)], WHITE, 8, phase=math.pi / 8, smooth=False)
        for i in range(32):
            a = i / 32 * math.tau
            q = rr * math.cos(math.pi / 8) / math.cos((a + math.pi / 8) % (math.pi / 4) - math.pi / 8)
            m.box(q * math.cos(a), q * math.sin(a), z, .1, .1, .9, WHITE)
        m.lathe(0, 0, [(rr + .1, z - .28), (rr + .1, z), (r - .2, z)], WHITE, 8, phase=math.pi / 8, smooth=False)
        ze, r2 = z + h, r - .42
        for i in range(8):
            a0, a1 = i / 8 * math.tau + math.pi / 8, (i + 1) / 8 * math.tau + math.pi / 8
            for u in range(6):
                for j in range(4):
                    def P(u, t):
                        c = abs(2 * u - 1) ** 4 * (1 - t) ** 2 * .55
                        R = (r + 2.0) * (1 - t) + r2 * t
                        p0, p1 = (R * math.cos(a0), R * math.sin(a0)), (R * math.cos(a1), R * math.sin(a1))
                        return (p0[0] + (p1[0] - p0[0]) * u, p0[1] + (p1[1] - p0[1]) * u, ze - .25 + 1.15 * t ** 1.4 + c)
                    q = [(u / 6, j / 4), ((u + 1) / 6, j / 4), ((u + 1) / 6, (j + 1) / 4), (u / 6, (j + 1) / 4)]
                    m.quad([P(*k) for k in q], AMBER, "tile", [(k[0] * 2.5, k[1]) for k in q], True)
        m.lathe(0, 0, [(r, ze - .55), (r + 1.8, ze - .32)], GREEN, 8, phase=math.pi / 8, smooth=False)
        z, r = ze + .85, r2
    m.lathe(0, 0, [(r, z), (r, z + .4), (r * .55, z + 1.4), (.35, z + 2.6), (.45, z + 3.0), (.2, z + 3.3), (.75, z + 3.8), (.8, z + 4.3), (.3, z + 4.9), (.5, z + 5.4), (.12, z + 6.1), (.02, z + 7.4)], GOLD, 16)
    return m


def temple(name, w, d, h, col, tiers, wall):
    m = Mesh(name)
    m.box(0, 2, -12, w + 26, d + 26, 12, STONE, "wall")
    m.hall(0, 0, 0, w, d, h, col, tiers, wall, 1.4, 5)
    for s in (-1, 1):
        m.hall(s * (w / 2 + 6), 2, 0, 6.5, d * .6, h * .62, col, 1, wall, .8, 3)
    for s in (-1, 1):
        m.box(s * 4, -d / 2 - 9, 0, .9, .9, 1.1, STONE)
        m.lathe(s * 4, -d / 2 - 9, [(.2, 1.1), (.2, 2.2), (.55, 2.3), (.5, 3.0), (.8, 3.1), (.1, 3.8)], STONE, 6, smooth=False)
    m.lathe(0, -d / 2 - 8, [(.5, 0), (.4, .5), (.85, .9), (1.0, 1.5), (.9, 1.7)], (.3, .24, .14), 14)
    return m


def xiangshan():
    """Two long bent concrete volumes with grass roofs that sweep up from the ground."""
    m = Mesh("xiangshan")
    for side in (-1, 1):
        n = 36
        secs = []
        for i in range(n + 1):
            t = i / n
            a = side * (.30 + 1.15 * t)
            R = 62
            c = np.array([side * 9 + side * R * (1 - math.cos(abs(a))) - side * 3, -26 + R * math.sin(abs(a)) * 1.05])
            nrm = np.array([math.cos(a), -math.sin(a) * 1.0])
            wid = 8.5 + 3.5 * math.sin(math.pi * t)
            roof = .6 + 8.6 * math.sin(math.pi * min(1, t * 1.12) ** .8) ** .75 if t < .97 else .6
            secs.append((c - nrm * wid, c + nrm * wid, roof, t))
        for (a0, b0, h0, t0), (a1, b1, h1, t1) in zip(secs, secs[1:]):
            q = lambda p, z: (p[0], p[1], z)
            thick = 1.1
            order = lambda pts: pts if side > 0 else pts[::-1]
            m.quad(order([q(a0, h0), q(b0, h0), q(b1, h1), q(a1, h1)])[::-1], (.30, .38, .16), "turf")
            for p0, p1, flip in ((a0, a1, False), (b0, b1, True)):
                e = [q(p0, max(h0 - thick, 0)), q(p1, max(h1 - thick, 0)), q(p1, h1 + .35), q(p0, h0 + .35)]
                m.quad(e if flip == (side > 0) else e[::-1], CONC, "wall")
                m.quad(e[::-1] if flip == (side > 0) else e, CONC, "wall")
            for p0, p1, o0, o1 in ((a0, a1, b0, b1), (b0, b1, a0, a1)):
                i0, i1 = p0 + (o0 - p0) * .1, p1 + (o1 - p1) * .1
                for order2 in (1, -1):
                    m.quad([q(i0, 0), q(i1, 0), q(i1, max(h1 - thick, 0)), q(i0, max(h0 - thick, 0))][::order2], (.10, .14, .16), "glass")
            w0 = a0 + (b0 - a0) * .06
            m.box(w0[0], w0[1], 0, .35, .35, max(h0 - thick, .1), CONC)
        a, b, h, _ = secs[0]
    # boarded concrete arch bridging the two wings
    n = 24
    for i in range(n):
        f = lambda t: (-19 + 38 * t, -9.5 + 5 * math.sin(math.pi * t), 5.2 + 2.6 * math.sin(math.pi * t))
        (x0, y0, z0), (x1, y1, z1) = f(i / n), f((i + 1) / n)
        for o in (1, -1):
            m.quad([(x0, y0, z0), (x1, y1, z1), (x1, y1, z1 + 1.8), (x0, y0, z0 + 1.8)][::o], CONC, "wall")
            m.quad([(x0, y0 + 11, z0), (x1, y1 + 11, z1), (x1, y1 + 11, z1 + 1.8), (x0, y0 + 11, z0 + 1.8)][::o], CONC, "wall")
        m.quad([(x0, y0, z0 + 1.6), (x1, y1, z1 + 1.6), (x1, y1 + 11, z1 + 1.6), (x0, y0 + 11, z0 + 1.6)], (.30, .38, .16), "turf")
        m.quad([(x0, y0 + 11, z0), (x1, y1 + 11, z1), (x1, y1, z1), (x0, y0, z0)], CONC, "wall")
    return m


def ropeway():
    m = Mesh("ropeway")
    m.box(0, 0, 0, 34, 22, 5.5, (.72, .72, .70), "wall")
    for i in range(12):
        m.box(-15.2 + i * 2.76, -11.05, .5, 2.3, .15, 4.2, (.12, .17, .19), "glass")
    m.box(0, 0, 5.5, 36, 24, .6, WHITE)
    m.box(0, 1, 6.1, 27, 17, 5.2, (.12, .17, .19), "glass")
    for i in range(10):
        a, b = -1 + i / 5, -1 + (i + 1) / 5
        f = lambda u: (u * 18, 11.4 + 3.2 * (1 - u * u))
        (x0, z0), (x1, z1) = f(a), f(b)
        m.quad([(x0, -10, z0), (x1, -10, z1), (x1, 13, z1), (x0, 13, z0)], (.70, .13, .08), smooth=True)
        m.quad([(x0, 13, z0 - .4), (x1, 13, z1 - .4), (x1, -10, z1 - .4), (x0, -10, z0 - .4)], WHITE)
        m.quad([(x0, -10, z0 - .4), (x1, -10, z1 - .4), (x1, -10, z1), (x0, -10, z0)], WHITE)
    for s in (-1, 1):
        for y in (-9, 0, 10):
            m.rod((s * 16.5, y, 6), (s * 14, y, 12.4), .18, WHITE)
    return m


def cabin():
    m = Mesh("cabin")
    m.box(0, 0, -3.6, 1.9, 2.1, .35, (1, 1, 1))
    m.box(0, 0, -3.25, 1.98, 2.18, .75, (1, 1, 1))
    m.box(0, 0, -2.5, 1.9, 2.1, 1.05, (.10, .14, .16), "glass", taper=.94)
    m.box(0, 0, -1.45, 1.86, 2.04, .28, (1, 1, 1), taper=.8)
    m.rod((0, 0, -1.2), (0, 0, 0), .06, GREY)
    m.box(0, 0, -.1, .25, .9, .2, GREY)
    return m


def pylon():
    m = Mesh("pylon")
    m.lathe(0, 0, [(.95, 0), (.5, 22)], (.70, .72, .72), 12)
    m.box(0, 0, 21.6, 7.6, .7, .6, (.70, .72, .72))
    for s in (-1, 1):
        m.box(s * 3.4, 0, 21.0, .35, 4.2, .4, GREY)
    return m


def boat():
    m = Mesh("boat")
    L, n = 17, 14
    sec = []
    for i in range(n + 1):
        t = i / n
        y = -L / 2 + L * t
        w = 2.3 * min(1, (t / .34 + .02) ** .55)
        sec.append((y, w, 1.15 + .5 * (1 - t) ** 2))
    for (y0, w0, h0), (y1, w1, h1) in zip(sec, sec[1:]):
        for s in (-1, 1):
            q = [(s * w0 * .7, y0 + .3, -.4), (s * w1 * .7, y1, -.4), (s * w1, y1, h1), (s * w0, y0, h0)]
            m.quad(q[::s], WHITE, smooth=True)
            q = [(s * w0 * 1.01, y0, h0 - .42), (s * w1 * 1.01, y1, h1 - .42), (s * w1 * 1.02, y1, h1 - .2), (s * w0 * 1.02, y0, h0 - .2)]
            m.quad(q[::s], (.06, .16, .34))
        m.quad([(-w0, y0, h0), (w0, y0, h0), (w1, y1, h1), (-w1, y1, h1)], (.55, .5, .42))
    m.quad([(-2.3, L / 2, -.4), (2.3, L / 2, -.4), (2.3, L / 2, 1.15), (-2.3, L / 2, 1.15)][::-1], WHITE)
    m.box(0, 1.6, 1.2, 3.9, 10.6, .75, WHITE)
    m.box(0, 1.6, 1.95, 3.8, 10.4, .95, (.07, .10, .12), "glass")
    m.box(0, 1.8, 2.9, 4.2, 11.4, .16, WHITE)
    m.box(0, -1.0, 3.06, 2.6, 2.4, 1.2, (.07, .10, .12), "glass", taper=.86)
    m.box(0, -.8, 4.2, 2.5, 2.8, .12, WHITE)
    for s in (-1, 1):
        for k in range(8):
            m.rod((s * 2, .8 + k * .92, 3.0), (s * 2, .8 + k * .92, 3.85), .025, WHITE, 4)
        m.rod((s * 2, .8, 3.85), (s * 2, 7.3, 3.85), .03, WHITE, 4)
    return m


def tent():
    """3 x 3 m aid tent with a dressed table, cups and food trays."""
    m = Mesh("tent")
    for x in (-1.5, 1.5):
        for y in (-1.5, 1.5):
            m.rod((x, y, 0), (x, y, 2.25), .03, (.7, .7, .72))
    e, t = 1.6, 2.2
    c = [(-e, -e, t), (e, -e, t), (e, e, t), (-e, e, t)]
    for a, b in zip(c, c[1:] + c[:1]):
        mid = [tuple(np.array(p) * (.45, .45, 0) + (0, 0, 2.62)) for p in (a, b)]
        for o in (1, -1):
            m.quad([a, b, mid[1], mid[0]][::o], (1, 1, 1))
            m.quad([mid[0], mid[1], (0, 0, 3.25)][::o], (1, 1, 1))
            m.quad([(a[0], a[1], t - .3), (b[0], b[1], t - .3), b, a][::o], (1, 1, 1))
    m.box(0, -1.0, 0, 2.8, .75, .76, (.06, .22, .42))
    m.box(0, -1.0, .76, 2.84, .79, .03, WHITE)
    r = np.random.default_rng(3)
    for i in range(13):
        for j in range(3):
            m.lathe(-1.28 + i * .11, -1.25 + j * .12, [(.028, .79), (.038, .88), (.034, .88), (.03, .86), (.001, .86)], WHITE if i < 7 else (.86, .5, .12), 7)
    for i, col in enumerate(((.82, .62, .10), (.42, .20, .10), (.76, .16, .10))):
        m.box(.42 + i * .37, -1.0, .79, .32, .5, .04, (.75, .76, .78))
        for k in range(9):
            m.ball((.32 + i * .37 + r.random() * .2, -1.2 + r.random() * .4, .86), (.035, .05, .03), col, 6)
    for i in range(3):
        m.box(-1 + i * .5, .6, 0, .42, .42, .34, (.55, .4, .24))
    return m


def small():
    out = []
    m = Mesh("cone")
    m.box(0, 0, 0, .38, .38, .04, (.75, .15, .03))
    m.lathe(0, 0, [(.14, .04), (.095, .3)], (.85, .18, .03), 10), m.lathe(0, 0, [(.095, .3), (.068, .46)], (.9, .9, .88), 10), m.lathe(0, 0, [(.068, .46), (.03, .7), (.001, .7)], (.85, .18, .03), 10)
    out.append(m)
    m = Mesh("lamp")
    m.lathe(0, 0, [(.13, 0), (.13, .5), (.08, .6), (.055, 7.2)], (.30, .33, .32), 8)
    m.rod((0, 0, 7.15), (0, -1.7, 7.75), .045, (.30, .33, .32)), m.box(0, -1.9, 7.68, .3, .8, .12, (.55, .56, .56))
    out.append(m)
    m = Mesh("toilet")
    m.box(0, 0, 0, 1.15, 1.15, 2.15, (.07, .30, .42)), m.box(0, -.585, .1, .8, .02, 1.9, (.55, .62, .64)), m.box(0, 0, 2.15, 1.2, 1.2, .16, WHITE)
    out.append(m)
    m = Mesh("mirror")
    m.rod((0, 0, 0), (0, 0, 2.9), .045, (.75, .26, .04)), m.lathe(0, 0, [(.001, 0), (.001, 0)], GREY, 3)
    m.box(0, -.05, 2.3, .95, .08, .95, (.80, .28, .05)), m.box(0, -.1, 2.37, .8, .04, .8, (.45, .52, .56), "glass")
    out.append(m)
    m = Mesh("arch")
    for s in (-1, 1):
        for x in (-.4, .4):
            for y in (-.4, .4):
                m.rod((s * 5.2 + x, y, 0), (s * 5.2 + x, y, 6.6), .035, (.7, .72, .74))
        for k in range(11):
            z = k * .6
            for q in (-.4, .4):
                m.rod((s * 5.2 - .4, q, z), (s * 5.2 + .4, q, z + .6), .02, (.7, .72, .74), 4), m.rod((s * 5.2 + q, -.4, z), (s * 5.2 + q, .4, z + .6), .02, (.7, .72, .74), 4)
        m.box(s * 5.2, 0, 0, 1.5, 1.5, .25, DARK)
    for z in (4.9, 6.6):
        for y in (-.4, .4):
            m.rod((-5.6, y, z), (5.6, y, z), .035, (.7, .72, .74))
    out.append(m)
    return out


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mats = [bpy.data.materials.new(n) for n in MATS]
    things = [wenwu(), paifang(), lion(), cien(), temple("xuanzang", 24, 15, 6.6, AMBER, 2, WHITE), temple("xuanguang", 15, 11, 4.8, AMBER, 1, (.72, .60, .42)),
              xiangshan(), ropeway(), cabin(), pylon(), boat(), tent(), *small()]
    for t in things:
        t.build(mats)
    out = ROOT / "public" / "assets" / "landmarks.glb"
    bpy.ops.export_scene.gltf(filepath=str(out), export_format="GLB", export_yup=True, export_vertex_color="ACTIVE", export_all_vertex_colors=True, export_animations=False)
    print(out, out.stat().st_size)
    if "--render" in __import__("sys").argv:
        render(things)


def render(things):
    """Contact sheet for checking the models by eye."""
    s = bpy.context.scene
    s.render.engine, s.cycles.samples, s.cycles.use_denoising = "CYCLES", 12, False
    s.render.resolution_x, s.render.resolution_y = 480, 360
    w = bpy.data.worlds.new("w")
    s.world = w
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = (.5, .62, .8, 1)
    for m in bpy.data.materials:
        m.use_nodes = True
        a = m.node_tree.nodes.new("ShaderNodeVertexColor")
        a.layer_name = "Color"
        m.node_tree.links.new(a.outputs[0], m.node_tree.nodes["Principled BSDF"].inputs["Base Color"])
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy, sun.rotation_euler = 3.5, (.8, .2, -.6)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.clip_end = 2000
    for o in (sun, cam):
        s.collection.objects.link(o)
    s.camera = cam
    from mathutils import Vector
    for t in things:
        for o in bpy.data.objects:
            if o.type == "MESH":
                o.hide_render = o.name != t.name
        o = bpy.data.objects[t.name]
        bb = [Vector(c) for c in o.bound_box]
        lo, hi = Vector(map(min, zip(*bb))), Vector(map(max, zip(*bb)))
        c, r = (lo + hi) / 2, (hi - lo).length
        cam.location = c + Vector((-.55, -1.0, .42)).normalized() * r * 1.15
        cam.rotation_euler = (c - cam.location).to_track_quat("-Z", "Y").to_euler()
        s.render.filepath = f"/tmp/d/lm_{t.name}.png"
        bpy.ops.render.render(write_still=True)


main()
