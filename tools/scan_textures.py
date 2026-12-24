"""Ground, road, wall and bark textures from Poly Haven scans (CC0), matched to the game's palette.

Each scan keeps its own detail but is shifted to the mean colour the scene was graded with, which
make_textures.py's painted versions set.  python tools/scan_textures.py
"""
from pathlib import Path

import numpy as np
from PIL import Image

from make_textures import fbm

ROOT = Path(__file__).resolve().parents[1]
SRC, OUT = ROOT / "tools/.cache/polyhaven_tex", ROOT / "public/tex"
# name: scan, mean sRGB colour, how much of the scan's own contrast to keep, size
SCANS = {
    "asphalt": ("asphalt_04", (56, 56, 57), 1.25, 1024), "litter": ("forest_leaves_03", (77, 64, 40), 1.0, 1024),
    "grass": ("forrest_ground_01", (66, 75, 34), 1.0, 1024), "cut": ("forest_ground_04", (112, 96, 74), 1.0, 1024),
    "bark": ("tree_bark_03", (85, 78, 64), 1.0, 1024), "wall": ("concrete_layers_02", (135, 134, 126), 1.1, 1024),
}


def scan(name):
    return np.asarray(Image.open(SRC / f"{name}_Diffuse.jpg").convert("RGB").resize((1024, 1024), Image.LANCZOS), np.float32) / 255


for name, (source, mean, keep, size) in SCANS.items():
    a = scan(source)
    m = a.mean((0, 1))
    grey = a.mean(2, keepdims=True)
    a = (a - m) * keep * (np.mean(mean) / 255 / m.mean()) + np.array(mean) / 255
    if name == "wall":  # rain streaks, and moss where water sits
        run = np.asarray(Image.fromarray(fbm(1024, 5, 4, 200, .8)).resize((1024, 6144), 3))[:1024]
        damp = fbm(1024, 9, 2, 30, 1.2)
        a *= 1 - .42 * np.clip((run - .52) * 3, 0, 1)[..., None] * np.clip(damp * 1.6 - .3, 0, 1)[..., None]
        moss = scan("concrete_moss") * .62
        k = np.clip((damp * .7 + fbm(1024, 11, 16, 256, .6) * .5 - .66) * 5, 0, .85)[..., None]
        a = a * (1 - k) + moss * k
    if name == "litter":
        a = a * (1 + .25 * (fbm(1024, 3, 2, 12, 1.)[..., None] - .5))
    Image.fromarray(np.uint8(np.clip(a, 0, 1) * 255)).resize((size, size), Image.LANCZOS).save(OUT / f"{name}.jpg", quality=88)
    if name != "cut":  # bare earth on steep banks is drawn without relief
        Image.open(SRC / f"{source}_nor_gl.jpg").convert("RGB").resize((size, size), Image.LANCZOS).save(OUT / f"{name}_n.jpg", quality=88)
    print(name, source, (OUT / f"{name}.jpg").stat().st_size)
